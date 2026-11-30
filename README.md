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
