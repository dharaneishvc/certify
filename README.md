# Certify

Issue, hold and verify digital certificates. Any organisation (company, college or department, club, training provider, non-profit, event) can issue. People keep every certificate they get, from anyone, in one place. Anyone can check one by its ID or QR code. Each certificate is signed with the organisation's Ed25519 key, so a changed one shows as not valid.

Design: [docs/HLD.md](docs/HLD.md) · [docs/LLD.md](docs/LLD.md) · [docs/PLAN.md](docs/PLAN.md) (including what it improves over Credora).

Stack: Next.js 16 (pages and backend in one app), PostgreSQL 15+, plain SQL with `pg`. No other services are needed.

## Install and run locally

Install Node.js 22.18 or newer (includes npm). Clone the repository and enter its folder:

```powershell
git clone https://github.com/dharaneishvc/certify.git
cd certify
npm ci
npm run dev
```

Open <http://localhost:3002>. The first run:

- creates `.env.local` with an `AUTH_SECRET` and the public sample `MASTER_KEY`;
- starts a built-in PostgreSQL in `.data/pg` (port 54331), so nothing else needs installing;
- creates the tables and loads the sample data from [db/sample.sql](db/sample.sql).

Press `Ctrl+C` to stop the app and its database. If Windows PowerShell blocks `npm.ps1`, type `npm.cmd` in place of `npm`. CourseMap (3000) and ScholarFolio (3001) can run at the same time. To try the production build locally: `npm run build`, then `npm run start:local`.

`.data` is your local database. Deleting it is safe: the next `npm run dev` makes a fresh one with the sample.

### Try the sample

Open **Sign in**. Under **Sample site: view as**, pick a person (no password), or type any sample email and use the code shown on screen.

| Email | Try |
| --- | --- |
| `admin@certify.example` | Platform admin: **/admin**, suspend or restore organisations |
| `meera.iyer@northwind.example` | Admin of Northwind Analytics: templates, members, keys, domain, sub-organisations |
| `rahul.verma@northwind.example` | Issuer: make a template and see its preview, issue one, issue from CSV and undo the file, correct, revoke, export |
| `divya.nair@sampleuni.example` | Issuer in a department under a university |
| `priya.sharma@mail.example` | Holder with certificates from 5 organisations, sent to 2 emails; public profile `/u/priya-sharma` |
| `john.mathew@mail.example` | Holder with a corrected certificate; viewer at Northwind |
| `sundar.rajan@mail.example` | Holder with a Tamil name, to see non-Latin printing |

Certificates to open from the home page's verify box:

| ID | Shows |
| --- | --- |
| `3r52-s26s-5jpg` | Valid, signed with an older (retired) key |
| `cccb-kfkj-8jy7` | Expired |
| `p24k-exsc-hdt8` | Revoked, with a reason |
| `g7d4-gvv3-tp8f` | Revoked and replaced by a corrected copy |
| `9f65-vs5c-nh24` | Not valid: its organisation revoked the key that signed it |
| `3dss-rt0p-k710` | Private: outsiders see the status only |
| `y63k-gvnv-r96s` | From a suspended organisation |

To reset the sample, stop the app and run `npm run db -- seed` (it **empties every table** first), or delete `.data`.

## Use your own PostgreSQL

No code changes are needed.

1. **Create an empty database** on PostgreSQL 15 or newer, with its own login, for example:

   ```sql
   CREATE USER certify WITH PASSWORD 'choose-a-strong-password';
   CREATE DATABASE certify OWNER certify;
   ```

2. **Set the connection and secrets** in `.env.local` (copy [.env.example](.env.example); every setting is explained there). On a host, set them as environment variables instead. Never commit `.env.local`.

   ```dotenv
   DATABASE_URL=postgres://certify:URL-ENCODED-PASSWORD@db.example.com:5432/certify?sslmode=require
   AUTH_SECRET=      # node -e "console.log(crypto.randomBytes(32).toString('base64url'))"
   MASTER_KEY=       # node -e "console.log(crypto.randomBytes(32).toString('base64'))"
   APP_URL=https://certs.example.com
   ```

   The database password lives only in `DATABASE_URL`. **Back up `MASTER_KEY`** somewhere safe and separate from the database: it encrypts every organisation's signing key. Without it no organisation can issue again (certificates already issued still verify).

3. **Create the tables first.** This runs the files in [db/migrations](db/migrations) in order, starting with [001_schema.sql](db/migrations/001_schema.sql), and records them in `schema_migrations`, so later runs only apply new files:

   ```powershell
   npm run db -- migrate
   ```

   (Do not paste the files into `psql` or pgAdmin: `migrate` would not know they ran, and would fail trying again.)

4. **Either load the sample, for a test database:**

   ```powershell
   npm run db -- seed
   # or: psql "$env:DATABASE_URL" -f db/sample.sql
   ```

   The sample's keys are encrypted with the public sample `MASTER_KEY`, so set `MASTER_KEY=c2FtcGxlLW9ubHktbm90LWEtc2VjcmV0LWtleS0wMDE=` on a test database. `db/sample.sql` empties every table before loading.

   **Or go live, for a real site:** in [site/site.json](site/site.json) set `"sample": false` (and your name, contact email, logo, colour and time zone). This turns off "view as", never shows codes on screen, refuses `seed`, and refuses the sample `MASTER_KEY`. Set up email (step 5), then make yourself platform admin (add `off` at the end to take it back):

   ```powershell
   npm run db -- admin you@example.com
   ```

5. **Email** (sign-in codes, certificates, invitations): set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` and `MAIL_FROM`. Without SMTP, emails are printed in the server log. Failed emails are tried again for about 4 hours; after fixing the settings, press **Try the failed emails again** on the Platform page.

6. **Optional staff SSO** (Google Workspace, Microsoft Entra, Okta, any OpenID Connect provider): set `SSO_ISSUER`, `SSO_CLIENT_ID` and `SSO_CLIENT_SECRET`, and register `<APP_URL>/auth/callback` as the redirect URL. Email codes keep working for everyone.

7. **Run it:**

   ```powershell
   npm run dev                          # development, against DATABASE_URL
   npm run build; npm start -- -p 3002  # production; on a host that sets PORT, just npm start
   ```

   If a setting is missing or wrong, the server stops at once and says which. Serve production over HTTPS. Behind a proxy (nginx, Render, Fly, Railway…), set `TRUST_PROXY=1` so rate limits see the real visitor's address; `2` with Cloudflare in front of that.

**Upgrades:** back up the database, pull the new version, `npm ci`, `npm run db -- migrate`, `npm run build`, restart. With `npm run dev`, the migration runs by itself.

**Changing MASTER_KEY:** put the current key in `MASTER_KEY_OLD`, a new one in `MASTER_KEY`, run `npm run db -- rekey`, then remove `MASTER_KEY_OLD`.

**Check a downloaded certificate file offline:** `npm run verify-file -- path\to\certificate.json`. It prints the key that signed the file: compare it with **Signing keys** on the organisation's page.

## Hosting

GitHub can hold the code but cannot run it (GitHub Pages serves only static files). Host the app on a platform that keeps a Node.js server running, such as Render, Railway, Fly.io or a VPS (not serverless: it retries emails and re-checks domains in the background), and the database on any managed PostgreSQL (Neon, Supabase, Render, Railway, or the same VPS). Several have free tiers with limits; check them before relying on one. Set the environment variables from step 2 on the host, run `npm run db -- migrate` once (as a release or start command), then `npm run build` and `npm start`.

### Free demo: Render + Neon

1. **Database:** sign up at [neon.tech](https://neon.tech), create a project, open **Connect** and copy the connection string.
2. **Create the tables and sample data** from this folder on your computer:

   ```powershell
   npm ci
   $env:DATABASE_URL = "postgresql://...?sslmode=require"
   npm run db -- migrate
   npm run db -- seed            # sample data; skip on a real site
   Remove-Item Env:DATABASE_URL
   ```

3. **App:** on [render.com](https://render.com) choose **New → Web Service**, connect this GitHub repo, and set **Build command** `npm ci && npm run build`, **Start command** `npm start`, instance type **Free**. Add these environment variables:

   | Name | Value |
   | --- | --- |
   | `DATABASE_URL` | the Neon string |
   | `AUTH_SECRET` | 32+ random characters (command in step 2 above) |
   | `MASTER_KEY` | the sample key from step 4 above (demo only; use your own for real) |
   | `APP_URL` | `https://<service>.onrender.com` |
   | `TRUST_PROXY` | `1` |
   | `NODE_VERSION` | `24` |

   Every push to `main` redeploys.

Limits: Render's free service sleeps after 15 minutes without visits, so the next visit takes about a minute, and background email retries only run while it is awake. Neon's free database also sleeps when idle. Without SMTP, the sample site shows sign-in codes on screen.

The developer's name and profile links are in `developer` in [src/server/site.ts](src/server/site.ts), used by the footer and Help, separate from site branding.

## Checks

```powershell
npm run check       # typecheck, lint, unit and database tests (own throwaway PostgreSQL)
npm run test:e2e    # builds, then browser tests on port 3102 at desktop, tablet and phone sizes
```

Before the first browser test run: `npx playwright install chromium`. After changing the schema or the document format, run `npm run sample:make` to rebuild `db/sample.sql` (the output is the same every time, so the IDs above stay valid).

## Moving to GitHub

Publish this folder as its own repository. Keep `package-lock.json`, `.env.example`, `db/`, `site/` and `docs/`. The `.gitignore` already leaves out `node_modules`, `.next`, `.data`, `.env.local` and test output; they are made again by `npm ci` and `npm run dev`.
