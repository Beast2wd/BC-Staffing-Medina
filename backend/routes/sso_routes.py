import secrets
import time
from typing import List, Optional
from urllib.parse import quote, urlparse

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import RedirectResponse
from pydantic import BaseModel

from auth import require_super_admin
from database import db
from services import sso

router = APIRouter(tags=["Single Sign-On"])


def _origin(request: Request) -> str:
    """The browser origin, only when it is this same site (never an arbitrary redirect target)."""
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or ""
    o = request.headers.get("origin") or ""
    if not o or urlparse(o).netloc != host:
        raise HTTPException(status_code=400, detail="Open BC Staffing 360 directly to sign in")
    return o.rstrip("/")


def _tenant_for_email(tenants: list, email: str) -> Optional[dict]:
    dom = email.rsplit("@", 1)[-1].lower()
    return next((t for t in tenants if dom in [d.lower().lstrip("@") for d in (t.get("sso") or {}).get("email_domains") or []]), None)


class DiscoverBody(BaseModel):
    email: str = ""
    subdomain: Optional[str] = None


@router.get("/auth/sso/status")
async def sso_status(subdomain: Optional[str] = None):
    """For the login page: is single sign-on available (and required) here?"""
    if subdomain:
        t = await db.tenants.find_one({"subdomain": subdomain.lower().strip(), "is_active": True}, {"_id": 0, "sso": 1})
        s = (t or {}).get("sso") or {}
        return {"enabled": bool(s.get("enabled")), "required": bool(s.get("enabled") and s.get("required")), "provider": sso.PROVIDERS.get(s.get("provider"), "")}
    provs = {(t.get("sso") or {}).get("provider") for t in await db.tenants.find({"sso.enabled": True, "is_active": True}, {"_id": 0, "sso.provider": 1}).to_list(500)}
    return {"enabled": bool(provs), "required": False, "provider": sso.PROVIDERS.get(next(iter(provs)), "") if len(provs) == 1 else ""}


@router.post("/auth/sso/discover")
async def sso_discover(body: DiscoverBody, request: Request):
    origin = _origin(request)
    email = body.email.strip().lower()
    if body.subdomain:
        tenant = await db.tenants.find_one({"subdomain": body.subdomain.lower().strip(), "is_active": True, "sso.enabled": True}, {"_id": 0})
    else:
        if "@" not in email:
            raise HTTPException(status_code=400, detail="Enter your work email")
        tenant = _tenant_for_email(await db.tenants.find({"sso.enabled": True, "is_active": True}, {"_id": 0}).to_list(500), email)
    if not tenant:
        raise HTTPException(status_code=404, detail="Single sign-on isn't set up for that email. Use your payroll number and password.")
    return {"url": await sso.start(tenant, origin, email)}


@router.get("/auth/sso/callback")
async def sso_callback(state: str = "", code: str = "", error: str = "", error_description: str = ""):
    flow = await db.sso_flows.find_one({"state": state}, {"_id": 0, "origin": 1}) if state else None
    origin = (flow or {}).get("origin", "")
    if not origin:
        raise HTTPException(status_code=400, detail="This sign-in link expired. Please try again.")
    try:
        if error:
            raise HTTPException(status_code=401, detail=error_description or "Sign-in was cancelled")
        tenant, claims, _ = await sso.finish(code, state)
        user = await sso.match_or_create(tenant, claims)
        if not user.get("is_active", True):
            raise HTTPException(status_code=401, detail="Account disabled")
        one_time = secrets.token_urlsafe(32)
        await db.sso_exchange.insert_one({"code": one_time, "user_id": user["id"], "exp": time.time() + 120})
        from services.security import log_event
        await log_event(tenant["id"], "sso_signin", user=user, detail=f"Signed in with {sso.PROVIDERS.get(tenant['sso'].get('provider'), 'SSO')}")
        return RedirectResponse(f"{origin}/sso/complete?c={one_time}", status_code=302)
    except HTTPException as e:
        return RedirectResponse(f"{origin}/login?sso_error={quote(str(e.detail))}", status_code=302)


class ExchangeBody(BaseModel):
    code: str


@router.post("/auth/sso/exchange")
async def sso_exchange(body: ExchangeBody):
    from routes.auth_routes import _token_response
    rec = await db.sso_exchange.find_one_and_delete({"code": body.code})
    if not rec or rec["exp"] < time.time():
        raise HTTPException(status_code=400, detail="This sign-in link expired. Please try again.")
    user = await db.users.find_one({"id": rec["user_id"]}, {"_id": 0})
    if not user or not user.get("is_active", True):
        raise HTTPException(status_code=401, detail="Account disabled")
    from routes.auth_routes import mark_signed_in
    await mark_signed_in(user)
    return _token_response(user)


class SsoCfg(BaseModel):
    enabled: bool = False
    required: bool = False
    provider: str = "okta"
    issuer: str = ""             # Okta / other OIDC: issuer or discovery address
    entra_tenant_id: str = ""    # Microsoft Entra: Directory (tenant) ID
    client_id: str = ""
    client_secret: Optional[str] = None  # write-only
    email_domains: List[str] = []
    auto_create: bool = True


async def _view(tenant_id: str, request: Request) -> dict:
    t = await db.tenants.find_one({"id": tenant_id}, {"_id": 0, "sso": 1})
    if t is None:
        raise HTTPException(status_code=404, detail="Tenant not found")
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or ""
    return {"config": {"enabled": False, "required": False, "provider": "okta", "email_domains": [], "auto_create": True, **(t.get("sso") or {})},
            "secret_set": bool(await db.sso_secrets.find_one({"tenant_id": tenant_id}, {"_id": 1})),
            "redirect_uri": f"https://{host}/api/auth/sso/callback", "providers": sso.PROVIDERS}


@router.get("/tenants/{tenant_id}/sso")
async def get_sso(tenant_id: str, request: Request, current_user: dict = Depends(require_super_admin())):
    return await _view(tenant_id, request)


@router.put("/tenants/{tenant_id}/sso")
async def save_sso(tenant_id: str, body: SsoCfg, request: Request, current_user: dict = Depends(require_super_admin())):
    await _view(tenant_id, request)
    if body.provider not in sso.PROVIDERS:
        raise HTTPException(status_code=400, detail="Pick a sign-in provider")
    cfg = body.model_dump(exclude={"client_secret"})
    cfg["email_domains"] = sorted({d.strip().lower().lstrip("@") for d in body.email_domains if d.strip()})
    cfg["required"] = body.required and body.enabled
    if body.enabled:
        if not body.client_id.strip():
            raise HTTPException(status_code=400, detail="Enter the Client (application) ID")
        if body.provider == "entra" and not body.entra_tenant_id.strip():
            raise HTTPException(status_code=400, detail="Enter the Microsoft Entra Directory (tenant) ID")
        if body.provider in ("okta", "oidc") and not body.issuer.strip():
            raise HTTPException(status_code=400, detail="Enter the issuer address from the provider")
        if not cfg["email_domains"]:
            raise HTTPException(status_code=400, detail="Enter at least one email domain (e.g. medinacountyesd1.org) so members are sent to the right department")
        if not body.client_secret and not await db.sso_secrets.find_one({"tenant_id": tenant_id}, {"_id": 1}):
            raise HTTPException(status_code=400, detail="Enter the client secret")
        await sso.discover(cfg)  # proves the address works before saving
    if body.client_secret:
        await sso.save_secret(tenant_id, body.client_secret.strip())
    await db.tenants.update_one({"id": tenant_id}, {"$set": {"sso": cfg}})
    return await _view(tenant_id, request)
