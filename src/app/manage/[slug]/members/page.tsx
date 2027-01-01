import type { Metadata } from "next";
import { ActionButton, ActionForm, Submit } from "@/components/form";
import { fmtDate } from "@/components/ui";
import { cancelInviteAction, inviteAction, removeMemberAction, roleAction, signingAction } from "@/app/manage/actions";
import { leaveAction } from "@/app/actions";
import { ROLE_LABEL, ROLES } from "@/lib/types";
import { invites, members } from "@/server/orgs";
import { manage } from "../load";

export const metadata: Metadata = { title: "Members" };

const ABOUT = "Admins manage everything, issuers issue and edit templates, viewers see the list. A role here also applies to every sub-organisation.";

export default async function MembersPage({ params }: PageProps<"/manage/[slug]/members">) {
  const { user, org, role } = await manage((await params).slug);
  const admin = role === "admin";
  const [list, pending] = await Promise.all([members(org.id), admin ? invites(org.id) : []]);
  const mine = list.find((m) => m.person_id === user.id);

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted">{ABOUT}</p>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Name</th><th>Role</th><th>Signs as</th><th /></tr></thead>
          <tbody>
            {list.map((m) => (
              <tr key={m.person_id}>
                <td><b>{m.name}</b>{m.person_id === user.id && " (you)"}<br /><span className="break-all text-xs text-muted">{m.email} · since {fmtDate(m.added_at)}</span></td>
                <td>
                  {admin ? (
                    <ActionForm action={roleAction} className="flex items-center gap-1">
                      <input type="hidden" name="org" value={org.id} />
                      <input type="hidden" name="person" value={m.person_id} />
                      <select name="role" defaultValue={m.role} className="input w-auto py-1" aria-label={`Role of ${m.name}`}>
                        {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                      </select>
                      <Submit className="btn btn-sm">Save</Submit>
                    </ActionForm>
                  ) : ROLE_LABEL[m.role]}
                </td>
                <td>{m.can_sign ? m.sign_title : <span className="text-muted">No</span>}</td>
                <td className="text-right">
                  {m.person_id === user.id ? (
                    <ActionButton action={leaveAction} values={{ org: org.id }} className="btn btn-sm" confirm={`Leave ${org.name}?`}>Leave</ActionButton>
                  ) : admin && (
                    <ActionButton action={removeMemberAction} values={{ org: org.id, person: m.person_id }} className="btn btn-sm" confirm={`Remove ${m.name}?`}>Remove</ActionButton>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {list.length === 0 && <p className="text-sm text-muted">No direct members: the admins of the organisation above manage it.</p>}

      {mine && (
        <section className="card space-y-2">
          <h2 className="font-semibold">Your signature</h2>
          <p className="text-sm text-muted">Only you can agree to have your name printed on {org.name}’s certificates. Stopping takes it off every template at once; certificates already issued keep it.</p>
          <ActionForm action={signingAction} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="org" value={org.id} />
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="can_sign" defaultChecked={mine.can_sign} /> My name may be printed</label>
            <label className="space-y-1"><span className="label">Title under my name</span><input name="sign_title" className="input" defaultValue={mine.sign_title ?? ""} maxLength={100} placeholder="Director" /></label>
            <Submit>Save</Submit>
          </ActionForm>
        </section>
      )}

      {admin && (
        <section className="card space-y-3">
          <h2 className="font-semibold">Invite</h2>
          <ActionForm action={inviteAction} resetOnOk className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="org" value={org.id} />
            <label className="min-w-48 flex-1 space-y-1"><span className="label">Email</span><input name="email" type="email" className="input" required /></label>
            <label className="space-y-1">
              <span className="label">Role</span>
              <select name="role" className="input" defaultValue="issuer">{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select>
            </label>
            <Submit>Send invitation</Submit>
          </ActionForm>
          {pending.length > 0 && (
            <ul className="divide-y divide-line text-sm">
              {pending.map((i) => (
                <li key={i.email} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="break-all">{i.email} · {ROLE_LABEL[i.role]} · sent {fmtDate(i.created_at)}</span>
                  <ActionButton action={cancelInviteAction} values={{ org: org.id, email: i.email }} className="btn btn-sm">Cancel</ActionButton>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
