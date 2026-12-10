# Payroll integration (UKG TeleStaff) - config, validation, export CSV, file-mode outbox, overtime touch hooks
import os
import time
import csv
import io
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
TID = "tenant-medina-county"
P = f"{BASE_URL}/api/tenants/{TID}/payroll-integration"
QA_PID = "7bbb52d2-f2b6-4167-a82c-90ac388a0941"
HEADER = "Action,EmployeeID,Name,WorkDate,StartTime,EndTime,Hours,WorkCode,SourceID"
STATE = {}


@pytest.fixture(scope="module")
def h():
    r = requests.post(f"{BASE_URL}/api/auth/login", json={"payroll_number": "100001", "password": "admin123"})
    assert r.status_code == 200, r.text
    j = r.json()
    return {"Authorization": f"Bearer {j.get('access_token') or j.get('token')}"}


def base_cfg(**kw):
    c = {"enabled": False, "system": "ukg_telestaff", "delivery": "file", "codes": {},
         "sftp": {"host": "", "port": 22, "username": "", "directory": ""},
         "api": {"base_url": "", "token_url": "", "client_id": "", "write_path": ""}}
    c.update(kw)
    return c


def rows(text):
    return list(csv.reader(io.StringIO(text)))


class TestAccess:
    def test_get_requires_super_admin(self, h):
        assert requests.get(P).status_code in (401, 403)
        # non-super-admin TEST_ user
        pn = f"TEST_PAY{int(time.time()) % 100000}"
        r = requests.post(f"{BASE_URL}/api/auth/register", headers=h, json={"payroll_number": pn, "password": "testpass123",
                          "name": "TEST_Payroll NonSA", "rank": "Firefighter", "role": "firefighter"})
        if r.status_code != 200:
            pytest.skip(f"could not create test user {r.status_code} {r.text}")
        uid = r.json()["id"]
        try:
            lr = requests.post(f"{BASE_URL}/api/auth/login", json={"payroll_number": pn, "password": "testpass123"})
            tok = lr.json().get("access_token") or lr.json().get("token")
            hh = {"Authorization": f"Bearer {tok}"}
            assert requests.get(P, headers=hh).status_code == 403
            assert requests.put(P, headers=hh, json=base_cfg()).status_code == 403
            assert requests.post(f"{P}/sync", headers=hh).status_code == 403
            assert requests.get(f"{P}/export?start=2026-12-01&end=2026-12-02", headers=hh).status_code == 403
        finally:
            requests.delete(f"{BASE_URL}/api/users/{uid}/permanent", headers=h)

    def test_get_view(self, h):
        r = requests.get(P, headers=h)
        assert r.status_code == 200
        j = r.json()
        assert set(j) >= {"config", "secrets_set", "counts", "log"}
        assert j["config"]["codes"]["REG"]

    def test_unknown_tenant_404(self, h):
        assert requests.get(f"{BASE_URL}/api/tenants/nope-xyz/payroll-integration", headers=h).status_code == 404


class TestValidation:
    def test_api_requires_https(self, h):
        r = requests.put(P, headers=h, json=base_cfg(enabled=True, delivery="api", api={"base_url": "http://x", "token_url": "https://y", "client_id": "c", "write_path": "/w"}))
        assert r.status_code == 400 and "https" in r.json()["detail"]

    def test_sftp_requires_host_user(self, h):
        r = requests.put(P, headers=h, json=base_cfg(enabled=True, delivery="sftp"))
        assert r.status_code == 400 and "SFTP" in r.json()["detail"]

    def test_bad_delivery(self, h):
        assert requests.put(P, headers=h, json=base_cfg(delivery="ftp")).status_code == 400

    def test_sync_disabled_400(self, h):
        assert requests.put(P, headers=h, json=base_cfg()).status_code == 200
        r = requests.post(f"{P}/sync", headers=h)
        assert r.status_code == 400 and r.json()["detail"] == "Turn on the payroll connection first"

    def test_export_bad_date(self, h):
        assert requests.get(f"{P}/export?start=12-01-2026&end=2026-12-08", headers=h).status_code == 400


class TestSecretsAndSftp:
    def test_secret_write_only_and_test_unreachable(self, h):
        r = requests.put(P, headers=h, json=base_cfg(enabled=False, delivery="sftp", sftp={"host": "10.255.255.1", "port": 22, "username": "TEST_u", "directory": "/in"},
                                                      sftp_password="TEST_secret_pw"))
        assert r.status_code == 200
        assert "TEST_secret_pw" not in r.text
        g = requests.get(P, headers=h)
        assert "TEST_secret_pw" not in g.text and "sftp_password" not in g.json()["config"]
        assert g.json()["secrets_set"]["sftp_password"] is True
        t0 = time.time()
        t = requests.post(f"{P}/test", headers=h, timeout=90)
        print("sftp test took", round(time.time() - t0, 1), t.text)
        assert t.status_code == 200 and t.json()["ok"] is False and t.json()["message"]

    def test_api_unreachable_graceful(self, h):
        r = requests.put(P, headers=h, json=base_cfg(enabled=False, delivery="api", api={"base_url": "https://invalid.example.invalid", "token_url": "https://invalid.example.invalid/token", "client_id": "c", "write_path": "/w"},
                                                      api_client_secret="TEST_cs"))
        assert r.status_code == 200 and "TEST_cs" not in r.text
        t = requests.post(f"{P}/test", headers=h, timeout=60)
        assert t.status_code == 200 and t.json()["ok"] is False
        print("api test", t.text)


class TestExportAndOutbox:
    def test_export_with_codes_and_telestaff(self, h):
        # set custom codes and a telestaff id for the QA member
        r = requests.put(P, headers=h, json=base_cfg(codes={"REG": "TEST_R", "OT": "TEST_OT", "VAC": "TEST_V", "SICK": "TEST_S", "HOL": "TEST_H"}))
        assert r.status_code == 200 and r.json()["config"]["codes"]["REG"] == "TEST_R"
        p = requests.get(f"{BASE_URL}/api/personnel/{QA_PID}", headers=h)
        STATE["person"] = p.json() if p.status_code == 200 else None
        up = requests.put(f"{BASE_URL}/api/personnel/{QA_PID}", headers=h, json={**{k: v for k, v in p.json().items() if k not in ("_id",)}, "telestaff_id": "TEST_TS99"})
        print("personnel put", up.status_code, up.text[:200])
        assert up.status_code == 200
        # create assigned OT on a past date
        ot = requests.post(f"{BASE_URL}/api/overtime", headers=h, json={"personnel_id": QA_PID, "date": "2026-12-03", "hours": 12, "station_id": "sta-10",
                                                                       "battalion_id": "bat-8110", "status": "assigned", "notes": "TEST_payroll"})
        print("ot create", ot.status_code, ot.text[:200])
        assert ot.status_code == 200
        STATE["ot"] = ot.json()["id"]
        e = requests.get(f"{P}/export?start=2026-12-01&end=2026-12-08", headers=h)
        assert e.status_code == 200 and "text/csv" in e.headers["content-type"]
        lines = e.text.strip().splitlines()
        assert lines[0] == HEADER
        rs = rows(e.text)[1:]
        codes = {r[7] for r in rs}
        print("codes", codes, "lines", len(rs))
        assert "TEST_R" in codes and "TEST_OT" in codes
        mine = [r for r in rs if r[8] == f"ot:{STATE['ot']}"]
        assert mine and mine[0][1] == "TEST_TS99" and mine[0][6] == "12" and mine[0][7] == "TEST_OT"
        # REG lines only for past days (<= today) and 24h default
        assert all(r[3] <= time.strftime("%Y-%m-%d", time.gmtime()) for r in rs if r[7] == "TEST_R")
        assert any(r[6] == "24" for r in rs if r[7] == "TEST_R")
        print("leave lines", [r for r in rs if r[7] in ("TEST_V", "TEST_S", "TEST_H")][:5])

    def test_file_mode_sync_pending_and_touch(self, h):
        r = requests.put(P, headers=h, json=base_cfg(enabled=True, delivery="file"))
        assert r.status_code == 200
        s1 = requests.post(f"{P}/sync?days=10", headers=h, timeout=60)
        assert s1.status_code == 200, s1.text
        print("sync1", s1.json()["queued"], s1.json()["counts"], s1.json()["status"])
        assert s1.json()["counts"]["ready"] > 0
        s2 = requests.post(f"{P}/sync?days=10", headers=h, timeout=60)
        assert s2.json()["queued"] == 0
        pend = requests.get(f"{P}/pending", headers=h, timeout=60)
        assert pend.status_code == 200 and pend.text.splitlines()[0] == HEADER
        print("pending rows", len(pend.text.splitlines()) - 1)
        v = requests.get(P, headers=h).json()
        assert v["counts"]["sent"] > 0 and v["counts"]["ready"] == 0
        # edit OT hours -> update queued
        ot = [o for o in requests.get(f"{BASE_URL}/api/overtime?date=2026-12-03", headers=h).json() if o["id"] == STATE["ot"]]
        body = {k: ot[0][k] for k in ("personnel_id", "date", "station_id", "battalion_id", "status", "notes")} if ot else \
            {"personnel_id": QA_PID, "date": "2026-12-03", "station_id": "sta-10", "battalion_id": "bat-8110", "status": "assigned", "notes": "TEST_payroll"}
        body["hours"] = 8
        u = requests.put(f"{BASE_URL}/api/overtime/{STATE['ot']}", headers=h, json=body)
        assert u.status_code == 200, u.text
        time.sleep(8)
        p2 = requests.get(f"{P}/pending", headers=h, timeout=60)
        rs = [r for r in rows(p2.text)[1:] if r[8] == f"ot:{STATE['ot']}"]
        print("after edit", rs)
        assert rs and rs[0][0] == "UPDATE" and rs[0][6] == "8"

    def test_delete_queues_delete(self, h):
        d = requests.delete(f"{BASE_URL}/api/overtime/{STATE['ot']}", headers=h)
        assert d.status_code == 200, d.text
        STATE["ot_deleted"] = True
        time.sleep(8)
        v = requests.get(P, headers=h).json()
        print("counts after delete (before pending)", v["counts"])
        auto_queued = v["counts"]["ready"] + v["counts"]["queued"]
        p = requests.get(f"{P}/pending", headers=h, timeout=60)
        rs = [r for r in rows(p.text)[1:] if r[8] == f"ot:{STATE['ot']}"]
        print("pending after delete", rs)
        assert rs and rs[0][0] == "DELETE"
        assert auto_queued > 0, "delete did not auto-queue via touch (only picked up by /pending re-diff)"
