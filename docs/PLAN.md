# Certify: plan and status

## Done

- Schema, services, pages and the sample data described in [HLD.md](HLD.md) and [LLD.md](LLD.md).
- Installable app (manifest, icons, service worker with an offline page); certificate pages print to one A4 landscape page from the browser.
- Tests: unit (crypto, ID, CSV, rules, settings), database (every service against a throwaway PostgreSQL with the sample), email (against a small SMTP server), scripts (rekey, admin, verify-file), and browser tests at desktop, tablet and phone sizes.

## What it fixes compared with Credora (the old app this replaces)

| Credora | Certify |
| --- | --- |
| No `.env.example` / `.gitignore` committed; quick start fails | Both included; `npm run dev` creates secrets and a local database |
| Passwords with no reset, no account deletion | No passwords: email codes, optional SSO; delete account; manage emails and sessions |
| 7-day JWT; sign-out only deletes the cookie | Sessions in the database; sign out and "sign out other devices" end them at once |
| Rate limits in memory, keyed on spoofable `X-Forwarded-For` | Limits in PostgreSQL, shared by servers; proxy header used only as far as `TRUST_PROXY` says |
| Server PDF with standard fonts: non-Latin names become `?` | Browser print: Tamil, Hindi and any script print correctly |
| Signatories printed without consent | A member opts in and sets their own title |
| Templates cannot be edited | Edit with preview and conflict check; copy; archive; delete if unused; old certificates unchanged |
| List capped at 100, no search or export | Search, filters, paging, CSV export (formula-safe) |
| Revoke not atomic; no correction flow | Atomic revoke, also for a whole CSV file; correct = revoke + reissue in one transaction, linked |
| Email hash `sha256(email:id)` can be brute-forced | Random salt per certificate + rate-limited "was it sent to this email?" |
| Domain never re-checked | Looked up again every week; the mark goes when the record does |
| Recipients not emailed | Emailed on issue, resend (3/day), revoke and correction (optional) |
| No MASTER_KEY rotation | `npm run db -- rekey`; per-org key rotation and revocation |
| Smoke script only | Unit, database, email, script and browser tests |
| 6 high `npm audit` advisories | 0 |

## Possible next steps

- Open Badges 3.0 / W3C Verifiable Credentials export.
- Optional approval step before issuing.
- Server-side PDF (would need bundled fonts for every script).
- Per-organisation custom certificate layouts.
- Moving an existing organisation under another one (needs both sides to agree).
- Hosted demo with a nightly reset.
