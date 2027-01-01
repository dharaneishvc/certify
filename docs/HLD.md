# Certify: high-level design

Certify lets any organisation issue digitally signed certificates, lets people keep every certificate they get in one place, and lets anyone check that a certificate is real. Organisations can be companies, colleges and their departments, clubs, training providers, non-profits, government bodies or one-off events.

## Who uses it

- **Visitor**: checks a certificate by ID, link or QR code, without an account.
- **Holder**: signs in with an email code, keeps every certificate sent to their emails, and chooses who sees each one.
- **Viewer**: a member who can see the organisation's certificates and members.
- **Issuer**: also makes templates and issues, corrects and revokes certificates.
- **Admin**: also manages members, details, domain, keys, sub-organisations, the log, and closing the organisation.
- **Platform admin**: runs the site; can suspend an organisation (it cannot issue or send emails, but can still revoke, and its certificates still verify) and retry failed emails.

Who can do what exactly: the [permissions table in the LLD](LLD.md#permissions), for developers. Users read the **Help** page (`/help`).

## Architecture

```mermaid
flowchart LR
  B[Browser / installed app] -->|HTML, server actions| N[Next.js app<br/>pages + server code]
  V[Other sites] -->|GET /api/verify/id| N
  N -->|SQL via pg| P[(PostgreSQL)]
  N -->|codes at once, the rest from a queue| M[SMTP server]
  N -->|optional| O[OIDC provider<br/>Google, Microsoft, Okta]
  N -->|DNS TXT| D[DNS]
```

- **One Next.js app** holds the pages and the backend (server components, server actions and a few route handlers). There is no separate API server.
- **PostgreSQL** is the only store: data, sessions, rate limits and the email outbox. Several app servers can share it.
- **No file storage**: logos are small data URLs in the database; certificates are printed to PDF by the browser.
- **Background work** runs inside the app server ([src/server/start.ts](../src/server/start.ts)): failed emails are retried every minute; every hour old sessions, codes, rate-limit rows and sent emails are deleted, and domains not checked for a week are looked up again. It needs a server that keeps running, so not a serverless host.
- **Settings are checked at start**: with a missing or wrong one the server stops and says which.
- In development, `npm run dev` starts a built-in PostgreSQL in `.data/pg` and loads the sample.

## How a certificate is trusted

1. Each organisation has an Ed25519 key pair. The private key is encrypted with the server's `MASTER_KEY` (AES-256-GCM) before it is stored.
2. Issuing builds a JSON document (ID, issuer, key number, title, text, colour, fields, signatories, recipient name, a salted hash of the email, dates), turns it into canonical JSON and signs it.
3. The document and the signature are stored. Editing a template never changes certificates already issued.
4. Every view re-checks the signature. A row changed in the database, or a certificate signed with a revoked (leaked) key, shows **not valid**.
5. The downloaded `.json` file contains the document, signature and public key, so it can be checked offline (`npm run verify-file`). Each organisation's public keys are on its page, to compare with the one in the file.

Email addresses are never shown publicly: the document holds `sha256(salt:email)` with a random salt per certificate, so the hash cannot be matched against email lists.

## Main flows

- **Sign in**: email, then a 6-digit code (sent at once and stored only as an HMAC; 10 minutes, 5 tries). Staff can use SSO if configured; only an email the provider vouches for counts. Sessions are database rows, so signing out ends them at once.
- **Issue one**: pick a template, fill name, email and fields, then **Sign and issue**. The certificate page opens. The recipient is emailed a link.
- **Issue from CSV**: download the column header, fill it, **Check** (nothing saved, errors shown per line), then **Sign and issue**. A file with any error issues nothing. People who already have the same valid certificate are skipped unless **Issue again** is ticked. A wrong file can be revoked as a whole.
- **Correct**: revoke with a reason and issue a fixed copy in one transaction. The old page links to the new one.
- **Revoke**: a reason is required and shown to everyone. Optionally email the holder (not while the organisation is suspended).
- **Verify**: `/c/<id>` (page), `/c/<id>/json` (signed file), `/c/<id>/qr` (SVG), `/api/verify/<id>` (JSON, CORS open).
- **Domain proof**: add a TXT record `_certify.<domain>`; certificates then show "✓ domain". It is looked up again every week, and the mark goes when the record does. If DNS does not answer, nothing changes.

## Privacy

| Visibility | Who sees the details |
| --- | --- |
| `profile` | Everyone, and listed on the holder's public profile |
| `link` (default) | Anyone with the link |
| `private` | Holder and the organisation's members. Others see the status only |

Signatories are printed only if that member has turned on "my name may be printed" and set a title. Nobody can do this for someone else.

## Security summary

- Server-side checks on every action (role, organisation status, ownership). Layouts are not trusted.
- Rate limits are stored in the database and shared by all servers: codes per email and per network, email checks, invitations, new organisations, DNS checks, resends, and a daily issuing cap.
- The visitor's address is read from `X-Forwarded-For` only when `TRUST_PROXY` says how many proxies to trust.
- Audit log of every change by staff and platform admins.
- Sample mode ("view as", codes on screen) works only with the public sample `MASTER_KEY` and without SSO, so a real site cannot show it by mistake; with `"sample": false` that key is refused.
- Logo uploads are checked by magic bytes and served with `nosniff` and a locked-down CSP.

## Not included (on purpose)

Approval workflows before issuing, paid plans, PDF generation on the server, Open Badges export, and a hosted demo. See [PLAN.md](PLAN.md).
