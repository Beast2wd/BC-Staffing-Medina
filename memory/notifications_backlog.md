# Email / SMS provider wiring — to be done LAST (user decision 2026-06)

Central dispatcher: `backend/services/alerts.py::dispatch_alert()`
- in-app: sent immediately via user_notifications.create_notification (bell + WebSocket)
- email / sms: one row per recipient in Mongo `alert_outbox` {channel, to, subject, body, status queued|sent|failed, kind, metadata}
  - email: tries SendGrid (`routes/notifications_routes.send_email_notification`) and leaves status=queued on failure
  - sms: queued only (Twilio to be removed/replaced — provider not chosen)
- Admin sees queued counts at GET /api/truck-checks/alert-outbox and in Admin Settings → Apparatus Checks → Equipment alert recipients.

When the provider is connected: add a drain job (cron) that sends `alert_outbox` rows with status=queued, oldest first, and marks sent/failed.

## Workflows that need email/SMS (route all through dispatch_alert)
1. Equipment alerts from failed apparatus checks (roster: settings.truck_checks.alert_roster) — DONE, outbox-ready
2. Leave / trade request approvals & decisions (requests_routes.notify_approvers → in-app only today)
3. Trade reminders + leave projections (cron_routes) — SendGrid/Make.com legacy
4. Fill-in / movement notifications (fillin_routes.notify_movement)
5. Broadcasts (notifications_routes.send_broadcast_notification — Twilio SMS + SendGrid legacy)
6. Future: apparatus check due reminders at shift change
