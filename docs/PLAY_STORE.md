# Google Play release checklist

Check current requirements in the Play Console before each release. These rules change, and nothing here claims approval.

| Item | Status |
|---|---|
| Application ID | `com.entraiot.app` (in `mobile/capacitor.config.json`) |
| App name and icon | Entraiot. The icon is generated from your logo (`web/assets/icon-512.png`) |
| Target API level | Set in Android Studio to the level Play requires at upload time. Capacitor 7 defaults to a current level |
| Android App Bundle (.aab) | Android Studio → Build → Generate Signed App Bundle |
| Signing key | Create it in Android Studio and enrol in Play App Signing. **Never commit the .jks file** (it is in .gitignore) |
| Permissions | Internet only. No location, camera or contacts |
| Privacy policy | Needed: publish it at entraiot.com/privacy. Mention the data the app collects (name, email, attendance times, work reports, uploaded files), why, how long it is kept, and how to request deletion. Have a lawyer review it against India's DPDP Act |
| Data safety form | Personal info (name, email), app activity (work records). Encrypted in transit: yes. Deletion on request: yes, via the Founder or HR |
| Account deletion | Users request it through Profile → Help & support. The Founder deactivates the account, and records needed for legal or audit reasons are kept. You must also publish a web page that explains how to request deletion |
| Reviewer access | Create a demo reviewer account as an Employee in Entraiot and give the login in Play Console → App access. Never share the Founder account |
| Content rating | Business / productivity questionnaire |
| Store listing | Short description: "Entraiot — work, people and projects in one place." Use real screenshots from the app |
| Testing | Internal testing track first, then closed testing with staff, then production |
