import requests
API = [l.split("=", 1)[1].strip() for l in open("/app/frontend/.env") if l.startswith("REACT_APP_BACKEND_URL")][0] + "/api"
tok = requests.post(f"{API}/auth/login", json={"payroll_number": "100001", "password": "admin123"}).json()["access_token"]
H = {"Authorization": f"Bearer {tok}"}
def call(m, p, **kw):
    r = requests.request(m, f"{API}/tactical{p}", headers=H, **kw)
    return r.status_code, (r.json() if "json" in r.headers.get("content-type", "") else r.content)


def test_voice_checks_decon():
    made = []
    try:
        # ---- hazmat board: idempotent benchmark complete, checklist complete, decon alert log ----
        s, inc = call("post", "/incidents", json={"date": "2026-06-10", "address": "FM 471 rail spur", "incident_type": "Hazmat", "template": "standard"}); assert s == 200, inc
        iid = inc["id"]; made.append(iid)
        unit = inc["units"][0]; grp = next(g for g in inc["groups"] if "taging" not in g["name"])
        s, inc = call("post", f"/incidents/{iid}/units/{unit['id']}/assign", json={"group_id": grp["id"]}); assert s == 200
        s, inc = call("post", f"/incidents/{iid}/benchmarks/decon/complete"); assert s == 200 and any(b["key"] == "decon" for b in inc["benchmarks"]) and not inc.get("already_done"), inc.get("detail")
        assert inc["timeline"][-1]["text"] == "BENCHMARK — Decon Operational", inc["timeline"][-1]
        n = len(inc["timeline"])
        s, inc = call("post", f"/incidents/{iid}/benchmarks/decon/complete"); assert s == 200 and inc.get("already_done") and len(inc["timeline"]) == n and any(b["key"] == "decon" for b in inc["benchmarks"]); print("benchmark complete is idempotent")
        s, r = call("post", f"/incidents/{iid}/benchmarks/water/complete"); assert s == 404
        s, inc = call("post", f"/incidents/{iid}/checks/complete", json={"kind": "hazmat_notify", "key": "chemtrec"}); assert s == 200 and inc["hazmat"]["comms"]["notifications"]["chemtrec"] and "CHEMTREC" in inc["timeline"][-1]["text"]; print("check:", inc["timeline"][-1]["text"])
        n = len(inc["timeline"])
        s, inc = call("post", f"/incidents/{iid}/checks/complete", json={"kind": "hazmat_notify", "key": "chemtrec"}); assert s == 200 and inc.get("already_done") and len(inc["timeline"]) == n
        s, inc = call("post", f"/incidents/{iid}/checks/complete", json={"kind": "hazmat_tactic", "key": "dike"}); assert s == 200 and inc["hazmat"]["tactics"]["checks"]["dike"]
        s, inc = call("post", f"/incidents/{iid}/checks/complete", json={"kind": "hazmat_zone", "key": "hot"}); assert s == 200 and inc["hazmat"]["zones"]["hot"]
        s, r = call("post", f"/incidents/{iid}/checks/complete", json={"kind": "mvc_hazard", "key": "battery"}); assert s == 400, (s, r)  # not an MVC board
        s, r = call("post", f"/incidents/{iid}/checks/complete", json={"kind": "nope", "key": "x"}); assert s == 404
        # decon thresholds + alert log
        s, inc = call("patch", f"/incidents/{iid}/hazmat/field", json={"section": "tactics", "field": "decon_warn", "text": "8"}); assert s == 200 and inc["hazmat"]["tactics"]["decon_warn"] == "8"
        s, inc = call("patch", f"/incidents/{iid}/hazmat/field", json={"section": "tactics", "field": "decon_alert", "text": "12"}); assert s == 200
        s, inc = call("post", f"/incidents/{iid}/hazmat/entry", json={"team": "E10 Entry 1", "ppe": "A", "air_min": 30}); assert s == 200; e = inc["hazmat"]["entries"][0]
        s, r = call("post", f"/incidents/{iid}/hazmat/entry/{e['id']}/decon-alert", json={"stage": "warn"}); assert s == 400, r  # still inside
        s, inc = call("post", f"/incidents/{iid}/hazmat/entry/{e['id']}/exit"); assert s == 200
        s, inc = call("post", f"/incidents/{iid}/hazmat/entry/{e['id']}/decon-alert", json={"stage": "warn"}); assert s == 200 and inc["hazmat"]["entries"][0]["decon_warn_at"] and inc["timeline"][-1]["text"].startswith("DECON WARNING"); print("alert:", inc["timeline"][-1]["text"])
        n = len(inc["timeline"])
        s, inc = call("post", f"/incidents/{iid}/hazmat/entry/{e['id']}/decon-alert", json={"stage": "warn"}); assert s == 200 and len(inc["timeline"]) == n
        s, inc = call("post", f"/incidents/{iid}/hazmat/entry/{e['id']}/decon-alert", json={"stage": "alert"}); assert s == 200 and inc["timeline"][-1]["text"].startswith("DECON OVERDUE")
        s, r = call("post", f"/incidents/{iid}/hazmat/entry/{e['id']}/decon-alert", json={"stage": "bogus"}); assert s == 400
        s, inc = call("post", f"/incidents/{iid}/hazmat/entry/{e['id']}/decon"); assert s == 200
        s, r = call("post", f"/incidents/{iid}/hazmat/entry/{e['id']}/decon-alert", json={"stage": "alert"}); assert s == 400  # deconned

        # ---- voice: hazmat benchmark + checklist orders resolve (no audio, transcript path) ----
        def chief(text):
            r = requests.post(f"{API}/voice-command/parse", headers=H, data={"date": "2026-06-10", "transcript": text, "incident_id": iid, "page": "tactical"})
            assert r.status_code == 200, r.text
            return r.json()
        res = chief("product identified")
        print("voice:", res["intent"], [o.get("summary") for o in res["orders"]], res.get("clarification"))
        assert res["intent"] == "orders" and res["orders"][0]["type"] == "tactical_benchmark" and res["orders"][0]["key"] == "identify", res
        res = chief("decon is operational")
        print("voice already:", res["intent"], res.get("clarification"))
        assert res["intent"] == "unknown" and "already" in (res.get("clarification") or ""), res
        res = chief("EPA has been notified")
        print("voice check:", res["intent"], [(o.get("type"), o.get("kind"), o.get("key"), o.get("summary")) for o in res["orders"]], res.get("clarification"))
        assert res["intent"] == "orders" and res["orders"][0]["type"] == "tactical_check" and res["orders"][0]["key"] == "epa", res
        res = chief("CHEMTREC notified")
        assert res["intent"] == "unknown" and "already" in (res.get("clarification") or ""), res

        # ---- MVC board: battery disconnected -> mvc_hazard check ----
        s, m = call("post", "/incidents", json={"date": "2026-06-10", "address": "I-35 MM 120", "incident_type": "MVC / Extrication", "template": "standard"}); assert s == 200
        mid = m["id"]; made.append(mid)
        def chief_m(text):
            r = requests.post(f"{API}/voice-command/parse", headers=H, data={"date": "2026-06-10", "transcript": text, "incident_id": mid, "page": "tactical"}); return r.json()
        res = chief_m("battery is disconnected")
        print("mvc voice:", res["intent"], [(o.get("type"), o.get("kind"), o.get("key")) for o in res["orders"]], res.get("clarification"))
        assert res["intent"] == "orders" and res["orders"][0]["type"] == "tactical_check" and res["orders"][0]["key"] == "battery", res
        s, m = call("post", f"/incidents/{mid}/checks/complete", json={"kind": "mvc_hazard", "key": "battery"}); assert s == 200 and m["mvc"]["hazards"]["battery"]

        print("ALL OK")
    finally:
        for i in made:
            call("post", f"/incidents/{i}/terminate"); call("delete", f"/incidents/{i}")


if __name__ == "__main__":
    test_voice_checks_decon()