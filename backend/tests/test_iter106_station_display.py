"""Iter106: station display boards — links/codes (BC/Admin), TV claim + token board feed, announcements, incident banner, revoke."""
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
    before = {l["station_id"]: l for l in requests.get(f"{API}/api/display/links", headers=admin).json()}
    made = {"incidents": [], "anns": []}
    yield {"admin": admin, "made": made, "before": before}
    for i in made["incidents"]:
        requests.delete(f"{API}/api/tactical/incidents/{i}", headers=admin)
    for a in made["anns"]:
        requests.delete(f"{API}/api/display/announcements/{a}", headers=admin)
    for l in requests.get(f"{API}/api/display/links", headers=admin).json():
        if l["station_id"] == "sta-10":  # scratch station link created here
            requests.delete(f"{API}/api/display/links/{l['id']}", headers=admin)


def test_link_claim_board_and_revoke(ctx):
    admin = ctx["admin"]
    r = requests.post(f"{API}/api/display/links", json={"station_id": "sta-10"}, headers=admin)
    assert r.status_code == 200, r.text
    link = r.json()
    assert link["code"].startswith("10-") and "token" not in link
    # TV claims with the code (no auth)
    assert requests.post(f"{API}/api/display/claim", json={"code": "10-ZZZZ"}).status_code == 404
    c = requests.post(f"{API}/api/display/claim", json={"code": link["code"].lower()})
    assert c.status_code == 200, c.text
    token = c.json()["token"]
    b = requests.get(f"{API}/api/display/board", params={"token": token})
    assert b.status_code == 200, b.text
    board = b.json()
    assert board["station"]["number"] == "10" and board["shift"] in "ABC" and board["tour_day"] in (1, 2)
    assert [a["name"] for a in board["apparatus"]] and all({"name", "riders", "open_seats"} <= set(a) for a in board["apparatus"])
    assert "off_today" in board and "announcements" in board and "incidents" in board and "generated_at" in board
    # rotating keeps the TV signed in, revoking signs it out
    r2 = requests.post(f"{API}/api/display/links", json={"station_id": "sta-10"}, headers=admin)
    assert r2.json()["code"] != link["code"]
    assert requests.get(f"{API}/api/display/board", params={"token": token}).status_code == 200
    assert requests.delete(f"{API}/api/display/links/{link['id']}", headers=admin).status_code == 200
    assert requests.get(f"{API}/api/display/board", params={"token": token}).status_code == 401
    assert requests.get(f"{API}/api/display/board", params={"token": "nope"}).status_code == 401


def test_announcements_and_incident_banner(ctx):
    admin, made = ctx["admin"], ctx["made"]
    link = requests.post(f"{API}/api/display/links", json={"station_id": "sta-10"}, headers=admin).json()
    token = requests.post(f"{API}/api/display/claim", json={"code": link["code"]}).json()["token"]
    a_all = requests.post(f"{API}/api/display/announcements", json={"text": "TEST_ all stations", "hours": 1}, headers=admin).json()
    a_15 = requests.post(f"{API}/api/display/announcements", json={"text": "TEST_ station 15 only", "station_id": "sta-15", "hours": 1}, headers=admin).json()
    made["anns"] += [a_all["id"], a_15["id"]]
    assert requests.post(f"{API}/api/display/announcements", json={"text": "   "}, headers=admin).status_code == 400
    texts = [x["text"] for x in requests.get(f"{API}/api/display/board", params={"token": token}).json()["announcements"]]
    assert "TEST_ all stations" in texts and "TEST_ station 15 only" not in texts
    # live incident with one of our units working shows in the banner
    r = requests.post(f"{API}/api/tactical/incidents", json={"date": date.today().isoformat(), "address": "TEST_ 1 Banner Rd", "incident_type": "Structure Fire", "template": "standard", "start_timer": True}, headers=admin)
    iid = r.json()["id"]
    made["incidents"].append(iid)
    inc = requests.get(f"{API}/api/tactical/incidents/{iid}", headers=admin).json()
    l10 = next(u for u in inc["units"] if u["name"] == "Ladder 10")
    staging = next(g for g in inc["groups"] if g["name"] == "Staging")
    requests.post(f"{API}/api/tactical/incidents/{iid}/units/{l10['id']}/assign", json={"group_id": staging["id"]}, headers=admin)
    board = requests.get(f"{API}/api/display/board", params={"token": token}).json()
    banner = next(i for i in board["incidents"] if i["id"] == iid)
    assert banner["address"] == "TEST_ 1 Banner Rd" and banner["type"] == "Structure Fire" and "Ladder 10" in banner["our_units"]
    assert "Engine 15" not in banner["units"]  # available-but-not-dispatched units are not shown
    requests.delete(f"{API}/api/tactical/incidents/{iid}", headers=admin)
    made["incidents"].remove(iid)
    assert all(i["id"] != iid for i in requests.get(f"{API}/api/display/board", params={"token": token}).json()["incidents"])
