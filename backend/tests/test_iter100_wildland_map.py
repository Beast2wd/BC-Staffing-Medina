"""Iter100: wildland live map — crew GPS pings (any member, trail, stale flag, stop), LCES markers (officers; incident returned), NIFC perimeters + FIRMS feeds."""
import os
from datetime import date

import pytest
import requests

API = (os.environ.get("REACT_APP_BACKEND_URL") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()).rstrip("/")


def login(payroll, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": payroll, "password": pw})
    r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture(scope="module")
def ctx():
    admin = login("100001", "admin123")
    r = requests.post(f"{API}/api/tactical/incidents", json={"date": date.today().isoformat(), "address": "TEST_ Brush Rd", "latitude": 29.35, "longitude": -98.88, "incident_type": "Brush Fire", "template": "brush", "start_timer": False}, headers=admin)
    assert r.status_code == 200, r.text
    iid = r.json()["id"]
    yield {"admin": admin, "iid": iid}
    requests.delete(f"{API}/api/tactical/incidents/{iid}", headers=admin)


def test_locations_ping_trail_stop(ctx):
    admin, iid = ctx["admin"], ctx["iid"]
    r = requests.post(f"{API}/api/tactical/incidents/{iid}/locations", json={"lat": 29.351, "lng": -98.881, "accuracy": 8, "speed": 1.2}, headers=admin)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["name"] == "Admin User" and d["last"]["lat"] == 29.351 and d["stale"] is False and len(d["trail"]) == 1
    r = requests.post(f"{API}/api/tactical/incidents/{iid}/locations", json={"lat": 29.352, "lng": -98.882, "at": "2026-01-01T00:00:00+00:00"}, headers=admin)
    assert len(r.json()["trail"]) == 2 and r.json()["stale"] is True  # replayed old queue point → stale until a fresh ping
    lst = requests.get(f"{API}/api/tactical/incidents/{iid}/locations", headers=admin).json()
    assert len(lst) == 1 and lst[0]["user_id"] == d["user_id"]
    assert requests.post(f"{API}/api/tactical/incidents/{iid}/locations", json={"lat": 95, "lng": 0}, headers=admin).status_code == 400
    assert requests.delete(f"{API}/api/tactical/incidents/{iid}/locations/me", headers=admin).json()["ok"] is True
    assert requests.get(f"{API}/api/tactical/incidents/{iid}/locations", headers=admin).json()[0]["sharing"] is False


def test_markers_crud_returns_incident(ctx):
    admin, iid = ctx["admin"], ctx["iid"]
    types = requests.get(f"{API}/api/tactical/geo/marker-types", headers=admin).json()
    assert "safety_zone" in types and "lookout" in types
    r = requests.post(f"{API}/api/tactical/incidents/{iid}/markers", json={"type": "safety_zone", "lat": 29.353, "lng": -98.883, "label": "Black — SZ 1"}, headers=admin)
    assert r.status_code == 200, r.text
    inc = r.json()
    assert inc["id"] == iid and len(inc["map_markers"]) == 1 and inc["map_markers"][0]["label"] == "Black — SZ 1"
    assert any(e["text"].startswith("Map: Safety zone — Black — SZ 1") for e in inc["timeline"])
    mid = inc["map_markers"][0]["id"]
    assert requests.post(f"{API}/api/tactical/incidents/{iid}/markers", json={"type": "bogus", "lat": 0, "lng": 0}, headers=admin).status_code == 400
    r = requests.delete(f"{API}/api/tactical/incidents/{iid}/markers/{mid}", headers=admin)
    assert r.status_code == 200 and r.json()["map_markers"] == []
    assert requests.delete(f"{API}/api/tactical/incidents/{iid}/markers/{mid}", headers=admin).status_code == 404


def test_public_feeds(ctx):
    admin = ctx["admin"]
    r = requests.get(f"{API}/api/tactical/geo/perimeters", params={"lat": 34.1, "lng": -118.3, "km": 150}, headers=admin)
    assert r.status_code in (200, 502), r.text  # external feed; 502 only if NIFC is down
    if r.status_code == 200:
        assert r.json()["type"] == "FeatureCollection" and "NIFC" in r.json()["source"]
    h = requests.get(f"{API}/api/tactical/geo/hotspots", params={"lat": 34.1, "lng": -118.3}, headers=admin)
    assert h.status_code in (200, 502)
    if h.status_code == 200:
        assert "available" in h.json() and isinstance(h.json()["features"], list)
