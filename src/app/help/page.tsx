import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { StateBadge, Title } from "@/components/ui";
import { developer, page, site } from "@/server/site";

export const metadata: Metadata = page("Help", `How ${site.shortName} works: verifying, accounts, roles and how to issue certificates.`);

const SECTIONS = [
  { id: "what", label: `What ${site.shortName} is` },
  { id: "verify", label: "Verifying a certificate" },
  { id: "accounts", label: "Accounts and privacy" },
  { id: "roles", label: "Roles and permissions" },
  { id: "how-to", label: "How to" },
  { id: "faq", label: "FAQ and tips" },
  { id: "feedback", label: "Feedback and bug reports" },
];

// Who can do what: viewer, issuer, admin, platform admin. The checks themselves are in src/server (requireRole, requirePlatform).
const ROLES: [string, ...boolean[]][] = [
  ["See the organisation’s certificates (search, export CSV, private ones too)", true, true, true, false],
  ["See the members list", true, true, true, false],
  ["Agree to sign (put your own name on certificates)", true, true, true, false],
  ["Leave the organisation", true, true, true, false],
  ["Templates: add, edit, copy, archive, restore, delete unused", false, true, true, false],
  ["Issue one, or many from a CSV file", false, true, true, false],
  ["Email again, correct (replace), revoke one or a whole file", false, true, true, false],
  ["Invite and remove members, change roles", false, false, true, false],
  ["Edit details and logo, verify the domain", false, false, true, false],
  ["Add sub-organisations", false, false, true, false],
  ["Signing keys: make a new one, revoke one", false, false, true, false],
  ["Read the log (audit log)", false, false, true, false],
  ["Close, reopen or delete the organisation", false, false, true, false],
  ["Suspend or restore any organisation, retry failed emails", false, false, false, true],
];

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="card scroll-mt-40 space-y-3">
      <h2 id={`${id}-h`} className="text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Sub({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <h3 className="font-semibold">{title}</h3>
      {children}
    </div>
  );
}

export default function HelpPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Title sub="Short answers for first-time users.">Help</Title>

      <nav aria-label="On this page" className="card">
        <h2 className="mb-2 font-semibold">On this page</h2>
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          {SECTIONS.map((s) => <li key={s.id}><a href={`#${s.id}`}>{s.label}</a></li>)}
        </ol>
      </nav>

      <Section id="what" title={`What ${site.shortName} is`}>
        <p>
          {site.shortName} lets any organisation (company, college, department, club, training provider, event…) issue digital certificates.
          People keep every certificate they get, from anyone, in one place. Anyone can check a certificate is real, without an account.
        </p>
      </Section>

      <Section id="verify" title="Verifying a certificate">
        <Sub title="Three ways to check">
          <ul className="list-disc space-y-1 pl-5">
            <li><b>By ID:</b> type the 12-character ID printed on the certificate (like <code>abcd-efgh-jkmn</code>) on <Link href="/verify">Verify</Link> or the home page. Case and dashes do not matter; a full link works too.</li>
            <li><b>By link:</b> open the certificate’s link, <code>/c/&lt;id&gt;</code>.</li>
            <li><b>By QR code:</b> scan the code printed on the certificate. It opens the same page.</li>
          </ul>
          <p className="text-sm text-muted">On that page you can also ask “Was it sent to this email?”. It only answers yes or no; the email is never shown.</p>
        </Sub>
        <Sub title="What the status means">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt><StateBadge state="valid" /></dt><dd>Issued by the organisation shown, and not changed since.</dd>
            <dt><StateBadge state="expired" /></dt><dd>It was real, but its “valid until” date has passed.</dd>
            <dt><StateBadge state="revoked" /></dt><dd>The issuer withdrew it. The date and reason are shown. If it was corrected, the page links to the new certificate.</dd>
            <dt><StateBadge state="invalid" /></dt><dd>It was changed after it was issued, or the issuer revoked the key that signed it (for example, because it leaked).</dd>
          </dl>
          <p className="text-sm text-muted">If an organisation is closed or suspended, what it issued still verifies. If it is suspended, the certificate page shows a note; if it is closed, only its organisation page says so.</p>
        </Sub>
        <Sub title="Why it cannot be faked">
          <p>
            When a certificate is issued, the organisation <b>signs</b> it with its own secret key. The signature is checked every time the page opens.
            Change even one letter and the signature no longer matches, so the page says <b>Not valid</b>.
            A “✓ domain” mark means the organisation proved it owns that web domain.
          </p>
          <p className="text-sm text-muted">The downloaded signed file can be checked without this site: compare its key with the <b>Signing keys</b> on the organisation’s public page.</p>
        </Sub>
        <Sub title="Public profiles">
          <p>A person can have a public profile at <code>/u/&lt;name&gt;</code>. It lists only the certificates they chose to show (“On my profile”), and only valid or expired ones.</p>
        </Sub>
      </Section>

      <Section id="accounts" title="Accounts and privacy">
        <Sub title="Signing in">
          <ul className="list-disc space-y-1 pl-5">
            <li><b>Email code:</b> type your email on <Link href="/login">Sign in</Link>, then the 6-digit code emailed to you. It works for 10 minutes, and only the latest code works. No password.</li>
            <li><b>Work account (SSO):</b> if this site set it up, <b>Sign in with your work account</b> shows on the sign-in page.</li>
            <li><b>Sample site:</b> on a demo site, <b>View as</b> lets you try any sample person without a code.</li>
          </ul>
          <p className="text-sm text-muted">Your first sign-in makes your account. Certificates already sent to that email show at once.</p>
        </Sub>
        <Sub title="More than one email">
          <p>In <b>Profile and emails</b>, add another email and type the code sent to it. Certificates sent to any of your emails show in one list, and you can sign in with any of them. You choose which one is the main email.</p>
        </Sub>
        <Sub title="Your profile">
          <p>Your profile is private until you pick a profile address and tick <b>Public profile</b>. You can add a headline, like “Data analyst, Chennai”.</p>
        </Sub>
        <Sub title="Who can see each certificate">
          <p>Only the person it was issued to chooses, on <Link href="/me">My certificates</Link> or on the certificate’s page:</p>
          <ul className="list-disc space-y-1 pl-5">
            <li><b>On my profile:</b> anyone, and it is listed on your public profile.</li>
            <li><b>Anyone with the link</b> (the default): anyone who has the link or ID.</li>
            <li><b>Only me:</b> others see only whether it is valid. Members of the organisation that issued it still see it.</li>
          </ul>
        </Sub>
      </Section>

      <Section id="roles" title="Roles and permissions">
        <p>
          Each member of an organisation has one role: <b>viewer</b>, <b>issuer</b> or <b>admin</b>. Each role can do everything the one before it can.
          A role also gives its powers in every sub-organisation below. Signing and leaving apply only where you are a direct member.
        </p>
        <div className="table-wrap">
          <table className="table">
            <caption className="sr-only">Roles and permissions</caption>
            <thead>
              <tr><th>Action</th><th className="text-center">Viewer</th><th className="text-center">Issuer</th><th className="text-center">Admin</th><th className="text-center">Platform admin</th></tr>
            </thead>
            <tbody>
              {ROLES.map(([action, ...who]) => (
                <tr key={action}>
                  <td>{action}</td>
                  {who.map((yes, n) => <td key={n} className={`text-center ${yes ? "text-ok" : "text-muted"}`}>{yes ? "✓" : <><span aria-hidden>–</span><span className="sr-only">No</span></>}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li><b>Start an organisation:</b> anyone signed in. You become its admin.</li>
          <li><b>Signatories</b> are members whose name may be printed on certificates. Only the member can turn this on, with a title like “Director”. Issuers then pick up to 3 per template. Turning it off takes the name off every template; certificates already issued keep it.</li>
          <li><b>Platform admin</b> runs the whole site. It does not give any role inside an organisation.</li>
          <li>A top-level organisation always keeps at least one admin. A sub-organisation is managed by the admins above it.</li>
        </ul>
      </Section>

      <Section id="how-to" title="How to">
        <Sub title="Create an organisation">
          <p>Sign in, open <Link href="/orgs/new">Start an organisation</Link>, give its name and kind, and press <b>Create</b>. Admins can add a department under it from <b>Settings → Sub-organisations</b>.</p>
        </Sub>
        <Sub title="Verify your domain">
          <p>Admins: <b>Settings → Prove your domain</b>. Save the domain, add the TXT record shown at your DNS provider, then press <b>Check now</b>. Keep the record: it is checked again every week.</p>
        </Sub>
        <Sub title="Invite people">
          <p>Admins: <b>Members → Invite</b>. Type their email and pick a role. They sign in with that email and press <b>Join</b> on My certificates.</p>
        </Sub>
        <Sub title="Make a template">
          <p>
            Issuers: <b>Templates</b>, then add one. Give the printed title and the text; use <code>{"{{name}}"}</code> and your extra fields (up to 10), like <code>{"{{Course}}"}</code>.
            Optionally pick a colour, how many months it is valid, and signatories. Save to see a preview.
            Editing a template changes only certificates issued after the edit. A used template cannot be deleted: <b>Archive</b> it instead.
          </p>
        </Sub>
        <Sub title="Issue certificates">
          <ul className="list-disc space-y-1 pl-5">
            <li><b>One person:</b> <b>Issue → One person</b>, fill in the form, press <b>Sign and issue</b>.</li>
            <li><b>Many:</b> <b>Issue → Many, from a CSV file</b>. Download the empty file, fill it in (up to 500 lines), press <b>Check</b>, then <b>Sign and issue</b>. If any line has an error, nothing is issued.</li>
          </ul>
          <p className="text-sm text-muted">Leave the email box ticked to send each person their link.</p>
        </Sub>
        <Sub title="Revoke or replace">
          <p>
            Issuers: open the certificate’s page. <b>Correct a mistake</b> issues a fixed copy and revokes the old one, which then links to the new one.
            <b> Revoke</b> withdraws it; the reason is shown to everyone. Neither can be undone. Issued a wrong file? Open <b>See them, or undo</b> and use <b>Revoke everything from it</b>.
          </p>
        </Sub>
        <Sub title="Share or download your certificate">
          <p>
            Open it from <Link href="/me">My certificates</Link> or the emailed link. Use <b>Print or save as PDF</b>, <b>Download signed file</b>, <b>QR code</b>, or copy the link.
            For a valid one, <b>Add to LinkedIn</b> fills in LinkedIn’s form for you.
          </p>
        </Sub>
      </Section>

      <Section id="faq" title="FAQ and tips">
        <dl className="space-y-3">
          <div><dt className="font-semibold">A certificate is missing from my list.</dt><dd>It was probably sent to another email. Add that email in Profile and emails.</dd></div>
          <div><dt className="font-semibold">My name is spelled wrong.</dt><dd>A signed certificate cannot be edited. Ask the issuer to correct it: you get a new one with a new ID, and the old page points to it.</dd></div>
          <div><dt className="font-semibold">The code did not arrive.</dt><dd>Check your spam folder, then ask for a new code. Only the latest code works.</dd></div>
          <div><dt className="font-semibold">Does renaming the organisation or editing a template change old certificates?</dt><dd>No. Each certificate keeps exactly what was signed.</dd></div>
          <div><dt className="font-semibold">Should we make a new signing key?</dt><dd>Now and then is fine: old certificates still verify. Revoke a key only if it may have leaked, because everything it signed becomes not valid.</dd></div>
          <div><dt className="font-semibold">“Already has this certificate”?</dt><dd>The same valid certificate is not issued twice to one person. Tick “Issue again” if you really mean it.</dd></div>
          <div><dt className="font-semibold">What if I delete my account?</dt><dd>Your certificates still verify, and they come back if you sign in again with the same email.</dd></div>
        </dl>
      </Section>

      <Section id="feedback" title="Feedback and bug reports">
        <p>
          <b>Questions about content, access or your account</b> (a wrong certificate or profile, or needing a higher role): contact your site admin at <a href={`mailto:${site.contact}`}>{site.contact}</a>.
          For an organisation’s certificates or roles, its members can see who its admins are on the <b>Members</b> tab.
        </p>
        <p>
          <b>Bugs in the app or new feature ideas:</b> contact the developer, {developer.name}:{" "}
          <a href={developer.linkedIn} target="_blank" rel="noopener noreferrer">LinkedIn</a> ·{" "}
          <a href={developer.gitHub} target="_blank" rel="noopener noreferrer">GitHub</a>
        </p>
        <Sub title="What to put in a bug report">
          <ul className="list-disc space-y-1 pl-5">
            <li>The page link</li>
            <li>What you did</li>
            <li>What you expected</li>
            <li>What happened</li>
            <li>A screenshot, if possible</li>
          </ul>
        </Sub>
      </Section>
    </div>
  );
}
