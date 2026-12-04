# Auth testing notes (custom JWT, payroll number + password)
- Read /app/memory/test_credentials.md.
- Lockout: 5 wrong passwords in 15 min -> 429 for 15 min. Clear with db.login_failures.delete_many({}) after tests.
- Email code at sign-in applies to non-super-admin admins + appointed controlled-log deleters when settings.security.code_signin is on.
- Idle lock: POST /api/auth/lock revokes the token jti; POST /api/auth/unlock {password} returns a fresh token.
