from datetime import date as _date, timedelta
from typing import Dict, Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel

from auth import require_super_admin
from database import db
from services import payroll_sync as ps

router = APIRouter(prefix="/tenants/{tenant_id}/payroll-integration", tags=["Payroll Integration"])


class SftpCfg(BaseModel):
    host: str = ""
    port: int = 22
    username: str = ""
    directory: str = ""


class ApiCfg(BaseModel):
    base_url: str = ""
    token_url: str = ""
    client_id: str = ""
    write_path: str = ""


class PayrollCfg(BaseModel):
    enabled: bool = False
    system: str = "ukg_telestaff"
    delivery: str = "file"  # file | sftp | api
    codes: Dict[str, str] = {}
    sftp: SftpCfg = SftpCfg()
    api: ApiCfg = ApiCfg()
    sftp_password: Optional[str] = None      # write-only
    sftp_private_key: Optional[str] = None   # write-only
    api_client_secret: Optional[str] = None  # write-only


async def _tenant(tenant_id: str):
    if not await db.tenants.find_one({"id": tenant_id}, {"_id": 1}):
        raise HTTPException(status_code=404, detail="Tenant not found")


async def _view(tenant_id: str) -> dict:
    cfg = await ps.get_config(tenant_id)
    counts = {s: await db.payroll_outbox.count_documents({"tenant_id": tenant_id, "status": s}) for s in ("queued", "ready", "sent", "failed")}
    last = await db.payroll_sync_log.find({"tenant_id": tenant_id}, {"_id": 0}).sort("at", -1).to_list(10)
    return {"config": {"enabled": False, "system": "ukg_telestaff", "delivery": "file", "sftp": {}, "api": {}, **cfg,
                       "codes": {**ps.DEFAULT_CODES, **(cfg.get("codes") or {})}},
            "secrets_set": await ps.secret_flags(tenant_id), "counts": counts, "log": last}


@router.get("")
async def get_payroll(tenant_id: str, current_user: dict = Depends(require_super_admin())):
    await _tenant(tenant_id)
    return await _view(tenant_id)


@router.put("")
async def save_payroll(tenant_id: str, body: PayrollCfg, current_user: dict = Depends(require_super_admin())):
    await _tenant(tenant_id)
    if body.delivery not in ("file", "sftp", "api"):
        raise HTTPException(status_code=400, detail="Delivery must be file, sftp or api")
    if body.delivery == "api" and body.enabled:
        for u in (body.api.base_url, body.api.token_url):
            if not u.startswith("https://"):
                raise HTTPException(status_code=400, detail="TeleStaff API addresses must start with https://")
    if body.delivery == "sftp" and body.enabled and not (body.sftp.host and body.sftp.username):
        raise HTTPException(status_code=400, detail="Enter the SFTP host and username from UKG")
    codes = {k: (body.codes.get(k) or ps.DEFAULT_CODES[k]).strip()[:20] for k in ps.CODES}
    cfg = body.model_dump(exclude={"sftp_password", "sftp_private_key", "api_client_secret"})
    cfg["codes"] = codes
    await db.tenants.update_one({"id": tenant_id}, {"$set": {"settings.payroll_integration": cfg}})
    await ps.save_secrets(tenant_id, body.model_dump(include=set(ps.SECRET_FIELDS)))
    return await _view(tenant_id)


@router.post("/sync")
async def sync_now(tenant_id: str, days: int = 35, current_user: dict = Depends(require_super_admin())):
    await _tenant(tenant_id)
    if not (await ps.get_config(tenant_id)).get("enabled"):
        raise HTTPException(status_code=400, detail="Turn on the payroll connection first")
    end = _date.today()
    r = await ps.sync_range(tenant_id, (end - timedelta(days=max(1, min(days, 120)))).isoformat(), end.isoformat())
    return {**r, **(await _view(tenant_id))}


@router.get("/export")
async def export_csv(tenant_id: str, start: str, end: str, current_user: dict = Depends(require_super_admin())):
    """Every line for a date range as a TeleStaff-ready file (works with any delivery mode)."""
    await _tenant(tenant_id)
    try:
        d0, d1 = _date.fromisoformat(start), _date.fromisoformat(end)
    except ValueError:
        raise HTTPException(status_code=400, detail="Dates must be YYYY-MM-DD")
    if d1 < d0 or (d1 - d0).days > 186:
        raise HTTPException(status_code=400, detail="Pick a start before the end, up to 6 months")
    rows = [{"action": "add", "entry": e, "source_id": e["source_id"]} for e in await ps.build_entries(tenant_id, start, end)]
    return Response(ps.to_csv(rows), media_type="text/csv", headers={"Content-Disposition": f'attachment; filename="telestaff_{start}_{end}.csv"'})


@router.get("/pending")
async def download_pending(tenant_id: str, current_user: dict = Depends(require_super_admin())):
    """Download-mode: changes not yet handed to payroll (adds, updates, deletes); marks them sent."""
    await _tenant(tenant_id)
    if not (await ps.get_config(tenant_id)).get("enabled"):
        raise HTTPException(status_code=400, detail="Turn on the payroll connection first")
    await ps.diff_into_outbox(tenant_id, (_date.today() - timedelta(days=35)).isoformat(), _date.today().isoformat())
    rows = await db.payroll_outbox.find({"tenant_id": tenant_id, "status": {"$in": ["queued", "ready", "failed"]}}, {"_id": 0}).sort("date", 1).to_list(20000)
    body = ps.to_csv(rows)
    if rows:
        from datetime import datetime, timezone
        now = datetime.now(timezone.utc).isoformat()
        await db.payroll_outbox.update_many({"tenant_id": tenant_id, "source_id": {"$in": [r["source_id"] for r in rows]}}, {"$set": {"status": "sent", "sent_at": now, "ref": "download"}})
        await db.payroll_sync_log.insert_one({"tenant_id": tenant_id, "at": now, "ok": True, "count": len(rows), "mode": "file", "ref": "download"})
    return Response(body, media_type="text/csv", headers={"Content-Disposition": f'attachment; filename="telestaff_changes_{_date.today().isoformat()}.csv"'})


@router.post("/test")
async def test_connection(tenant_id: str, current_user: dict = Depends(require_super_admin())):
    """Checks the saved SFTP login or API sign-in without sending any payroll lines."""
    await _tenant(tenant_id)
    cfg = await ps.get_config(tenant_id)
    try:
        msg = await ps.test_connection(tenant_id, cfg)
        return {"ok": True, "message": msg}
    except Exception as e:
        return {"ok": False, "message": str(e)[:300] or "Connection failed"}
