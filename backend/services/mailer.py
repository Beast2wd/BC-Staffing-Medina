"""Outbound email through the department's own Resend account (RESEND_API_KEY / RESEND_FROM_EMAIL).
All bodies come from server-side templates; recipients come from user records."""
import base64
import ipaddress
import logging
import os
import re
from html import escape
from html.parser import HTMLParser
from typing import List, Optional
from urllib.parse import urlparse

import httpx

logger = logging.getLogger("mailer")

RESEND_URL = "https://api.resend.com/emails"
BRAND = "BC Staffing 360"
# Resend's shared test sender works before a domain is verified (delivers to the account owner's inbox only)
DEFAULT_FROM = "onboarding@resend.dev"


def api_key() -> Optional[str]:
    return (os.environ.get("RESEND_API_KEY") or "").strip() or None


def from_address() -> str:
    return (os.environ.get("RESEND_FROM_EMAIL") or "").strip() or DEFAULT_FROM


def configured() -> bool:
    return api_key() is not None


def config_status() -> dict:
    return {"provider": "resend", "configured": configured(), "api_key_set": configured(), "sender_email": from_address(), "using_test_sender": from_address() == DEFAULT_FROM}


_SHORTENERS = ("bit.ly", "tinyurl.com", "t.co", "is.gd", "cutt.ly", "goo.gl", "rebrand.ly")
_CRED_ASK = ("reply with your password", "reply with the code", "send your password", "cvv", "send us your password", "enter your password below",
             "confirm your card number", "your full card number", "seed phrase", "recovery phrase", "verify your card", "social security number", "confirm your bank details")
_HOSTISH = re.compile(r"\b(?:https?://)?((?:[a-z0-9-]+\.)+[a-z]{2,})", re.I)


def _host_ok(host: str) -> bool:
    if not host or "xn--" in host:
        return False
    try:
        ipaddress.ip_address(host)
        return False
    except ValueError:
        pass
    return not any(host == s or host.endswith("." + s) for s in _SHORTENERS)


def _same_site(shown: str, real: str) -> bool:
    return shown == real or real.endswith("." + shown) or shown.endswith("." + real)


class _EmailScan(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tags, self.urls, self.anchors = set(), [], []
        self._href, self._text = None, []

    def handle_starttag(self, tag, attrs):
        self.tags.add(tag.lower())
        self.urls += [v for k, v in attrs if k.lower() in ("href", "src") and v]
        if tag.lower() == "a":
            self._href = dict((k.lower(), v) for k, v in attrs).get("href")
            self._text = []

    def handle_data(self, data):
        if self._href is not None:
            self._text.append(data)

    def handle_endtag(self, tag):
        if tag.lower() == "a" and self._href is not None:
            self.anchors.append((self._href, "".join(self._text)))
            self._href, self._text = None, []


def assert_safe_email(subject: str, html: str) -> None:
    """Structural hygiene gate: no forms/inputs, no credential asks, https-only links that match their anchor text."""
    scan = _EmailScan()
    scan.feed(html)
    if scan.tags & {"form", "input", "textarea", "select"}:
        raise ValueError("No forms or input fields in email")
    body = f"{subject}\n{html}".lower()
    for p in _CRED_ASK:
        if p in body:
            raise ValueError(f"Email asks the recipient for credentials: {p!r}")
    for url in scan.urls:
        low = url.strip().lower()
        if low.startswith(("mailto:", "tel:", "cid:", "#")):
            continue
        if not low.startswith("https://"):
            raise ValueError(f"Email links/assets must be absolute https: {url!r}")
        host = urlparse(low).hostname or ""
        if not _host_ok(host) or urlparse(low).username is not None:
            raise ValueError(f"Shortened, numeric-host or credential-bearing URL: {url!r}")
    for href, text in scan.anchors:
        real = urlparse(href.strip().lower()).hostname or ""
        if not real:
            continue
        for m in _HOSTISH.finditer(text):
            if not _same_site(m.group(1).lower(), real):
                raise ValueError(f"Anchor text {m.group(1)!r} does not match link host {real!r}")


def wrap_html(recipient_name: str, inner_html: str, heading: str = BRAND) -> str:
    """Standard department template around already-escaped inner HTML (department name/logo filled in at send time)."""
    sub = f'<div style="font-size:13px;font-weight:normal;margin-top:4px">{escape(heading)}</div>' if heading != BRAND else ""
    return (f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-family:Arial,sans-serif;color:#222;line-height:1.5">'
            f'<tr><td style="background:#b91c1c;color:#fff;padding:18px 24px;font-size:18px;font-weight:bold"><!--TENANT_LOGO--><span style="vertical-align:middle"><!--TENANT_NAME-->{escape(BRAND)}<!--/TENANT_NAME--></span>{sub}</td></tr>'
            f'<tr><td style="padding:20px 24px;background:#fafafa"><p style="margin-top:0">Hello {escape(recipient_name or "")},</p>{inner_html}</td></tr>'
            f'<tr><td style="padding:12px 24px;font-size:12px;color:#777">Automated message from {escape(BRAND)}<!--ON_BEHALF-->. We never ask for usernames, passwords, or personal identification information by email.</td></tr></table>')


_ISO = re.compile(r"(?<![\d/=-])(\d{4})-(\d{2})-(\d{2})(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?(?![\d-])")
_MONTHS = {m: i for i, m in enumerate(["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1)}
_NAMED = re.compile(r"\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.? (\d{1,2}),? (\d{4})\b")


def us_dates(text: str) -> str:
    """Every date in outgoing email reads MM/DD/YYYY."""
    text = _ISO.sub(lambda m: f"{m.group(2)}/{m.group(3)}/{m.group(1)}", text)
    return _NAMED.sub(lambda m: f"{_MONTHS[m.group(1)[:3].lower()]:02d}/{int(m.group(2)):02d}/{m.group(3)}", text)


def _us_dates_html(html: str) -> str:
    # Text between tags only, so link URLs and attributes stay untouched
    return re.sub(r">([^<]+)<", lambda m: ">" + us_dates(m.group(1)) + "<", html)


async def _branding(to: str, tenant_id: Optional[str]) -> dict:
    """Department email branding (Super Admin › Features): display name + logo; tenant from kwarg or the recipient's account."""
    from database import db
    from routes.public_assets_routes import logo_url
    if not tenant_id:
        rx = {"$regex": f"^{re.escape(to)}$", "$options": "i"}
        doc = await db.users.find_one({"email": rx}, {"_id": 0, "tenant_id": 1}) or await db.personnel.find_one({"contact_email": rx}, {"_id": 0, "tenant_id": 1})
        tenant_id = (doc or {}).get("tenant_id")
    if not tenant_id:
        return {"name": "", "logo": ""}
    t = await db.tenants.find_one({"id": tenant_id}, {"_id": 0, "name": 1, "settings.email_branding": 1}) or {}
    b = (t.get("settings") or {}).get("email_branding") or {}
    name = (b.get("display_name") or "").strip()
    return {"name": name, "logo": await logo_url(tenant_id) if b.get("show_logo", True) else ""}


def _apply_branding(html: str, b: dict) -> str:
    logo = (f'<img src="{escape(b["logo"])}" alt="" height="44" style="height:44px;width:auto;vertical-align:middle;margin-right:12px;border:0">' if b.get("logo") else "")
    html = html.replace("<!--TENANT_LOGO-->", logo)
    if b.get("name"):
        html = re.sub(r"<!--TENANT_NAME-->.*?<!--/TENANT_NAME-->", escape(b["name"]), html, count=1, flags=re.S)
        html = html.replace("<!--ON_BEHALF-->", f" on behalf of {escape(b['name'])}")
    return html.replace("<!--ON_BEHALF-->", "")


async def send_email(*, to: str, recipient_name: str, subject: str, html: str, attachments: Optional[List[dict]] = None, tenant_id: Optional[str] = None) -> dict:
    """attachments: [{"filename": str, "content": bytes}] → Resend base64 attachments. Returns {success, email, name, error, id}."""
    to = (to or "").strip().lower()
    result = {"success": False, "email": to, "name": recipient_name, "error": None, "id": None}
    key = api_key()
    if not key:
        result["error"] = "Email not configured — add RESEND_API_KEY"
        return result
    if not to:
        result["error"] = "No email address"
        return result
    subject, html = us_dates(subject), _us_dates_html(html)
    brand = {"name": "", "logo": ""}
    if "<!--TENANT_LOGO-->" in html:
        try:
            brand = await _branding(to, tenant_id)
        except Exception as e:
            logger.warning("Email branding skipped: %s", e)
        html = _apply_branding(html, brand)
    try:
        assert_safe_email(subject, html)
    except ValueError as e:
        result["error"] = str(e)
        logger.error("Email blocked by hygiene gate: %s", e)
        return result
    sender_name = (brand["name"] or BRAND).replace('"', "").replace("<", "").replace(">", "")
    payload = {"from": f"{sender_name} <{from_address()}>", "to": [to], "subject": subject, "html": html}
    if attachments:
        payload["attachments"] = [{"filename": a["filename"], "content": base64.b64encode(a["content"]).decode()} for a in attachments]
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            resp = await client.post(RESEND_URL, headers={"Authorization": f"Bearer {key}"}, json=payload)
        if resp.status_code in (200, 201, 202):
            result["success"], result["id"], result["status_code"] = True, resp.json().get("id"), resp.status_code
            logger.info("Resend accepted email to %s: %s", to, subject)
            return result
        try:
            msg = resp.json().get("message") or resp.text
        except ValueError:
            msg = resp.text
        result["error"], result["status_code"] = f"Resend {resp.status_code}: {msg}"[:300], resp.status_code
        logger.error("Resend send to %s failed: %s", to, result["error"])
    except Exception as e:
        result["error"] = str(e)[:300]
        logger.error("Resend send error to %s: %s", to, e)
    return result
