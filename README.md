# Sunshine Security School

Live online Florida Class D security officer course platform (Class DS school, Class DI instructors).

## Run locally
1. `npm install`
2. `npx convex dev` (backend; keep running)
3. `npm run dev` (frontend at http://localhost:3000)

## Checks
- `npm test` runs the unit and Convex function tests
- `npm run typecheck`
- `npm run lint`

## Deploying schema changes
After pushing a deployment that adds thread counters (Plan 1), run once per deployment:
`npx convex run migrations:backfillThreadCounters`
(Dev was backfilled on 2026-11-28.)

Plan 2A role migration (production only, before deploying Plan 2A's final schema): deploy commit 50ca565, run `npx convex run migrations:memberRoleToStudent`, then deploy the current code. (Dev was migrated on 2026-11-28.)

## Docs
- Design spec: `docs/superpowers/specs/2026-11-28-sunshine-security-school-design.md`
- Plans: `docs/superpowers/plans/`

## Enrollment from the marketing website

Set these in Convex (`npx convex env set NAME value`):
- `SITE_URL`: this app's URL (for example `https://app.sunshinesecurityschool.com`)
- `ENROLLMENT_WEBHOOK_SECRET`: a long random string (at least 32 characters) shared with the marketing site
- `RESEND_API_KEY` and `EMAIL_FROM` (for example `Sunshine Security School <enroll@yourdomain.com>`), with the domain verified in Resend

**List open classes:** `GET https://<deployment>.convex.site/public/cohorts`
→ `[{ id, name, startDate, endDate, seatsLeft, timezone }]` (times are epoch ms; CORS open)

**Report a paid enrollment:** `POST https://<deployment>.convex.site/webhooks/enrollment`
- Headers:
  - `X-Sunshine-Timestamp: <unix seconds>`
  - `X-Sunshine-Signature: hex(HMAC-SHA256(ENROLLMENT_WEBHOOK_SECRET, "<timestamp>.<raw body>"))`
- Body: `{ "orderId": "...", "cohortId": "<id from /public/cohorts>", "email": "...", "name": "...", "phone": "..." }`
- Responses:
  - `200 { status: "created" | "duplicate", inviteId }`
  - `400` invalid body
  - `401` bad or stale signature (more than 5 minutes)
  - `404` unknown class
  - `409` class full
  - `422` other rule
  - `503` not configured
- Retrying the same `orderId` is safe.

Node.js example (marketing site):
```js
import crypto from "node:crypto";
const body = JSON.stringify({ orderId, cohortId, email, name, phone });
const ts = Math.floor(Date.now() / 1000).toString();
const sig = crypto.createHmac("sha256", process.env.ENROLLMENT_WEBHOOK_SECRET).update(`${ts}.${body}`).digest("hex");
await fetch(`${CONVEX_SITE_URL}/webhooks/enrollment`, {
  method: "POST",
  headers: { "Content-Type": "application/json", "X-Sunshine-Timestamp": ts, "X-Sunshine-Signature": sig },
  body,
});
```
