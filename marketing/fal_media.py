"""Fal queue inference through the Emergent Universal Key (queue inference only, not Fal Platform APIs)."""
import os
import time
from urllib.parse import urlparse

import requests
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")

EMERGENT_LLM_KEY = os.environ["EMERGENT_LLM_KEY"]
INTEGRATION_PROXY_BASE = os.environ.get("INTEGRATION_PROXY_URL", "https://integrations.emergentagent.com").rstrip("/")
CONTROL_BASE = f"{INTEGRATION_PROXY_BASE}/api/v1/fal"
PUBLIC_QUEUE_BASE = f"{CONTROL_BASE}/queue"
QUEUE_ORIGIN = "https://queue.fal.run"


class MediaError(Exception):
    pass


def _headers(extra=None):
    h = {"Authorization": f"Bearer {EMERGENT_LLM_KEY}", "Content-Type": "application/json"}
    if os.environ.get("job_id"):
        h["X-App-ID"] = h["X-Job-ID"] = os.environ["job_id"]
    if os.environ.get("run_id"):
        h["X-Environment-ID"] = os.environ["run_id"]
    if extra:
        h.update(extra)
    return h


def _trusted(url):
    c, q = urlparse(url), urlparse(PUBLIC_QUEUE_BASE)
    if c.scheme != q.scheme or c.netloc != q.netloc or not c.path.startswith(q.path.rstrip("/") + "/"):
        raise MediaError("untrusted queue url")
    return url


def _get(url, deadline, timeout=30):
    delay = 1
    for attempt in range(5):
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise MediaError("timed out")
        try:
            return requests.get(url, headers=_headers(), timeout=min(timeout, remaining))
        except (requests.ConnectTimeout, requests.ReadTimeout, requests.ConnectionError):
            if attempt == 4:
                raise
            time.sleep(delay)
            delay *= 2


def run(endpoint_id, payload, timeout_seconds=1200):
    for attempt in range(6):
        r = requests.post(f"{CONTROL_BASE}/proxy", headers=_headers({"X-Fal-Target-Url": f"{QUEUE_ORIGIN}/{endpoint_id}"}), json=payload, timeout=60)
        if r.status_code in (502, 503, 429) and attempt < 5:
            time.sleep(30 * (attempt + 1))
            continue
        break
    if r.status_code == 402:
        raise MediaError("Insufficient Universal Key credits")
    if r.status_code >= 400:
        raise MediaError(f"submit {r.status_code}: {r.text[:300]}")
    sub = r.json()
    status_url, response_url = _trusted(sub["status_url"]), _trusted(sub["response_url"])
    deadline = time.monotonic() + timeout_seconds
    while time.monotonic() < deadline:
        s = _get(status_url, deadline)
        s.raise_for_status()
        body = s.json()
        st = (body.get("status") or "").upper()
        if st in ("COMPLETED", "OK"):
            if body.get("error"):
                raise MediaError(str(body["error"]))
            out = _get(response_url, deadline, 60)
            out.raise_for_status()
            return out.json()
        if st in ("FAILED", "CANCELLED", "CANCELED", "ERROR"):
            raise MediaError(f"generation {st}")
        time.sleep(3)
    raise MediaError("timed out")


def download(url, path):
    with requests.get(url, stream=True, timeout=120) as r:
        r.raise_for_status()
        with open(path, "wb") as f:
            for chunk in r.iter_content(1 << 16):
                f.write(chunk)
    return path
