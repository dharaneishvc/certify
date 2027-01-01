import type { Metadata } from "next";
import { ActionButton, ActionForm, Submit } from "@/components/form";
import { certificates, Crumbs, fmtTime, Title } from "@/components/ui";
import { emails, me, sessions } from "@/server/holder";
import { currentTokenHash, requireUser } from "@/server/session";
import { site } from "@/server/site";
import { deleteAccountAction, otherSessionsAction, primaryEmailAction, profileAction, removeEmailAction } from "../../actions";
import { AddEmail } from "./add-email";

export const metadata: Metadata = { title: "Profile and emails" };

export default async function SettingsPage() {
  const user = await requireUser("/me/settings");
  const [person, mails, devices, current] = await Promise.all([me(user.id), emails(user.id), sessions(user.id), currentTokenHash()]);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Crumbs items={[{ href: "/me", label: "My certificates" }, { label: "Profile and emails" }]} />
      <Title>Profile and emails</Title>

      <section className="card">
        <h2 className="mb-3 font-semibold">Profile</h2>
        <ActionForm action={profileAction} className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1"><span className="label">Name</span><input name="name" className="input" defaultValue={person.name} required maxLength={120} /></label>
          <label className="space-y-1">
            <span className="label">Profile address</span>
            <span className="flex items-center gap-1"><span className="text-muted">/u/</span><input name="handle" className="input" defaultValue={person.handle ?? ""} maxLength={40} minLength={3} pattern="[a-z0-9]+(-[a-z0-9]+)*" title="3 to 40 small letters or digits; single dashes between them" /></span>
          </label>
          <label className="space-y-1 sm:col-span-2"><span className="label">Headline</span><input name="headline" className="input" defaultValue={person.headline ?? ""} maxLength={160} placeholder="Data analyst, Chennai" /></label>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" name="profile_public" defaultChecked={person.profile_public} /> Public profile: shows the certificates you set to “On my profile”
          </label>
          <div className="sm:col-span-2"><Submit>Save</Submit></div>
        </ActionForm>
      </section>

      <section className="card space-y-3">
        <h2 className="font-semibold">Emails</h2>
        <p className="text-sm text-muted">Certificates sent to any of these show on your page. You sign in with any of them.</p>
        <ul className="divide-y divide-line">
          {mails.map((e) => (
            <li key={e.email} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="min-w-0 break-all">{e.email} {e.is_primary && <span className="badge">Main</span>} <span className="text-sm text-muted">{certificates(e.certificates)}</span></span>
              {!e.is_primary && (
                <span className="flex gap-2">
                  <ActionButton action={primaryEmailAction} values={{ email: e.email }} className="btn btn-sm">Make main</ActionButton>
                  <ActionButton action={removeEmailAction} values={{ email: e.email }} className="btn btn-sm" confirm={`Remove ${e.email}? Its certificates stop showing here.`}>Remove</ActionButton>
                </span>
              )}
            </li>
          ))}
        </ul>
        <AddEmail />
      </section>

      <section className="card space-y-2">
        <h2 className="font-semibold">Signed in on</h2>
        <ul className="text-sm">
          {devices.map((s) => (
            <li key={s.token_hash} className="py-1">
              {fmtTime(s.created_at)} · {s.via} · <span className="text-muted">{(s.user_agent ?? "Unknown device").slice(0, 80)}</span>
              {s.token_hash === current && <b> (this device)</b>}
            </li>
          ))}
        </ul>
        {devices.length > 1 && <ActionButton action={otherSessionsAction} className="btn btn-sm">Sign out everywhere else</ActionButton>}
      </section>

      <section className="card space-y-2 border-bad">
        <h2 className="font-semibold text-bad">Delete account</h2>
        <p className="text-sm text-muted">
          Deletes your profile, emails and memberships. Certificates stay with the organisations that issued them and still verify;
          they come back if you sign in to {site.shortName} again with the same email.
        </p>
        <ActionForm action={deleteAccountAction} confirm="Delete your account?" className="flex flex-wrap items-end gap-2">
          <label className="space-y-1"><span className="label">Type {user.email} to confirm</span><input name="confirm" className="input" autoComplete="off" required /></label>
          <Submit className="btn btn-danger">Delete my account</Submit>
        </ActionForm>
      </section>
    </div>
  );
}
