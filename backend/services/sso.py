"""Per-department single sign-on (OpenID Connect: Okta, Microsoft Entra ID, Google Workspace, other OIDC).
Server-side Authorization Code + PKCE; the provider's ID token is verified, then the app's normal JWT is issued."""
import base64
import hashlib
import ipaddress
import secrets
import socket
import time
import uuid
from datetime import datetime, timezone
from urllib.parse import urlencode, urlparse

import httpx
from cryptography.fernet import Fernet
from fastapi import HTTPException
from jose import jwt, JWTError

import os
from database import db

PROVIDERS = {
    "okta": "Okta",
    "entra": "Microsoft Entra ID",
    "google": "Google Workspace",
    "oidc": "Other (OpenID Connect)",
}
_disco_cache: dict = {}


def _fernet() -> Fernet:
    return Fernet(os.environ["PAYROLL_SECRET_KEY"].encode())


def discovery_url(cfg: dict) -> str:
    p = cfg.get("provider")
    if p == "entra":
        return f"https://login.microsoftonline.com/{cfg.get('entra_tenant_id', '').strip()}/v2.0/.well-known/openid-configuration"
    if p == "google":
        return "https://accounts.google.com/.well-known/openid-configuration"
    url = (cfg.get("issuer") or "").strip().rstrip("/")
    return url if url.endswith("/.well-known/openid-configuration") else f"{url}/.well-known/openid-configuration"


def _safe_host(url: str):
    """Only public HTTPS hosts (no loopback / private network)."""
    u = urlparse(url)
    if u.scheme != "https" or not u.hostname:
        raise HTTPException(status_code=400, detail="The sign-in address must start with https://")
    try:
        infos = socket.getaddrinfo(u.hostname, 443)
    except OSError:
        raise HTTPException(status_code=400, detail=f"Could not find {u.hostname} — check the sign-in address")
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
            raise HTTPException(status_code=400, detail="That sign-in address is not reachable from the internet")


async def discover(cfg: dict) -> dict:
    url = discovery_url(cfg)
    hit = _disco_cache.get(url)
    if hit and hit[0] > time.time():
        return hit[1]
    _safe_host(url)
    try:
        async with httpx.AsyncClient(timeout=8, follow_redirects=False) as c:
            r = await c.get(url)
        m = r.json() if r.status_code == 200 else None
    except (httpx.HTTPError, ValueError):
        raise HTTPException(status_code=400, detail="Could not reach the provider's sign-in settings — check the address")
    if not isinstance(m, dict):
        raise HTTPException(status_code=400, detail=f"Could not read the provider's sign-in settings (HTTP {r.status_code})")
    if not {"issuer", "authorization_endpoint", "token_endpoint", "jwks_uri"} <= m.keys():
        raise HTTPException(status_code=400, detail="The provider's sign-in settings are incomplete")
    _disco_cache[url] = (time.time() + 3600, m)
    return m


async def get_secret(tenant_id: str) -> str:
    doc = await db.sso_secrets.find_one({"tenant_id": tenant_id}, {"_id": 0, "client_secret": 1}) or {}
    return _fernet().decrypt(doc["client_secret"].encode()).decode() if doc.get("client_secret") else ""


async def save_secret(tenant_id: str, value: str):
    await db.sso_secrets.update_one({"tenant_id": tenant_id}, {"$set": {"client_secret": _fernet().encrypt(value.encode()).decode()}}, upsert=True)


def _b64u(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


async def start(tenant: dict, origin: str, login_hint: str = "") -> str:
    cfg = tenant.get("sso") or {}
    m = await discover(cfg)
    state, nonce, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(32), _b64u(secrets.token_bytes(32))
    redirect_uri = f"{origin}/api/auth/sso/callback"
    await db.sso_flows.insert_one({"state": state, "tenant_id": tenant["id"], "nonce": nonce, "verifier": verifier, "origin": origin,
                                   "redirect_uri": redirect_uri, "exp": time.time() + 600, "created_at": datetime.now(timezone.utc)})
    params = {"client_id": cfg["client_id"], "response_type": "code", "redirect_uri": redirect_uri, "scope": "openid email profile",
              "state": state, "nonce": nonce, "code_challenge": _b64u(hashlib.sha256(verifier.encode()).digest()), "code_challenge_method": "S256"}
    if login_hint:
        params["login_hint"] = login_hint
    return m["authorization_endpoint"] + "?" + urlencode(params)


async def finish(code: str, state: str) -> tuple:
    """Returns (tenant, verified claims, flow). Raises HTTPException with a readable reason."""
    flow = await db.sso_flows.find_one_and_delete({"state": state})  # single use
    if not flow or flow["exp"] < time.time():
        raise HTTPException(status_code=400, detail="This sign-in link expired. Please try again.")
    tenant = await db.tenants.find_one({"id": flow["tenant_id"], "is_active": True}, {"_id": 0})
    cfg = (tenant or {}).get("sso") or {}
    if not cfg.get("enabled"):
        raise HTTPException(status_code=403, detail="Single sign-on is turned off for this department")
    m = await discover(cfg)
    try:
      async with httpx.AsyncClient(timeout=10) as c:
        r = await c.post(m["token_endpoint"], data={"grant_type": "authorization_code", "code": code, "redirect_uri": flow["redirect_uri"],
                                                     "client_id": cfg["client_id"], "client_secret": await get_secret(tenant["id"]), "code_verifier": flow["verifier"]})
        if r.status_code != 200:
            raise HTTPException(status_code=401, detail="The provider did not accept the sign-in")
        raw = r.json().get("id_token")
        jwks = (await c.get(m["jwks_uri"])).json()
    except (httpx.HTTPError, ValueError):
        raise HTTPException(status_code=401, detail="Could not reach the sign-in provider. Please try again.")
    if not raw:
        raise HTTPException(status_code=401, detail="The provider returned no identity")
    try:
        claims = jwt.decode(raw, jwks, algorithms=["RS256", "RS384", "RS512", "ES256"], audience=cfg["client_id"], issuer=m["issuer"],
                            options={"verify_at_hash": False})
    except JWTError:
        raise HTTPException(status_code=401, detail="The identity from the provider could not be verified")
    if claims.get("nonce") != flow["nonce"]:
        raise HTTPException(status_code=401, detail="The identity from the provider could not be verified")
    return tenant, claims, flow


def email_of(claims: dict) -> str:
    return (claims.get("email") or claims.get("preferred_username") or claims.get("upn") or "").strip().lower()


async def match_or_create(tenant: dict, claims: dict) -> dict:
    """Existing account by email (users, then Personnel contact email); otherwise a new basic Firefighter account for admin review."""
    import re
    email = email_of(claims)
    cfg = tenant.get("sso") or {}
    domains = [d.strip().lower().lstrip("@") for d in cfg.get("email_domains") or [] if d.strip()]
    if not email or "@" not in email:
        raise HTTPException(status_code=403, detail="Your sign-in did not include an email address")
    if domains and email.rsplit("@", 1)[1] not in domains:
        raise HTTPException(status_code=403, detail="That email domain is not allowed for this department")
    rx = {"$regex": f"^{re.escape(email)}$", "$options": "i"}
    tid = tenant["id"]
    user = await db.users.find_one({"tenant_id": tid, "email": rx}, {"_id": 0})
    if user:
        return user
    person = await db.personnel.find_one({"tenant_id": tid, "contact_email": rx}, {"_id": 0})
    if person:
        user = await db.users.find_one({"tenant_id": tid, "payroll_number": person["payroll_number"]}, {"_id": 0})
        if user:
            await db.users.update_one({"id": user["id"]}, {"$set": {"email": email}})
            return {**user, "email": email}
    if not cfg.get("auto_create", True):
        raise HTTPException(status_code=403, detail="No BC Staffing 360 account uses that email. Ask your administrator to add it.")
    now = datetime.now(timezone.utc).isoformat()
    doc = {"id": str(uuid.uuid4()), "tenant_id": tid, "payroll_number": person["payroll_number"] if person else f"SSO-{secrets.token_hex(3).upper()}",
           "name": (person or {}).get("name") or claims.get("name") or email.split("@")[0], "rank": (person or {}).get("rank") or "Firefighter",
           "role": "firefighter", "station_id": (person or {}).get("station_id", ""), "shift": (person or {}).get("shift", ""), "email": email,
           "phone_number": "", "is_active": True, "must_change_password": False, "password_hash": "", "created_via": "sso",
           "sso_pending_review": True, "created_at": now}
    await db.users.insert_one(dict(doc))
    from services.security import log_event
    await log_event(tid, "sso_account_created", user=doc, detail=f"New account created by single sign-on for {email} — review role and payroll number")
    return doc
