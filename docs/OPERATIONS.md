# Operations runbook

Owners: Salvin Jones (Founder & Director) · Shalini L (CEO & MD)

## First-time setup (production)

```bash
npm run setup
```

This creates the **only** Founder account. It prints an authenticator key. Add the key to Google Authenticator, and keep a printed copy in a safe place, because it is your recovery path. After this step, use Founder's Corner → People & Roles → Invite person to invite the team:

- **Shalini L:** invite her as CEO in Entraiot, then use **Set role** to make her CEO in Entrabuild too.
- **Balamurugan:** invite him as Employee in Entraiot, then use **Set role** to make him Developer in Entrabuild.

Nobody else is added until you decide.

## Daily backup

```bash
npm run backup
```

Run it daily, for example as a Render Cron Job at 01:30 IST with the same disk. The script keeps the newest 14 backups in `/var/data/backups`, checks each backup's integrity, and shows the date of the last success in Founder's Corner → System Health. Copy the backups off the server every week (Google Drive or S3).

## Restore (test this once a month)

```bash
# stop the service, then:
cp /var/data/backups/entraiot-<STAMP>.db /var/data/entraiot.db
rm -f /var/data/entraiot.db-wal /var/data/entraiot.db-shm
# start the service; sign in; open Founder's Corner → System Health
```

## Database changes (migrations and rollback)

- `server/db.js` only ever **adds** tables and columns (`CREATE ... IF NOT EXISTS`). Never rename or drop a column in place.
- To change a column: add a new one, copy the data, switch the code to it, and drop the old one in a later release.
- **Rollback** = deploy the previous release and restore the backup taken just before the deploy. Take one with `npm run backup` before every release.

## Founder ownership transfer (documented procedure, not in the app)

Ownership can't be moved through any screen or API, by design. If it ever must change:

1. Get a written board resolution signed by the Founder and the CEO & MD.
2. Take a backup.
3. On the server shell, with both people present:

```bash
node -e "const D=require('./server/db');const db=D.open();db.exec('BEGIN');D.run(db,'UPDATE users SET is_founder=0,mfa_enabled=0,mfa_secret=NULL WHERE is_founder=1');D.run(db,\"UPDATE users SET is_founder=1 WHERE email=?\",process.argv[1]);db.exec('COMMIT')" new.founder@entraiot.com
```

4. Have the new Founder re-run MFA enrolment with a fresh key, using a one-off script based on `scripts/setup-founder.js`.
5. Record what happened in the audit log manually with `INSERT INTO audit_logs (action, detail) ...`.

## Lost Founder authenticator

Use the printed key from setup. If the key is also lost, someone with server shell access sets a new `mfa_secret` for the Founder row using the same two-person procedure as above.

## Turning on email

1. Create an account at resend.com and verify the domain entraiot.com. Resend shows the DNS records; add them in GoDaddy.
2. Set `RESEND_API_KEY` and `EMAIL_FROM` in Render.

Emails queued as "not configured" are sent automatically after that.

## Health checks

`GET /api/health` is public and returns `{ok:true}`. Founder's Corner → System Health shows:

- the database status
- storage use
- background jobs
- the email queue
- the last backup
- server errors from the last 24 hours
