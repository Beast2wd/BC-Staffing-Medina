"""Department logo as a small hosted PNG (emails can't show the big base64 logo stored in settings)."""
import base64
import hashlib
import io
from typing import Optional

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import Response

from database import db

router = APIRouter(prefix="/public", tags=["Public assets"])
_public_base = {"url": ""}


async def remember_base(request: Request):
    """Keep the app's public https origin so background emails can link hosted images."""
    host = request.headers.get("x-forwarded-host") or ""
    if not host or "localhost" in host or host.startswith(("10.", "127.")):
        return
    url = f"https://{host.split(',')[0].strip()}"
    if url != _public_base["url"]:
        _public_base["url"] = url
        await db.platform_settings.update_one({"id": "public_base"}, {"$set": {"id": "public_base", "url": url}}, upsert=True)


async def public_base() -> str:
    if not _public_base["url"]:
        doc = await db.platform_settings.find_one({"id": "public_base"}, {"_id": 0, "url": 1})
        _public_base["url"] = (doc or {}).get("url", "")
    return _public_base["url"]


async def _logo_src(tenant_id: str) -> str:
    t = await db.tenants.find_one({"id": tenant_id}, {"_id": 0, "settings.logo_url": 1, "logo_url": 1})
    return ((t or {}).get("settings") or {}).get("logo_url") or (t or {}).get("logo_url") or ""


async def logo_png(tenant_id: str) -> Optional[tuple]:
    """(png_bytes, version) resized to fit 240px, cached until the logo changes."""
    src = await _logo_src(tenant_id)
    if not src.startswith("data:image"):
        return None
    ver = hashlib.sha256(src.encode()).hexdigest()[:12]
    cached = await db.tenant_logo_cache.find_one({"tenant_id": tenant_id, "ver": ver}, {"_id": 0, "png": 1})
    if cached:
        return cached["png"], ver
    from PIL import Image
    img = Image.open(io.BytesIO(base64.b64decode(src.split(",", 1)[1])))
    img.thumbnail((240, 240))
    buf = io.BytesIO()
    img.convert("RGBA").save(buf, "PNG", optimize=True)
    png = buf.getvalue()
    await db.tenant_logo_cache.update_one({"tenant_id": tenant_id}, {"$set": {"tenant_id": tenant_id, "ver": ver, "png": png}}, upsert=True)
    return png, ver


async def logo_url(tenant_id: Optional[str]) -> str:
    base = await public_base()
    if not tenant_id or not base:
        return ""
    got = await logo_png(tenant_id)
    return f"{base}/api/public/tenant-logo/{tenant_id}.png?v={got[1]}" if got else ""


@router.get("/tenant-logo/{tenant_id}.png")
async def tenant_logo(tenant_id: str):
    got = await logo_png(tenant_id)
    if not got:
        raise HTTPException(status_code=404, detail="No logo")
    return Response(got[0], media_type="image/png", headers={"Cache-Control": "public, max-age=86400"})
