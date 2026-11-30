# Entraiot architecture

## The big picture

```
 Phone (Android app) ─┐
                      ├──►  app.entraiot.com  ──►  Node.js server  ──►  SQLite database + uploaded files
 Browser (web)  ──────┘         (HTTPS)            (all permission checks)        (persistent disk)
```

- **One identity per person.** Each person has **separate membership and role in each domain**. A valid login does not open every domain.
- **The server decides everything.** The app only hides buttons that the server would refuse anyway.
- **The Founder is a flag on one account**, enforced by a unique database index so a second Founder is impossible. No API can create, change or transfer the Founder. Founder's Corner APIs answer `404` to everyone else, and every attempt is audited.

## Decisions

| # | Decision | Why |
|---|---|---|
| 1 | Zero-dependency Node.js 22 server (`node:http`, `node:sqlite`, `node:crypto`) | Nothing to install, nothing to patch, tiny attack surface, runs on any host |
| 2 | One web codebase for the dashboard and the Android app (Capacitor wrapper) | One set of screens to maintain. The result is "compact for both app and web app" |
| 3 | SQLite (WAL mode) on a persistent disk | Simple and fast for one company. The schema is plain SQL, so moving to PostgreSQL/Supabase later is a driver swap (see the roadmap) |
| 4 | Schema-driven modules (`server/modules.js`) | One definition creates the table, validation, permissions and the screen, so adding a module is about 15 lines |
| 5 | Permission levels per role per module: `n / r / w / t / a` | Readable matrix. No role checks scattered through the code |
| 6 | Bearer tokens, stored only as SHA-256 hashes | A stolen database copy can't be used to log in |
| 7 | scrypt passwords, TOTP MFA, step-up for critical Founder actions | Industry-standard and dependency-free |
| 8 | Emails go into an outbox table and a worker delivers them | Retries, no duplicates (`dedupe_key`), and "delivered" is shown only when the provider returns an id |
| 9 | Append-only audit table (database triggers block UPDATE/DELETE) | Nobody, including a buggy code path, can rewrite history |

## Permission levels

| Level | Meaning |
|---|---|
| `n` | No access (and the module is hidden) |
| `r` | Read. Personal modules show only your own rows; shared modules show everything in scope |
| `w` | Read, plus create and edit your own rows |
| `t` | Team: your rows plus everyone who reports to you (any depth). Can approve their rows |
| `a` | All rows in scope. Can create, edit and approve (never your own record) |

Entrabuild adds **project scope**. Unless a role has `allProjects` (CEO, Delivery Head, Business Development, Accounts), people only see projects they belong to. Adding someone in Team Allocation makes them a member.

## Roles

**Entraiot:** CEO, HR, Manager, Employee, Intern.

**Entrabuild:** CEO, Delivery Head, Project Manager, Tech Lead, Developer, UI/UX Designer, QA Engineer, Business Development, Accounts, Intern. Client and Freelancer are reserved and disabled.

**EntraFood / EntraCore:** a reserved admin role, disabled until those domains are designed.

The exact matrices are in `server/modules.js`.

## Entity relationship (core)

```mermaid
erDiagram
  users ||--o{ domain_memberships : "has role in"
  domains ||--o{ domain_memberships : contains
  users ||--o{ sessions : "signs in with"
  users ||--o{ invitations : sends
  users ||--o{ audit_logs : "acts in"
  users ||--o{ notifications : receives
  domain_memberships }o--o| users : "reports to (manager_id)"
  email_rules ||--o{ email_outbox : routes
  ei_projects ||--o{ ei_tasks : has
  users ||--o{ ei_tasks : "assigned (owner_id)"
  users ||--o{ ei_daily_reports : submits
  users ||--o{ ei_leave : applies
  users ||--o{ ei_attendance : "checks in"
  eb_clients ||--o{ eb_projects : commissions
  eb_projects ||--o{ eb_project_members : "visible to"
  eb_projects ||--o{ eb_team : allocates
  eb_projects ||--o{ eb_timesheets : "time logged"
  eb_projects ||--o{ eb_daily_updates : reports
  eb_projects ||--o{ eb_estimates : estimates
  eb_projects ||--o{ eb_contracts : contracts
  eb_projects ||--o{ eb_specs : "versioned docs"
  eb_projects ||--o{ eb_issues : tracks
  eb_projects ||--o{ eb_billing : bills
  eb_projects ||--o{ eb_procurement : buys
  eb_vendors ||--o{ eb_procurement : supplies
  files }o--|| eb_specs : "attached to (any module)"
  approval_records }o--|| ei_leave : "history (any module)"
```

Every module table also has `status`, `created_by`, `created_at`, `updated_at` and `archived`. Nothing is hard-deleted; archiving keeps history.

## API

All endpoints are JSON and need `Authorization: Bearer <token>`. The exceptions are login, reset, invite and health.

| Method | Path | Who |
|---|---|---|
| POST | `/api/auth/login` · `/mfa` · `/stepup` · `/logout` · `/reset-request` · `/reset` · `/accept` | anyone / signed-in |
| GET | `/api/auth/invite/:token` | anyone with the link |
| GET | `/api/me` · `/api/me/sessions` · `/api/notifications` · `/api/support` | signed-in |
| POST | `/api/me/password` · `/api/me/mfa/setup` · `/api/me/mfa/enable` · `/api/support` · `/api/notifications/read` | signed-in |
| GET | `/api/domains` | signed-in (`founder_corner: true` only for the verified Founder) |
| GET | `/api/d/:domain/meta` · `/dashboard` · `/people` · `/analytics` · `/settings` | domain member |
| PATCH / POST | `/api/d/:domain/people/:uid` · `/api/d/:domain/people/invite` | HR / CEO / Founder |
| GET / POST | `/api/d/:domain/m/:module` (list with `q`, `status`, filters, `limit`, `offset`) / create | by level |
| GET / PATCH / DELETE | `/api/d/:domain/m/:module/:id` (DELETE archives) | by level |
| POST | `/api/d/:domain/m/:module/:id/actions/:action`: submit, approve, reject, return, cancel, order, receive, acknowledge | by level and status |
| POST | `/api/d/entraiot/m/attendance/actions/checkin`, `checkout` | members (server time) |
| POST | `/api/d/:domain/m/:module/:id/files` (base64, at most 5 MB, type checked by magic bytes) | editors / approvers |
| GET | `/api/files/:id` (authorised through the parent record) · `/api/d/:domain/m/:module/export.csv` | readers |
| ALL | `/api/founder/*`: overview, health, users, invite, invitations, memberships, users/:id/status, revoke-sessions, domains, flags, audit, email, email-rules, settings, jobs/closing | **Founder only** (MFA; step-up for critical actions) |

Errors look like `{ "error": { "code": "...", "message": "..." } }`. Every response carries an `X-Correlation-Id`.

## Daily closing (backend scheduler, runs every minute)

At each domain's closing time (default 19:00 IST for Entraiot and 20:00 IST for Entrabuild), the server does this:

1. **Claims the job.** It writes `job_runs(daily_closing, domain, date)`. The row is unique, so a second run does nothing.
2. **Finds who should have reported.** In Entraiot that is everyone expected, minus people on approved leave and minus holidays. In Entrabuild it is every active project.
3. **Notifies the right person about missing reports.** That is each person's manager in Entraiot and the project manager in Entrabuild. It also queues emails according to the routing rules.
4. **Sends the summary.** The summary goes to the roles in the `daily_summary` rule, plus the Founder if that is switched on.

The email worker delivers through Resend when `RESEND_API_KEY` is set. It retries with backoff up to 5 times.

## Known limitations (honest list)

- **Push notifications (Firebase) are not wired yet.** In-app notifications and email work. Push is the next milestone.
- **Offline mode caches only the app shell.** Offline drafts with conflict detection are planned. Today the app shows a clear "Cannot reach the server" message.
- **Optional passkeys and in-app biometric unlock are not built yet.** MFA (TOTP) is in place.
- **The database is SQLite.** That is fine for hundreds of users. Moving to PostgreSQL/Supabase is planned for when you need several servers.
- **GPS/geofencing is deliberately off.** No location is collected.
