# Entraiot — One App · Four Businesses

**EntraIoT Solutions Private Limited**

| Role | Name |
|---|---|
| Founder & Director (sole Founder, Founder's Corner) | Salvin Jones |
| CEO & MD (CEO in Entraiot and Entrabuild) | Shalini L |
| Deep ASI Developer | Balamurugan |

One codebase gives you all three of these:

- **Web dashboard**: open it in any browser.
- **Android app**: the same screens packaged for the Play Store.
- **Backend API**: the server. Every permission is checked here, never in the phone.

| Domain | What it is | Status |
|---|---|---|
| ENTRAIOT | IT & IoT company: people, attendance, tasks, projects, daily reports, leave, holidays, announcements, documents, analytics | Built |
| ENTRABUILD | Software studio: clients, projects, estimates, contracts, team, timesheets, daily updates, assets, procurement, vendors, specs, issues, billing, reports | Built |
| ENTRAFOOD | Food & beverage | Locked. Activation switch is ready |
| ENTRACORE | Manufacturing | Locked. Activation switch is ready |
| FOUNDER'S CORNER | Global command center, Founder only, needs MFA | Built |

## Run it on your laptop (needs Node.js 22 or newer, nothing else)

```bash
npm run demo          # creates a demo database with sample people and data
npm run start:demo    # open http://localhost:8080
npm test              # runs the 36 security + business tests
```

The demo has only the three-person company team. Every login uses the password `Entraiot2026demo`.

| Demo login | Person | Role |
|---|---|---|
| `salvin@entraiot.test` | Salvin Jones | Founder. Also needs a 6-digit code: run the `node scripts/totp.js <KEY>` command that `npm run demo` prints |
| `shalini@entraiot.test` | Shalini L | CEO in Entraiot and Entrabuild |
| `balamurugan@entraiot.test` | Balamurugan | Employee in Entraiot, Developer in Entrabuild (Deep ASI Developer) |

The automated tests create temporary test-only accounts for every role, such as HR, Manager and Intern. That is how they prove each role is blocked. Those test accounts never appear in the app.

## Development hosting (free): Render server + Vercel screens

The free Render tier has no permanent disk. Work data resets when the server sleeps (after about 15 minutes idle) or redeploys. Accounts come back automatically from the settings below. Before real use, move to permanent storage.

```bash
# On your laptop, in this folder: make your authenticator key and add it to Google Authenticator ("Enter a setup key")
npm run secret

# Render → New → Blueprint → pick the repo → fill these when asked:
FOUNDER_EMAIL=salvin@entraiot.com
FOUNDER_PASSWORD=<your password, 10+ characters with letters and numbers>
FOUNDER_TOTP_SECRET=<the key from npm run secret>
BOOTSTRAP_TEAM=Shalini L|<shalini email>|entraiot:ceo,entrabuild:ceo;Balamurugan|<bala email>|entraiot:employee,entrabuild:developer
TEAM_PASSWORD=<first-login password for Shalini and Balamurugan>

# In the repo, edit web/config.js (use the URL Render shows), then git push. Vercel redeploys by itself:
window.ENTRAIOT_API = 'https://entraiot.onrender.com';
```

## Build the Android app (on your Dell laptop with Android Studio installed)

```bash
npm run android:init                      # one time: installs Capacitor and creates mobile/android
API_URL=https://app.entraiot.com npm run android   # copies the web app in and opens Android Studio
# Android Studio → Build → Generate Signed App Bundle → .aab for the Play Store
```

## Folders

```
server/    backend: auth, permissions, modules, Founder's Corner, jobs, email
web/       the web dashboard (the same files go into the Android app)
mobile/    Android packaging (Capacitor)
scripts/   founder setup, demo data, backups
tests/     security + business tests
docs/      architecture, operations, Play Store checklist, build reports
```

Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/OPERATIONS.md](docs/OPERATIONS.md), [docs/PLAY_STORE.md](docs/PLAY_STORE.md) and [docs/BUILD_REPORT-001.md](docs/BUILD_REPORT-001.md).
