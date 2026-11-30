# BUILD REPORT 001 — Foundation, Founder's Corner, Entraiot, Entrabuild

| | |
|---|---|
| Build | 0.1.0 (BUILD-001) |
| Date | 30 Nov 2026 |
| Prepared for | Salvin Jones (Founder & Director), Shalini L (CEO & MD) |
| Result | Server starts. **36 / 36 automated tests pass.** The web UI was checked in a real browser at desktop and phone sizes with no console errors. **An Android .aab has not been built yet**: this needs Android Studio on your laptop (see the README) |

## Decisions taken from the Founder's answers

- **Entrabuild is an IT/software studio**, not construction. The 16-tab structure was kept and mapped to software delivery: Clients, Projects, Estimates, Contracts & SOWs, Team Allocation, Timesheets, Daily Updates, Assets & Licences, Procurement, Vendors, Specs & Designs, Issues & QA, Billing, Reports, Settings, plus People.
- **Shalini L is CEO** in Entraiot and Entrabuild. Salvin Jones is the sole Founder.
- **The company team in the app is three people only:** Salvin Jones, Shalini L and Balamurugan (Employee in Entraiot, Developer in Entrabuild). Other roles exist in the permission system but have no people in them. The tests use synthetic test-only accounts.
- **EntraFood (food) and EntraCore (manufacturing) are locked shells.** They can't be activated until modules exist.
- **Fresh start, built for compactness.** One web codebase serves the dashboard and the Android app, and the server is zero-dependency Node.js.
- **The stack changed from the earlier Kotlin + Supabase plan.** The Founder asked for a compact web dashboard and app built now, from one codebase. This workspace can't install packages or reach Supabase to test against. Moving to PostgreSQL/Supabase is planned for Milestone 3.

## What was completed

| Area | Delivered |
|---|---|
| Auth | Invitation-only sign-up, password policy, lockout, IP rate limit, sessions (revocable, expiring), password reset, TOTP MFA (required for the Founder, optional for others), step-up re-authentication |
| Founder's Corner | Overview, People & Roles (set and remove roles in any domain, suspend, sign-out), invitations, domain activation and feature flags, audit trail with filters, email routing and delivery history, run-closing-now, system health, global settings |
| Domain isolation | Per-domain membership and role, project-scoped Entrabuild, inactive domains blocked server-side |
| Entraiot | Home (role dashboards), People (directory, org chart, invite, edit, offboard), Attendance (server time, late/early flags), Corrections (approval applies to attendance), Tasks, Projects, Daily Reports (draft → submitted → approved/returned), Leave (working days, holidays, balances, overlap, approval deducts), Holidays, Announcements (read tracking), Documents (visibility, acknowledgement, files), Analytics, Profile & security, Help & support |
| Entrabuild | All modules above, with server-calculated estimates, revision-safe specs, procurement flow (requisition → approve → PO → received), 16-hour daily timesheet cap, sensitive fields (rates, contract values) hidden below admin level, receivables on dashboards, project reports |
| Automation | Daily closing per domain (idempotent), missing-report alerts to managers or project managers, summaries by routing rule, email outbox with retry and dedupe |
| Platform | Append-only audit (DB triggers), CSV export (audited, formula-injection safe), file uploads (type and magic-byte checks, 5 MB), notifications, security headers and CSP, CORS allow-list, PWA shell, Capacitor Android wrapper, Dockerfile, render.yaml, backup script with integrity check |

## Update 0.1.2: brand colours and themes

- **The whole UI now uses only the logo's navy and copper.** Primary buttons are copper. Active tabs and avatars are navy.
- **Light and dark themes:** switch with the sun/moon button in the top bar, on the sign-in page, or under Profile → Appearance. The choice is saved per device. Without a saved choice, the app follows the phone's or computer's setting.

## Update 0.1.3: free development hosting

- **Screens on Vercel (entraiot-app.vercel.app), server on Render's free tier.**
- **New `server/bootstrap.js`:** on every start with an empty database, it recreates the Founder (with a fixed authenticator key) and the team (Shalini L, Balamurugan) from Render settings.
- **Known limits of the free tier:** work data resets when the server sleeps or redeploys. The first visit after a sleep takes about 50 seconds. The 7 PM closing only runs if the server is awake.

## Tests (`npm test`)

**38 passed, 0 failed.**

Every one of the 17 security items in Part 17 is covered:

1–5. Employee, CEO, HR, Manager and Intern are blocked from the Founder flag and all Founder APIs.
6. Direct API calls to Founder endpoints are audited and change nothing.
7–8. Cross-domain access is rejected both ways.
9. Deactivated accounts lose access.
10. Revoked and expired sessions lose access.
11. People can't escalate their own role.
12. The Founder is protected and a second Founder is impossible.
13. Private projects and specs are hidden from non-members.
14. Financial and asset records are protected.
15. File downloads are authorised through the parent record.
16. The audit log is append-only.
17. Re-running the closing job doesn't create duplicates.

The tests also cover MFA, step-up, lockout, security headers and 13 business workflows.

## Known issues and technical debt (not hidden)

1. **Push notifications (Firebase) are not built.** In-app notifications and email are in place.
2. **Offline drafts and sync conflict detection are not built.** Only the app shell works offline.
3. **Passkeys and device biometric unlock are not built.**
4. **Email needs a Resend account.** Until then, messages are stored as "not configured" and are never shown as sent.
5. **The Android .aab is not built or signed yet.** It must be built on a machine with Android Studio.
6. **No production deployment has been made.**
7. **Legal documents (privacy policy, terms, DPDP review) are still to do.** They need a lawyer.
8. **The database is SQLite.** Moving to PostgreSQL is planned before multi-server scale.

## Next milestones

- **M2:** Firebase push, offline drafts, deploy to app.entraiot.com, internal Play testing track.
- **M3:** PostgreSQL/Supabase adapter, passkeys, approval-engine configuration screen, PDF exports.
- **M4:** EntraFood and EntraCore requirements and modules.

## Sign-off

| Role | Name | Signature / date |
|---|---|---|
| Founder & Director | Salvin Jones | |
| CEO & MD | Shalini L | |
| Deep ASI Developer | Balamurugan | |
