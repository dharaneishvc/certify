import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton, ActionForm, Submit } from "@/components/form";
import { certificates, fmtDate } from "@/components/ui";
import {
  checkDomainAction, closeAction, deleteOrgAction, domainAction, logoAction, orgAction, revokeKeyAction, rotateKeyAction,
} from "@/app/manage/actions";
import { ORG_KINDS } from "@/lib/types";
import { children, keys, txtName, txtValue } from "@/server/orgs";
import { site } from "@/server/site";
import { manage } from "../load";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage({ params }: PageProps<"/manage/[slug]/settings">) {
  const { org } = await manage((await params).slug, "admin");
  const [subs, keyList] = await Promise.all([children(org.id), keys(org.id)]);
  const hidden = <input type="hidden" name="org" value={org.id} />;

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <section className="card">
        <h2 className="mb-3 font-semibold">Details</h2>
        <ActionForm action={orgAction} className="space-y-3">
          {hidden}
          <label className="block space-y-1"><span className="label">Name</span><input name="name" className="input" defaultValue={org.name} required maxLength={120} /></label>
          <label className="block space-y-1">
            <span className="label">Kind</span>
            <select name="kind" className="input" defaultValue={org.kind}>{ORG_KINDS.map((k) => <option key={k}>{k}</option>)}</select>
          </label>
          <label className="block space-y-1"><span className="label">Website</span><input name="website" type="url" className="input" defaultValue={org.website ?? ""} placeholder="https://" /></label>
          <label className="block space-y-1"><span className="label">About</span><textarea name="description" className="input" rows={3} defaultValue={org.description ?? ""} maxLength={2000} /></label>
          <p className="hint">The name is copied into each certificate when it is issued; renaming does not change those already issued. Address: /o/{org.slug} (fixed).</p>
          <Submit>Save</Submit>
        </ActionForm>
      </section>

      <section className="card space-y-3">
        <h2 className="font-semibold">Logo</h2>
        {/* eslint-disable-next-line @next/next/no-img-element -- uploaded logo */}
        {org.has_logo && <img src={`/o/${org.slug}/logo`} alt="Current logo" className="h-16 w-auto rounded border border-line bg-white p-1" />}
        <ActionForm action={logoAction} className="space-y-2">
          {hidden}
          <input type="file" name="logo" accept="image/png,image/jpeg,image/webp" className="input" aria-label="Logo file" />
          <p className="hint">PNG, JPEG or WebP, under 290 KB. Printed at the top of every certificate.</p>
          <div className="flex flex-wrap gap-2">
            <Submit>Upload</Submit>
            {org.has_logo && <Submit name="remove" value="on" className="btn">Remove logo</Submit>}
          </div>
        </ActionForm>
      </section>

      <section className="card space-y-3">
        <h2 className="font-semibold">Prove your domain</h2>
        <p className="text-sm text-muted">Certificates then show “✓ yourcompany.com”, so people know they really come from you. Sub-organisations get it too.</p>
        <ActionForm action={domainAction} className="flex flex-wrap items-end gap-2">
          {hidden}
          <label className="min-w-48 flex-1 space-y-1"><span className="label">Domain</span><input name="domain" className="input" defaultValue={org.domain ?? ""} placeholder="example.com" /></label>
          <Submit className="btn">Save</Submit>
        </ActionForm>
        {org.domain && org.domain_token && (
          <div className="space-y-2 text-sm">
            {org.domain_verified_at ? (
              <p className="alert alert-ok">Verified on {fmtDate(org.domain_verified_at)}, last checked {fmtDate(org.domain_checked_at)}. Keep the record: it is looked up again every week.</p>
            ) : <p>Add this TXT record at your DNS provider, then press Check:</p>}
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 break-all rounded bg-soft p-2 font-mono text-xs">
              <dt>Type</dt><dd>TXT</dd>
              <dt>Name</dt><dd>{txtName(org.domain)}</dd>
              <dt>Value</dt><dd>{txtValue(org.domain_token)}</dd>
            </dl>
            <ActionButton action={checkDomainAction} values={{ org: org.id }} className="btn btn-sm">Check now</ActionButton>
          </div>
        )}
      </section>

      <section className="card space-y-3">
        <h2 className="font-semibold">Sub-organisations</h2>
        {subs.length === 0 ? <p className="text-sm text-muted">None. Departments, chapters or events can have their own templates and members.</p> : (
          <ul className="text-sm">{subs.map((s) => <li key={s.id}><Link href={`/manage/${s.slug}`}>{s.name}</Link> <span className="text-muted">{s.kind}{s.status !== "active" && ` · ${s.status}`}</span></li>)}</ul>
        )}
        <Link href={`/orgs/new?parent=${org.id}`} className="btn btn-sm">Add a sub-organisation</Link>
      </section>

      <section className="card space-y-3 lg:col-span-2">
        <h2 className="font-semibold">Signing keys</h2>
        <p className="text-sm text-muted">
          Each certificate is signed with the active key. Make a new key now and then; old certificates still verify.
          Revoke a key only if it may have leaked: everything it signed then shows as not valid.
        </p>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Key</th><th>Status</th><th>Made</th><th className="num">Signed</th><th /></tr></thead>
            <tbody>
              {keyList.map((k) => (
                <tr key={k.id}>
                  <td><code className="text-xs">#{k.id} {k.public_key.toString("base64url").slice(0, 16)}…</code></td>
                  <td>{k.status}{k.status_reason && <span className="text-muted">: {k.status_reason}</span>}</td>
                  <td className="whitespace-nowrap">{fmtDate(k.created_at)}</td>
                  <td className="num">{k.used}</td>
                  <td className="text-right">
                    {k.status !== "revoked" && (
                      <ActionForm action={revokeKeyAction} confirm={`Revoke key #${k.id}? ${certificates(k.used)} signed with it will show as not valid. This cannot be undone.`} className="flex flex-wrap justify-end gap-1">
                        {hidden}
                        <input type="hidden" name="key" value={k.id} />
                        <input name="reason" className="input w-40 py-1" placeholder="Reason" required aria-label={`Reason to revoke key ${k.id}`} />
                        <Submit className="btn btn-sm btn-danger">Revoke</Submit>
                      </ActionForm>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ActionButton action={rotateKeyAction} values={{ org: org.id }} confirm="Make a new signing key?">Make a new key</ActionButton>
      </section>

      <section className="card space-y-3 lg:col-span-2">
        <h2 className="font-semibold text-bad">Close or delete</h2>
        {org.status === "suspended" ? <p className="text-sm">Suspended by the platform: {org.status_note} Contact <a href={`mailto:${site.contact}`}>{site.contact}</a>.</p> : (
          <>
            <p className="text-sm text-muted">A closed organisation cannot issue; everything it issued still verifies. It can be reopened.</p>
            <ActionButton action={closeAction} values={{ org: org.id, closed: org.status === "closed" ? 0 : 1 }}
              confirm={org.status === "closed" ? undefined : `Close ${org.name}?`}>{org.status === "closed" ? "Reopen" : "Close"}</ActionButton>
          </>
        )}
        <p className="text-sm text-muted">Only an organisation that never issued anything and has no sub-organisations can be deleted.</p>
        <ActionButton action={deleteOrgAction} values={{ org: org.id }} className="btn btn-danger" confirm={`Delete ${org.name}? This cannot be undone.`}>Delete</ActionButton>
      </section>
    </div>
  );
}
