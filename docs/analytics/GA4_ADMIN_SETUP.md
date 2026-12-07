# GA4 Admin Setup — BoloVakil

## 1. Create property

1. Go to [Google Analytics](https://analytics.google.com/) → Admin.
2. Create account **BoloVakil** (if needed).
3. Create GA4 property for **bolovakil.com**.
4. Copy Measurement ID (`G-XXXXXXXXXX`).

## 2. Environment variables

In production `.env` (repo root, used by Docker Compose):

```bash
NEXT_PUBLIC_SITE_URL=https://bolovakil.com
NEXT_PUBLIC_GA_MEASUREMENT_ID=G-XXXXXXXXXX
NEXT_PUBLIC_GA_ENABLED=true
```

Keep `NEXT_PUBLIC_GA_ENABLED=false` in local dev unless testing analytics.

**Important:** Next.js bakes `NEXT_PUBLIC_*` at **frontend build time**. After changing these vars you must **rebuild** the frontend image:

```bash
docker compose -f infrastructure/docker-compose.prod.yml build frontend --no-cache
docker compose -f infrastructure/docker-compose.prod.yml up -d frontend
```

## 3. Local development

### Native frontend (`make dev-frontend`)

Set in repo root `.env` (already loaded by Next.js dev server):

```bash
NEXT_PUBLIC_GA_MEASUREMENT_ID=G-XXXXXXXXXX
NEXT_PUBLIC_GA_ENABLED=true
```

Restart `npm run dev` after changing env vars.

### Docker local stack

```bash
make up          # starts postgres, auth, frontend, etc.
make migrate     # applies Alembic migrations (includes user_consents table)
make seed        # optional: seed roles + admin user
```

Ensure `.env` has GA vars before `make up` so the frontend image builds with analytics enabled.

## 4. Database migrations

Consent audit trail requires migration `0014_user_consents`:

```bash
make migrate
# or manually:
docker compose -f infrastructure/docker-compose.yml exec auth alembic upgrade head
```

## 5. How consent + tag loading works

- **gtag.js loads** when `NEXT_PUBLIC_GA_ENABLED=true` (Google can detect the tag).
- **Consent Mode v2** defaults to `granted` (opt-out, as the Privacy Policy states under the DPDP Act).
  Choosing **Necessary only** sets analytics and ad storage to `denied`.
- **Custom events** stop once a visitor declines (`track()` checks `legalos.consent`).
- Do **not** paste the manual GTM snippet into `layout.tsx` — it bypasses consent.

## 6. Property settings (BoloVakil, property 567842631)

Owned by **admin@bolovakil.com**. Applied through the Analytics Admin API (see `ga_setup.py`
in the migration notes) and checkable in Admin:

| Setting | Value |
|---------|-------|
| Property name / time zone / currency | BoloVakil · Asia/Kolkata · INR |
| Web stream | "BoloVakil web", `https://bolovakil.com` |
| Data retention | 14 months, reset on new activity |
| Enhanced measurement | Scrolls, outbound clicks, video, file downloads **on**; **Site search off**, **page changes based on browser history off** (the app sends its own page views and never sends search terms), form interactions off |
| Google signals | On — the site enables signals for Google Ads remarketing |
| Key events | `signup_completed`, `appointment_booked`, `question_submitted`, `listing_published` |

## 7. Custom definitions

Registered parameters appear in reports **from the day they are registered** (no backfill).

**Event-scoped dimensions (45 of 50):** `entry_point`, `is_guest`, `practice_area`, `best_location`,
`location_match`, `booking_source`, `booking_status`, `appointment_mode`, `booking_step`,
`price_bucket`, `response_status`, `error_code`, `error_type`, `latency_bucket`, `ttft_bucket`,
`has_citations`, `has_attachment`, `message_count_bucket`, `session_type`, `interaction_type`,
`length_bucket`, `example_topic`, `lang`, `source`, `reason`, `limit_type`, `trigger`, `page_type`,
`cta_location`, `cta_type`, `destination`, `feature_name`, `account_type`, `signup_method`,
`method`, `document_feature`, `file_type_category`, `processing_status`, `result_count_bucket`,
`filter_type`, `filter_applied`, `profile_type`, `setup_step`, `prompt_kind`, `consultation_mode`.

**User-scoped dimension:** `user_type`.

**Event-scoped metrics:** `position`, `chats_used`, `voice_seconds_used`, `fields_changed_count`.

Not registered (still sent, available in DebugView/BigQuery): `consultation_type`, `payment_type`,
`room_duration_bucket`, `ended_by`, `file_size_bucket`, `profile_strength`, `voice_supported`,
`duration_bucket`, `completion_status`, `consultation_action`, `sort_type`.

## 8. UTM conventions

```
?utm_source=twitter&utm_medium=social&utm_campaign=open_beta
?utm_source=linkedin&utm_medium=social&utm_campaign=advocate_outreach
```

## 9. DebugView verification

1. Deploy with GA env vars set and rebuild frontend.
2. Open site in incognito → click **Accept all**.
3. Add `?ga_debug=1` to the URL once (e.g. `https://bolovakil.com/?ga_debug=1`) — events then
   carry `debug_mode` and appear in DebugView; `?ga_debug=0` turns it off.
4. DevTools → Network → filter `collect` → confirm requests carry `tid=G-…` (the BoloVakil ID).
5. GA4 → Admin → **DebugView** — walk signup → Saarthi → marketplace booking funnel.

Google's "Test your website" in Tag Manager may still show "not detected" if the crawler does not accept cookies; **DebugView** is the reliable check.

## 10. Legal checklist

- [x] Privacy Policy mentions GA4 (`frontend/src/content/legal/privacy.md`)
- [x] Cookie banner + Cookie settings link
- [x] FAQ updated for analytics opt-in
- [x] Consent version `2` in `frontend/src/lib/consent.ts`
