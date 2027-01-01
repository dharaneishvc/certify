import type { Metadata } from "next";
import { page } from "@/server/site";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { cache, Fragment } from "react";
import { Certificate } from "@/components/certificate";
import { ActionButton, ActionForm, RevokeForm, Submit } from "@/components/form";
import { CertId, fmtDate, fmtTime, StateBadge } from "@/components/ui";
import { fmtId } from "@/lib/crypto";
import { linkedInUrl } from "@/lib/rules";
import { VISIBILITY_LABEL, type State, type Visibility } from "@/lib/types";
import { access, certUrl, check, getCredential, type Credential } from "@/server/credentials";
import { chain, chainStatus, verifiedDomain } from "@/server/orgs";
import { getUser } from "@/server/session";
import { getTemplate } from "@/server/templates";
import { checkEmailAction, correctAction, resendAction, revokeAction, visibilityAction } from "../../actions";
import { PrintButton } from "./print-button";

const load = cache(async (id: string) => getCredential(id));

export async function generateMetadata({ params }: PageProps<"/c/[id]">): Promise<Metadata> {
  const c = await load((await params).id);
  if (!c) return { title: "Not found" };
  // Private ones do not put the name in the title, which shows in link previews.
  const meta = c.visibility === "private" ? page("Certificate", "Open to check it is valid.") : page(`${c.payload.title}: ${c.recipient_name}`, `Issued by ${c.org_name}. Open to check it is valid.`);
  return { ...meta, robots: { index: false } };
}

const BANNER: Record<State, { cls: string; text: string; stamp?: string }> = {
  valid: { cls: "alert-ok", text: "Valid. This certificate was issued by the organisation below and has not been changed." },
  expired: { cls: "alert-warn", text: "Expired. This certificate was real, but its validity has ended." },
  revoked: { cls: "alert-bad", text: "Revoked. The issuer withdrew this certificate.", stamp: "REVOKED" },
  invalid: { cls: "alert-bad", text: "Not valid.", stamp: "NOT VALID" },
};

export default async function CertificatePage({ params, searchParams }: PageProps<"/c/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const c = await load(id);
  if (!c) notFound();
  if (c.id !== id) redirect(`/c/${c.id}`);
  const user = await getUser();
  const { state, why } = check(c);
  const a = await access(c, user);
  const orgs = await chain(c.org_id);
  const domain = verifiedDomain(orgs);
  const doc = c.payload;
  const banner = BANNER[state];

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {sp.issued && <p role="status" className="alert alert-ok no-print">Issued.{a.canChange && <> <Link href={`/manage/${c.org_slug}/issue`}>Issue another</Link></>}</p>}
      {sp.corrected && <p role="status" className="alert alert-ok no-print">Corrected. This is the new certificate; the old one now points here.</p>}

      <section className={`alert ${banner.cls} no-print`} aria-live="polite">
        <div className="flex flex-wrap items-center gap-2"><StateBadge state={state} /> <b>{banner.text}</b></div>
        {why && <p className="mt-1">{why}</p>}
        {state === "revoked" && <p className="mt-1">On {fmtDate(c.revoked_at)}{c.revoked_reason && <>: {c.revoked_reason}</>}</p>}
        {c.replaced_by && <p className="mt-1">It was replaced by a corrected one: <Link href={`/c/${c.replaced_by}`}><CertId id={c.replaced_by} /></Link></p>}
        {chainStatus(orgs) === "suspended" && <p className="mt-1">Note: the platform has suspended this issuer. It cannot issue new certificates.</p>}
        <p className="mt-1 text-xs">Checked {fmtTime(new Date())}.</p>
      </section>

      {!a.details ? (
        <section className="card">
          <h1 className="text-xl font-semibold">Certificate <CertId id={c.id} /></h1>
          <p className="mt-2 text-muted">The person it was issued to keeps its details private. Only its status is shown.</p>
          <p className="mt-2 text-sm">Issued by <Link href={`/o/${c.org_slug}`}>{c.org_name}</Link>.</p>
        </section>
      ) : (
        <>
          <h1 className="sr-only">{doc.title}: {doc.recipient.name}</h1>
          <style>{"@page { size: A4 landscape; margin: 0 }"}</style>
          <section className="cert-print">
            <Certificate doc={doc} logo={c.org_has_logo ? `/o/${c.org_slug}/logo` : null} stamp={banner.stamp} />
          </section>

          <section className="no-print grid gap-4 md:grid-cols-2">
            <div className="card space-y-2 text-sm">
              <h2 className="text-base font-semibold">Details</h2>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                <dt className="text-muted">Issued to</dt><dd className="break-words">{doc.recipient.name}</dd>
                <dt className="text-muted">Issued by</dt>
                <dd>
                  <Link href={`/o/${c.org_slug}`}>{doc.issuer.name}</Link>{doc.issuer.within && <span className="text-muted">, {doc.issuer.within}</span>}
                  {domain && (
                    <span className="badge ml-1 border-ok text-ok" title={domain.own ? "The organisation proved it owns this domain" : `Proved by ${domain.of}`}>✓ {domain.domain}</span>
                  )}
                </dd>
                {doc.fields.map((f) => <Fragment key={f.label}><dt className="text-muted">{f.label}</dt><dd className="break-words">{f.value}</dd></Fragment>)}
                <dt className="text-muted">Issued on</dt><dd>{fmtDate(doc.issuedOn)}</dd>
                {doc.expiresOn && <><dt className="text-muted">Valid until</dt><dd>{fmtDate(doc.expiresOn)}</dd></>}
                <dt className="text-muted">ID</dt><dd><CertId id={c.id} /></dd>
              </dl>
            </div>

            <div className="card space-y-3 text-sm">
              <h2 className="text-base font-semibold">Save or share</h2>
              <div className="flex flex-wrap gap-2">
                <PrintButton />
                <a className="btn btn-sm" href={`/c/${c.id}/json`} download>Download signed file</a>
                <a className="btn btn-sm" href={`/c/${c.id}/qr`} download={`certificate-${c.id}-qr.svg`}>QR code</a>
                {a.holder && state === "valid" && (
                  <a className="btn btn-sm" target="_blank" rel="noopener noreferrer"
                    href={linkedInUrl({ title: doc.title, org: doc.issuer.name, issuedOn: doc.issuedOn, expiresOn: doc.expiresOn, url: certUrl(c.id), id: fmtId(c.id) })}>
                    Add to LinkedIn
                  </a>
                )}
              </div>
              <p className="break-all text-muted">Link: {certUrl(c.id)}</p>
              {c.visibility !== "private" && (
                <ActionForm action={checkEmailAction} className="space-y-1">
                  <input type="hidden" name="id" value={c.id} />
                  <label className="label" htmlFor="check-email">Was it sent to this email?</label>
                  <p className="hint">Only says yes or no. The email itself is never shown.</p>
                  <div className="flex gap-2">
                    <input id="check-email" name="email" type="email" className="input" required placeholder="name@example.com" />
                    <Submit className="btn shrink-0">Check</Submit>
                  </div>
                </ActionForm>
              )}
            </div>
          </section>
        </>
      )}

      {a.holder && (
        <section className="card no-print">
          <h2 className="font-semibold">Who can see it</h2>
          <ActionForm action={visibilityAction} className="mt-2 flex flex-wrap items-end gap-2">
            <input type="hidden" name="id" value={c.id} />
            <select name="visibility" className="input w-auto" defaultValue={c.visibility} aria-label="Who can see it">
              {(Object.keys(VISIBILITY_LABEL) as Visibility[]).map((v) => <option key={v} value={v}>{VISIBILITY_LABEL[v]}</option>)}
            </select>
            <Submit>Save</Submit>
          </ActionForm>
          <p className="hint mt-1">“Only me”: others with the link see only whether it is valid. Anyone can still check it if you share the file.</p>
        </section>
      )}

      {a.staff && <StaffBox c={c} canChange={a.canChange && state !== "invalid" && !c.revoked_at} />}

      <details className="card no-print text-sm">
        <summary className="cursor-pointer font-semibold">Technical details</summary>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 break-all">
          <dt className="text-muted">Algorithm</dt><dd>Ed25519 over the canonical JSON of the document</dd>
          <dt className="text-muted">Key</dt><dd>#{c.key_id} ({c.key_status}) <code>{c.public_key.toString("base64url")}</code></dd>
          <dt className="text-muted">Signature</dt><dd><code>{c.signature}</code></dd>
          <dt className="text-muted">API</dt><dd><a href={`/api/verify/${c.id}`}>/api/verify/{c.id}</a></dd>
        </dl>
      </details>
    </div>
  );
}

async function StaffBox({ c, canChange }: { c: Credential; canChange: boolean }) {
  const t = (await getTemplate(c.template_id, c.org_id))!;
  const values = new Map(c.payload.fields.map((f) => [f.label, f.value]));
  return (
    <section className="card no-print space-y-4">
      <div>
        <h2 className="font-semibold">For {c.org_name}</h2>
        <p className="text-sm text-muted">
          Sent to <b className="break-all">{c.recipient_email}</b> on {fmtTime(c.issued_at)}{c.issued_by_name && <> by {c.issued_by_name}</>}.
          {c.batch_id && <> <Link href={`/manage/${c.org_slug}?batch=${c.batch_id}`}>Everything from the same file</Link>.</>}
        </p>
      </div>
      {canChange && (
        <>
          <ActionButton action={resendAction} values={{ id: c.id }} className="btn btn-sm">Email it again</ActionButton>
          <details>
            <summary className="cursor-pointer font-medium">Correct a mistake</summary>
            <p className="hint my-2">A signed certificate cannot be edited. This revokes it and issues a corrected one with a new ID; the old page links to the new one.</p>
            <ActionForm action={correctAction} className="grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="id" value={c.id} />
              <label className="space-y-1"><span className="label">Name</span><input name="name" className="input" defaultValue={c.recipient_name} required maxLength={120} /></label>
              <label className="space-y-1"><span className="label">Email</span><input name="email" type="email" className="input" defaultValue={c.recipient_email} required /></label>
              {t.fields.map((f) => (
                <label key={f.key} className="space-y-1">
                  <span className="label">{f.label}{f.required && " *"}</span>
                  <input name={`f_${f.key}`} className="input" defaultValue={values.get(f.label)} required={f.required} maxLength={300} />
                </label>
              ))}
              <label className="space-y-1 sm:col-span-2"><span className="label">What was wrong</span><input name="reason" className="input" required maxLength={300} /></label>
              <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="notify" defaultChecked /> Email the corrected one</label>
              <div className="sm:col-span-2"><Submit>Issue corrected certificate</Submit></div>
            </ActionForm>
          </details>
          <details>
            <summary className="cursor-pointer font-medium text-bad">Revoke</summary>
            <RevokeForm action={revokeAction} values={{ id: c.id }} confirm="Revoke this certificate? It cannot be undone." />
          </details>
        </>
      )}
      <p className="text-sm"><Link href={`/manage/${c.org_slug}`}>All certificates of {c.org_name}</Link></p>
    </section>
  );
}
