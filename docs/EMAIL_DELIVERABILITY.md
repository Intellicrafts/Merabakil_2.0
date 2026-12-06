# Email Deliverability — BoloVakil

This guide covers sending app email (sign-in codes, password resets, welcome and
booking emails) through the bolovakil.com mailbox at GoDaddy Professional Email,
and the DNS records that keep it out of Spam.

## 1. Sender mailbox (GoDaddy Professional Email)

App email is sent through the `admin@bolovakil.com` mailbox over SMTP.

- Webmail: https://email.secureserver.net (Titan)
- **Limit: 500 emails per day via SMTP per mailbox** (GoDaddy help article 31970).
  Every sign-up uses about 2 emails and every booking 2–3. If the app outgrows this,
  move to a transactional email service — that is a settings-only change.
- GoDaddy only accepts a From address that is the mailbox itself or one of its
  aliases. To send as `notifications@bolovakil.com`, add it as an alias of the
  mailbox first, then set `SMTP_FROM_EMAIL` to it.

## 2. Environment variables

Set these in `.env` (auth service and lawyer-marketplace both send email):

```env
SMTP_ENABLED=true
SMTP_HOST=smtpout.secureserver.net
SMTP_PORT=587
SMTP_USERNAME=admin@bolovakil.com
SMTP_PASSWORD=<mailbox password>
SMTP_FROM_EMAIL=admin@bolovakil.com
SMTP_FROM_NAME=BoloVakil
SMTP_REPLY_TO=admin@bolovakil.com
FRONTEND_URL=https://bolovakil.com
EMAIL_ASSET_BASE_URL=https://bolovakil.com
```

Port 587 with STARTTLS is what the email client uses (Compute Engine only blocks port 25).

Email template images (logo mark and icons) are bundled inside `legalos_common/email/assets/` and embedded inline in HTML, so they render reliably without depending on frontend static hosting.

To regenerate source PNGs after brand changes:

```bash
cd frontend && npm run email:generate
cp frontend/public/brand/mark-light.png backend/libs/legalos_common/legalos_common/email/assets/
cp frontend/public/email/icons/*.png backend/libs/legalos_common/legalos_common/email/assets/icons/
```

**Critical:** `SMTP_FROM_EMAIL` must be the authenticated mailbox (or its alias).
GoDaddy rejects other From addresses.

## 3. DNS records (GoDaddy DNS for bolovakil.com)

GoDaddy creates these when the mailbox is set up. Keep them; don't replace them
when adding website records:

| Record | Value |
|---|---|
| MX `@` | `mailstore1.secureserver.net` (10), `smtp.secureserver.net` (0) |
| TXT `@` (SPF) | `v=spf1 include:secureserver.net -all` |
| TXT `_dmarc` | `v=DMARC1; p=quarantine; adkim=r; aspf=r; …` |

If a transactional email service is added later, add its SPF include to the same
TXT record (one SPF record per domain) and its DKIM records alongside.

## 4. Verify configuration

### Quick SMTP test

```bash
.venv/bin/python backend/scripts/test_smtp.py you@gmail.com
```

### Gmail "Show original"

Send a test OTP from register/login, open the message in Gmail → **Show original**:

- `SPF: PASS`
- `DKIM: PASS`
- `DMARC: PASS`

### mail-tester.com (optional)

Send the test script output to the address mail-tester provides. Target score ≥ 9/10.

## 5. Troubleshooting

| Symptom | Likely cause | Fix |
|---------|--------------|-----|
| No email at all | `SMTP_ENABLED=false` or empty credentials | Set env vars, restart auth service |
| API says "Unable to send verification email" | SMTP auth failure or network | Check the mailbox password, port 587, firewall |
| Lands in Spam | SPF/DKIM/DMARC missing or From mismatch | Complete DNS setup; align From with Username |
| OTP not received in production | SMTP not configured or blocked | Set production SMTP env vars and verify DNS |

## 6. Email types sent by BoloVakil

| Email | Service | Trigger |
|-------|---------|---------|
| Email verification OTP | auth | Register step 1 |
| Login OTP | auth | Login with email code |
| Password reset | auth | Forgot password |
| Welcome | auth | After registration |
| Booking / appointment lifecycle | lawyer-marketplace | Consultation events |

All use branded HTML templates from `legalos_common/email/`.
