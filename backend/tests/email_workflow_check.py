"""System-wide email workflow check: triggers each email-producing workflow with BC Castillo (123456) as the recipient
and confirms Resend accepted the message (backend log line 'Resend accepted email to … : <subject>')."""
import os, re, subprocess, sys, time, requests

API = subprocess.check_output("grep REACT_APP_BACKEND_URL /app/frontend/.env | cut -d= -f2", shell=True, text=True).strip()
LOG = "/var/log/supervisor/backend.err.log"
BC_PID = "b6846340-e112-43d9-a2be-c2ac43d41aae"
CAPT_PID = "35b58df8-064c-45d6-bcb7-4f4d9339fca6"


def login(p, pw):
    r = requests.post(f"{API}/api/auth/login", json={"payroll_number": p, "password": pw}); r.raise_for_status()
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def accepted_since(mark):
    txt = open(LOG, encoding="utf-8", errors="ignore").read()
    tail = txt[mark:]
    return re.findall(r"Resend accepted email to (\S+): (.*)", tail), [m for m in re.findall(r"Resend send to (\S+) failed: (.*)", tail)]


a = login("100001", "admin123"); c = login("QACAPT", "qapass123")
bc_user = [u for u in requests.get(f"{API}/api/users", headers=a).json() if u["payroll_number"] == "123456"][0]
results = []


def step(name, fn):
    mark = os.path.getsize(LOG)
    try:
        info = fn()
    except Exception as e:
        results.append((name, "ERROR", str(e)[:120])); return
    time.sleep(4)
    ok, bad = accepted_since(mark)
    results.append((name, f"EMAIL ACCEPTED ×{len(ok)}" if ok else ("REFUSED: " + bad[0][1][:80] if bad else "NO EMAIL"), (info or "") + (" · " + "; ".join(s for _, s in ok) if ok else "")))


# 1 overtime approved
def overtime():
    recs = requests.get(f"{API}/api/overtime?date=2026-11-28", headers=a).json()
    r = [x for x in recs if x["personnel_id"] == BC_PID][0]
    body = {k: r[k] for k in ("personnel_id", "date", "hours", "station_id", "battalion_id")}
    requests.put(f"{API}/api/overtime/{r['id']}", json={**body, "status": "available"}, headers=a).raise_for_status()
    requests.put(f"{API}/api/overtime/{r['id']}", json={**body, "status": "assigned"}, headers=a).raise_for_status()
    return "overtime 11/28 re-assigned"


# 2 shift trade request from QA Captain → BC is the partner
def trade():
    r = requests.post(f"{API}/api/requests/trade", json={"partner_personnel_id": BC_PID, "my_date": "2026-12-03", "notes": "email test"}, headers=c)
    return f"trade POST {r.status_code} {r.text[:80] if r.status_code >= 400 else ''}"


# 3 leave entered on behalf of BC (approved) → BC notified
def leave():
    r = requests.post(f"{API}/api/requests/leave/on-behalf", json={"personnel_id": BC_PID, "leave_type": "vacation", "days": ["2026-12-20"], "hours": 24, "notes": "email test", "approve": True}, headers=a)
    return f"leave on-behalf {r.status_code} {r.text[:80] if r.status_code >= 400 else ''}"


# 4 broadcast with email
def broadcast():
    r = requests.post(f"{API}/api/notifications/broadcast", json={"recipients": [{"id": bc_user["id"], "name": bc_user["name"], "email": bc_user.get("email"), "phone": None}], "subject": "Email system test", "message": "Broadcast email workflow check.", "send_sms": False, "send_email": True}, headers=a)
    return f"broadcast {r.status_code}"


# 5 monthly controlled log
def monthly():
    r = requests.post(f"{API}/api/controlled/monthly-report/send-now", headers=a).json()
    return f"monthly log sent={r.get('sent')} failed={r.get('failed')}"


# 6 admin test email
def test_email():
    r = requests.post(f"{API}/api/notifications/test-email", params={"recipient_email": bc_user["email"]}, headers=a).json()
    return f"test-email success={r.get('success')}"


# 7 apparatus-check equipment alert (dispatch_alert path) — only if BC is on the alert roster
def equipment():
    return "see roster note"


for name, fn in [("Overtime approved", overtime), ("Shift trade request (BC as partner)", trade), ("Leave entered on behalf (approved)", leave), ("Broadcast notification (email)", broadcast), ("Monthly controlled log PDF", monthly), ("Admin test email", test_email)]:
    step(name, fn)

print(f"\nRecipient: {bc_user['name']} <{bc_user.get('email')}>\n")
for n, s, d in results:
    print(f"{'✅' if s.startswith('EMAIL') else '❌'} {n:38s} {s:28s} {d}")
