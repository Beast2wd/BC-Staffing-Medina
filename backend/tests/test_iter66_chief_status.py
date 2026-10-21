import requests
API = [l.split("=", 1)[1].strip() for l in open("/app/frontend/.env") if l.startswith("REACT_APP_BACKEND_URL")][0] + "/api"
tok = requests.post(f"{API}/auth/login", json={"payroll_number": "100001", "password": "admin123"}).json()["access_token"]
H = {"Authorization": f"Bearer {tok}"}


def call(m, p, **kw):
    r = requests.request(m, f"{API}/tactical{p}", headers=H, **kw)
    return r.status_code, r.json()


def chief(text, iid):
    r = requests.post(f"{API}/voice-command/parse", headers=H, data={"date": "2026-06-10", "transcript": text, "incident_id": iid, "page": "tactical"})
    assert r.status_code == 200, r.text
    return r.json()


def test_chief_answers_worksheet_questions():
    made = []
    try:
        s, inc = call("post", "/incidents", json={"date": "2026-06-10", "address": "FM 471 rail spur", "incident_type": "Hazmat", "template": "standard", "start_timer": True}); assert s == 200, inc
        iid = inc["id"]; made.append(iid)
        grp = next(g for g in inc["groups"] if "taging" not in g["name"])
        call("post", f"/incidents/{iid}/units/{inc['units'][0]['id']}/assign", json={"group_id": grp["id"]})
        call("patch", f"/incidents/{iid}/hazmat/field", json={"section": "material", "field": "product", "text": "Anhydrous ammonia · UN 1005"})
        call("patch", f"/incidents/{iid}/hazmat/field", json={"section": "material", "field": "un", "text": "1005"})
        call("patch", f"/incidents/{iid}/hazmat/field", json={"section": "material", "field": "guide", "text": "ERG Guide 125 — Gases - Toxic and/or Corrosive"})
        call("patch", f"/incidents/{iid}/hazmat/field", json={"section": "zones", "field": "isolation", "text": "Isolate 100 ft small / 1000 ft large"})
        call("patch", f"/incidents/{iid}/hazmat/ppe", json={"level": "A", "team": "E10 Entry 1"})
        call("post", f"/incidents/{iid}/hazmat/zones/hot/toggle")
        call("post", f"/incidents/{iid}/benchmarks/isolate/complete")
        s, inc = call("post", f"/incidents/{iid}/hazmat/entry", json={"team": "E10 Entry 1", "ppe": "A", "air_min": 30}); assert s == 200
        s, inc = call("post", f"/incidents/{iid}/hazmat/entry", json={"team": "E12 Entry 2", "ppe": "A", "air_min": 45}); assert s == 200
        e2 = inc["hazmat"]["entries"][1]
        call("post", f"/incidents/{iid}/hazmat/entry/{e2['id']}/exit")

        res = chief("what product are we dealing with", iid)
        print("Q product:", res["intent"], "|", res.get("answer"))
        assert res["intent"] == "question" and "ammonia" in (res.get("answer") or "").lower(), res

        res = chief("what's the ERG guide and isolation distance", iid)
        print("Q erg:", res["intent"], "|", res.get("answer"))
        a = (res.get("answer") or "").lower()
        assert res["intent"] == "question" and ("125" in a or "one two five" in a or "twenty-five" in a or "twenty five" in a) and ("100" in a or "hundred" in a), res

        res = chief("who is in the hot zone and is anyone waiting on decon", iid)
        print("Q entries:", res["intent"], "|", res.get("answer"))
        a = (res.get("answer") or "").lower()
        assert res["intent"] == "question" and "entry 1" in a and "entry 2" in a, res

        res = chief("Chief, status", iid)
        print("STATUS:", res["intent"], "|", res.get("answer"))
        a = (res.get("answer") or "").lower()
        assert res["intent"] == "question" and "ammonia" in a and "decon" in a and ("entry" in a or "e10" in a or "e12" in a), res

        res = chief("how many patients are trapped", iid)
        print("Q n/a:", res["intent"], "|", res.get("answer") or res.get("clarification"))
        assert res["intent"] in ("question", "unknown")
        print("ALL OK")
    finally:
        for i in made:
            call("post", f"/incidents/{i}/terminate"); call("delete", f"/incidents/{i}")


if __name__ == "__main__":
    test_chief_answers_worksheet_questions()
