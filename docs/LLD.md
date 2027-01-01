# Certify: low-level design

## Code layout

```
db/migrations/001_schema.sql   all tables (run by `npm run db -- migrate`)
db/migrations/002_…            only for databases made with the first version; does nothing on a new one
db/migrations/003_…            adds organisation.status_before
db/sample.sql                  sample data (made by `npm run sample:make`, deterministic)
db/tools.ts, db/sample.ts      migrate, local PostgreSQL, load the sample
scripts/                       dev (start everything), db (migrate|seed|admin|rekey), make-sample, verify-file
site/site.json, site/logo.svg  name, colours, time zone, "sample" switch
src/lib/                       pure code, no database: crypto, rules (validation), issue (CSV), doc (signed document), types
src/server/                    database services; every function checks the caller's rights itself
src/instrumentation.ts         runs src/server/start.ts when the server starts: checks settings, starts email retries and hourly upkeep
src/app/                       pages, server actions, route handlers
src/components/                Certificate, forms (ActionForm, Submit, ActionButton), small UI parts
tests/unit, tests/db, tests/e2e
```

## Data model

```mermaid
erDiagram
  person ||--o{ person_email : has
  person ||--o{ session : has
  person ||--o{ membership : has
  organisation ||--o{ membership : has
  organisation ||--o{ organisation : parent_of
  organisation ||--o{ invite : has
  organisation ||--o{ org_key : has
  organisation ||--o{ template : has
  template ||--o{ template_signatory : has
  membership ||--o{ template_signatory : signs
  organisation ||--o{ credential : issues
  org_key ||--o{ credential : signs
  template |o--o{ credential : from
  credential |o--o| credential : replaced_by
  organisation ||--o{ audit_log : has
```

| Table | Purpose and key rules |
| --- | --- |
| `person` | Name, optional `handle` (`a-z0-9` and single dashes, 3–40) for `/u/<handle>`, `profile_public`, `platform_admin`. |
| `person_email` | Lower-case emails, globally unique; exactly one `is_primary` per person. A person holds every certificate sent to any of their emails. |
| `login_code` | HMAC of a 6-digit code, 10-minute expiry, 5 tries. Only the latest code per email works. `person_id` is set when adding an email to an account. |
| `session` | SHA-256 of a random cookie token, 14 days. Deleting the row signs out. |
| `rate_event` | One row per attempt, keyed (`code:<email>`, `email-check:<id>`, …). Deleted after 2 days. |
| `organisation` | `slug`, `kind` (fixed list), optional `parent_id`, website (https only), logo (data URL ≤ ~290 KB), `domain` + TXT token + verified/checked times, `status` active/closed/suspended, `status_before` (active or closed while suspended, so restoring puts it back). |
| `membership` | Role: the `member_role` enum, in rising order viewer, issuer, admin. `can_sign` + `sign_title` set only by the member. |
| `invite` | Pending invitation by email. Accepting creates the membership. |
| `org_key` | Ed25519 public key, encrypted private key, `master_fp` (which MASTER_KEY), status active/retired/revoked. One active key per org (partial unique index). |
| `template` | Title and body with `{{placeholders}}`, up to 10 `fields`, accent colour, optional `validity_months`, archived flag, `version` for edit conflicts. |
| `template_signatory` | Up to 3 signing members in order. FK to `membership`, so removing the member removes the signature line. |
| `credential` | 12-character Crockford base32 `id`, recipient name and email, `email_salt`, signed `payload`, `signature`, `expires_on`, `batch_id`, `visibility`, revoke fields, `replaced_by`. |
| `email_outbox` | Emails saved in the same transaction as the change and sent after the response. 8 tries over about 4 hours (`try_after`). Sign-in codes never go here. Deleted 30 days after sending. |
| `audit_log` | Actor, org, action, entity, before/after JSON. Names the person or template too, as they may be gone when it is read. |

## Certificate ID and document

- ID: 60 random bits as 12 characters from `0-9a-z` without `i l o u`. Shown as `abcd-efgh-jkmn`. Input accepts any case, dashes, full links, and `i/l → 1`, `o → 0`.
- Document (signed, canonical JSON with sorted keys):
  `{ v, id, key, issuer {id, name, within, domain}, title, body, accent, fields [{label, value}], signatories [{name, title}], recipient {name, emailHash}, issuedOn, expiresOn }`
- `{{name}}`, `{{issued on}}`, `{{expires on}}` and the template's fields by name (any language, case or spacing) are filled in before signing, so the signed text is exactly what is printed.

## Status rules (`check()` in `src/server/credentials.ts`)

In this order:
1. ID, key number, recipient email or signature do not match → **not valid** ("changed after it was issued").
2. Signing key revoked → **not valid** (with the key's reason).
3. `revoked_at` set → **revoked**.
4. `expiresOn` before today (site time zone) → **expired**.
5. Otherwise **valid**.

Lists and the CSV export use the same order in SQL (`STATE` in the same file), without the signature. A test compares the two on every sample certificate.

## Permissions

| Action | Needs |
| --- | --- |
| View certificate details | holder, any member of the org (or a parent), or visibility ≠ private |
| Change visibility | holder only |
| Issue, correct | issuer+, and the organisation and everything above it active |
| Resend | issuer+, not suspended |
| Revoke one or a whole file; templates | issuer+ (a suspended org can revoke, but no email is sent) |
| Invite | admin, not suspended |
| Members, details, logo, domain, keys, sub-orgs, log, close | admin |
| Start a separate organisation | anyone signed in who does not run a suspended one |
| Delete org | admin, and it has no certificates and no sub-orgs |
| Leave / be removed / demoted | a top-level org always keeps at least one admin; a sub-org is managed by the admins above it |
| Suspend org, admin page | platform admin |

`chain()` reads the organisation and everything above it with the person's role at each level; the highest counts. Every page under `/manage/<slug>` calls `manage(slug, minRole)`; every service function calls `requireRole()` again.

## Pages and routes

| Path | What |
| --- | --- |
| `/` | Verify box and intro |
| `/verify?id=` | Normalises the ID and opens the certificate, or explains the error |
| `/help` | Static help for first-time users: verifying, accounts, roles table, how-tos, FAQ, feedback. Linked from the header and footer |
| `/c/<id>` | Certificate, status banner, save/share, holder visibility, staff box (resend, correct, revoke) |
| `/c/<id>/json`, `/c/<id>/qr` | Signed file (403 if private), QR SVG |
| `/api/verify/<id>` | `{ id, state, why, … }`, document unless private, CORS `*` |
| `/u/<handle>` | Public profile: certificates with visibility `profile` |
| `/o/<slug>`, `/o/<slug>/logo` | Public organisation page with its public keys, logo |
| `/login`, `/auth/sso`, `/auth/callback` | Email code; OIDC (PKCE + state) |
| `/me`, `/me/settings` | My certificates, invitations, organisations; profile, emails, sessions, delete account |
| `/orgs/new` | Start an organisation (optionally under a parent you admin) |
| `/manage/<slug>` | List with search, template and status filters, paging, CSV export. `?batch=` shows one file, with **Revoke everything from it** |
| `/manage/<slug>/issue` | One person, or many from CSV |
| `/manage/<slug>/templates[/<id>]` | Template list, editor with preview, copy (`/new?from=<id>`), archive, delete |
| `/manage/<slug>/members`, `/settings`, `/log` | Members and invites, org settings, audit log |
| `/admin` | Platform stats, organisations, suspend/restore, retry failed emails |

## Bulk CSV (`src/lib/issue.ts`)

- Columns: `name,email,<fields>,issued_on,expires_on`. Header names are matched loosely (case, spaces, dashes). Commas, semicolons or tabs.
- Checks per line: required values, valid email, dates as `YYYY-MM-DD` and not in the future, expiry after issue, duplicate lines in the file. Up to 500 lines; the browser rejects files over 2 MB and reads Excel's Windows-1252 files.
- Refused because they would sign a wrong value: a quote that is not closed (it would swallow the next lines), more values than columns (an unquoted comma), a value in a column with no name (it would be dropped), and names that Excel turned into `????`.
- Spreadsheet-formula prefixes (`= + - @`) are neutralised in exports.
- Commit runs in one transaction with one insert: all lines are issued or none.

## Concurrency and limits

- Issuing locks the template's row, so two clicks or two tabs do not issue the same certificate twice.
- Template edits send `version`; a stale form is refused ("changed by someone else").
- Revoke locks the certificate's row, so two clicks revoke once.
- Emails are claimed for 10 minutes with `for update skip locked` before sending, so two servers never send the same one and a crash loses none.
- Issuing cap: 5,000 certificates per org per day. Other limits: codes 5/hour per email, 30/hour per address, and 1,000/hour for all emails the site has never seen; email checks 10/hour per certificate; resend 3/day; invites 100/day; new orgs 5/day per person; DNS checks 20/hour.

## Keys

- `npm run db -- rekey`: with `MASTER_KEY_OLD` set to the previous key and `MASTER_KEY` to the new one, re-encrypts every private key.
- **Make a new key** (rotate): the old key becomes `retired`; its certificates still verify.
- **Revoke** a key: everything it signed becomes not valid. Use only if it leaked.
