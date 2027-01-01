import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton, ActionForm, Submit } from "@/components/form";
import { Empty, fmtDate, StateBadge, Title } from "@/components/ui";
import { ROLE_LABEL, VISIBILITY_LABEL, type Visibility } from "@/lib/types";
import { me, myCredentials } from "@/server/holder";
import { myInvites, myOrgs } from "@/server/orgs";
import { requireUser } from "@/server/session";
import { inviteAnswerAction, visibilityAction } from "../actions";

export const metadata: Metadata = { title: "My certificates" };

export default async function MePage({ searchParams }: PageProps<"/me">) {
  const user = await requireUser("/me");
  const sp = await searchParams;
  const [held, invites, orgs, person] = await Promise.all([myCredentials(user.id), myInvites(user.id), myOrgs(user.id), me(user.id)]);

  return (
    <div className="space-y-6">
      <Title
        sub={person.handle && person.profile_public ? <>Your public profile: <Link href={`/u/${person.handle}`}>/u/{person.handle}</Link></> : "Every certificate sent to your emails, from any organisation."}
        actions={<Link href="/me/settings" className="btn">Profile and emails</Link>}
      >
        My certificates
      </Title>
      {sp.welcome && (
        <p role="status" className="alert alert-ok">
          Welcome, {user.name}. Certificates sent to {user.email} are below. Got some at another email? <Link href="/me/settings">Add it</Link>.
        </p>
      )}

      {invites.length > 0 && (
        <section className="card space-y-2">
          <h2 className="font-semibold">Invitations</h2>
          {invites.map((i) => (
            <div key={i.org_id} className="flex flex-wrap items-center justify-between gap-2">
              <span><b>{i.name}</b> invited {i.email} as {ROLE_LABEL[i.role].toLowerCase()}.</span>
              <span className="flex gap-2">
                <ActionButton action={inviteAnswerAction} values={{ org: i.org_id, accept: 1 }} className="btn btn-sm btn-primary">Join</ActionButton>
                <ActionButton action={inviteAnswerAction} values={{ org: i.org_id, accept: 0 }} className="btn btn-sm">Decline</ActionButton>
              </span>
            </div>
          ))}
        </section>
      )}

      <section>
        {held.length === 0 ? <Empty>No certificates yet. When an organisation issues one to your email, it shows here.</Empty> : (
          <ul className="grid gap-3 md:grid-cols-2">
            {held.map((c) => (
              <li key={c.id} className="card flex flex-col gap-2">
                <div className="flex items-start justify-between gap-2">
                  <Link href={`/c/${c.id}`} className="min-w-0 font-semibold break-words">{c.title}</Link>
                  <StateBadge state={c.state} />
                </div>
                <p className="text-sm text-muted">{c.org_name} · {fmtDate(c.issued_on)}{c.expires_on && <> · until {fmtDate(c.expires_on)}</>}</p>
                <ActionForm action={visibilityAction} className="flex flex-wrap items-center gap-2 text-sm">
                  <input type="hidden" name="id" value={c.id} />
                  <select name="visibility" defaultValue={c.visibility} className="input w-auto py-1" aria-label={`Who can see ${c.title}`}>
                    {(Object.keys(VISIBILITY_LABEL) as Visibility[]).map((v) => <option key={v} value={v}>{VISIBILITY_LABEL[v]}</option>)}
                  </select>
                  <Submit className="btn btn-sm">Save</Submit>
                </ActionForm>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">My organisations</h2>
          <Link href="/orgs/new" className="btn btn-sm">Start an organisation</Link>
        </div>
        {orgs.length === 0 ? <Empty>You do not issue certificates yet. Start an organisation, or ask its admin to invite you.</Empty> : (
          <ul className="divide-y divide-line rounded-lg border border-line bg-panel">
            {orgs.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2" style={{ paddingLeft: `${1 + o.depth * 1.25}rem` }}>
                <Link href={`/manage/${o.slug}`}>{o.name}</Link>
                <span className="text-sm text-muted">{ROLE_LABEL[o.role]}{o.status !== "active" && ` · ${o.status}`}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
