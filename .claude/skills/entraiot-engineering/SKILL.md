---
name: entraiot-engineering
description: Engineering rules for the Entraiot multi-domain app (Entraiot, Entrabuild, EntraFood, EntraCore, Founder's Corner). Read before changing server/, web/, mobile/ or tests/.
---

# Entraiot engineering skill

People: Salvin Jones is the sole Founder & Director. Shalini L is CEO & MD, with the CEO role in Entraiot and Entrabuild. Balamurugan is the only other team member: Employee in Entraiot and Developer in Entrabuild. Include Salvin and Shalini in docs, sign-offs and reports. Never add other real people to seeds or docs; tests use synthetic accounts in `tests/fixture-seed.js`.

## Architecture in one breath
Zero-dependency Node 22 (`node:http`, `node:sqlite`, `node:crypto`). One web SPA (`web/`) serves the dashboard and is wrapped by Capacitor (`mobile/`) for Android. All authorization is server-side.

## Golden rules
1. **Never trust the client.** Every handler gets permission from `server/perms.js` (`requireDomain`, `level`, `canSee`, `canEdit`, `canApprove`, `requireFounder`).
2. **Founder isolation.**
   - `users.is_founder` sits behind a unique partial index.
   - No API sets it.
   - Founder endpoints call `requireFounder` first and return 404 to everyone else.
   - Critical Founder actions use `{ stepup: true }`.
   - Never add Founder items to domain navigation.
3. **Domain isolation.** A membership is per domain. Inactive domains throw `domain_inactive`. Entrabuild shared rows are filtered by `eb_project_members` unless the role has `allProjects`.
4. **Nothing is hard-deleted.** Archive instead (`archived = 1`). `audit_logs` is append-only, enforced by triggers.
5. **Audit** every state change and every denial with `audit(ctx, action, {...})`.
6. **Business numbers are computed on the server**: estimate amounts, leave days, attendance minutes. Never trust client values.
7. **Emails go through `mailer.queue`** with a stable `dedupe_key`. Show "accepted" only when the provider returns an id.
8. **Jobs must be idempotent.** Claim the `job_runs` unique row first.
9. **Don't fake features.** Unbuilt things are labelled "not configured" or "not yet activated".

## Adding a module (about 15 lines)
1. Add the definition to `ENTRAIOT_MODULES` / `ENTRABUILD_MODULES` in `server/modules.js`: fields, `kind` (personal / shared / catalog), and `approval` / `draftable` / `files` where needed.
2. Add the key to the domain's `ORDER` and give **every** role a level in its `levels` string. The builder throws if a level is missing.
3. Add it to `nav`. Put business rules in `beforeSave` / `onApprove` in `server/records.js`.
4. Add a test in `tests/` covering both an allowed and a denied case.
5. Run `npm test`, then update this skill and the BUILD_REPORT.

## UI conventions (`web/`)
- **Build DOM only through `h()`.** Never use `innerHTML` with data. Icons are trusted constants only.
- **CSP is strict**: `script-src 'self'`. No inline handlers and no `javascript:` URLs.
- **Colours come only from the logo:** navy `#2a4258` and copper `#d9825f`.
- **Light and dark themes** are set by `data-theme` on `<html>`. `web/theme.js` applies the saved choice before the page paints, and `setTheme()` in `app.js` switches it.
- **Never hard-code a colour in a rule.** Use the theme tokens (`--surface`, `--text`, `--line`, `--hover`, `--btn-bg` …) defined in both theme blocks at the top of `styles.css`.
- **Domain accents (`--accent`):** Entraiot steel navy `#5f8ab4`, Entrabuild copper `#d9825f`, EntraFood sand `#c9a27a`, EntraCore slate `#7d93aa`. Founder uses `--gold`, which is a copper tint.
- **Mobile layout below 900px:** bottom navigation shows up to 4 primary items plus More, and tables turn into cards (`table.t.cards` with `data-l`).

## Testing and build procedure
```bash
npm test                 # must be 36+/36+ green before any release
npm run demo && npm run start:demo   # manual check on http://localhost:8080
```
Check a UI change with Playwright screenshots at 1366px and 390px, and look for console errors.

## Security checklist before release
- [ ] `npm test` is green
- [ ] No secrets in `web/` or the repo (`.env`, `*.jks` are git-ignored)
- [ ] New endpoints call a perms guard first
- [ ] New sensitive fields are marked `sensitive: true`
- [ ] Backup taken (`npm run backup`)

## Known limitations
See `docs/ARCHITECTURE.md` → "Known limitations" and the latest `docs/BUILD_REPORT-*.md`.
