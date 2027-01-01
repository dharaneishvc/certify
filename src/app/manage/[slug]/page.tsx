import type { Metadata } from "next";
import Link from "next/link";
import { revokeBatchAction } from "@/app/manage/actions";
import { RevokeForm } from "@/components/form";
import { CertId, certificates, Empty, fmtDate, Pager, StateBadge } from "@/components/ui";
import { idNo, one, pageNo } from "@/lib/rules";
import { listCredentials, orgStats } from "@/server/credentials";
import { templates } from "@/server/templates";
import { manage } from "./load";

export const metadata: Metadata = { title: "Certificates" };

export default async function OrgCertificates({ params, searchParams }: PageProps<"/manage/[slug]">) {
  const { user, org, role, status } = await manage((await params).slug);
  const sp = await searchParams;
  const f = { q: one(sp.q), template: idNo(sp.template), state: one(sp.state), batch: one(sp.batch) };
  const page = pageNo(sp.page);
  const [stats, list, temps] = await Promise.all([orgStats(org.id), listCredentials(user, org.id, f, page), templates(org.id, true)]);
  const filters = Object.entries(f).filter(([, v]) => v).map(([k, v]) => [k, String(v)]);
  const query = (page: number) => `?${new URLSearchParams([...filters, ...(page > 1 ? [["page", String(page)]] : [])])}`;
  const filtered = filters.length > 0;

  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[["Issued", stats.total], ["In the last 30 days", stats.last30], ["People", stats.holders], ["Revoked", stats.revoked]].map(([k, v]) => (
          <div key={k} className="card"><dt className="text-sm text-muted">{k}</dt><dd className="text-2xl font-semibold">{v}</dd></div>
        ))}
      </dl>

      <form className="flex flex-wrap items-end gap-2" role="search">
        {f.batch && <input type="hidden" name="batch" value={f.batch} />}
        <label className="min-w-48 flex-1 space-y-1"><span className="label">Search</span><input name="q" className="input" defaultValue={f.q} placeholder="Name, email or ID" /></label>
        <label className="space-y-1">
          <span className="label">Template</span>
          <select name="template" className="input" defaultValue={f.template || ""}>
            <option value="">All</option>
            {temps.map((t) => <option key={t.id} value={t.id}>{t.name}{t.archived ? " (archived)" : ""}</option>)}
          </select>
        </label>
        <label className="space-y-1">
          <span className="label">Status</span>
          <select name="state" className="input" defaultValue={f.state}>
            <option value="">All</option><option value="valid">Valid</option><option value="expired">Expired</option><option value="revoked">Revoked</option><option value="invalid">Not valid</option>
          </select>
        </label>
        <button className="btn">Filter</button>
        {filtered && <Link href={`/manage/${org.slug}`} className="btn">Clear</Link>}
        <a href={`/manage/${org.slug}/export${query(1)}`} className="btn" download>Export CSV</a>
      </form>

      {f.batch && (
        <section className="card text-sm">
          <p>Only what was issued from one file is shown.</p>
          {role !== "viewer" && (
            <details className="mt-2">
              <summary className="cursor-pointer font-medium text-bad">Wrong file? Revoke everything from it</summary>
              <RevokeForm action={revokeBatchAction} values={{ org: org.id, batch: f.batch }} confirm="Revoke every certificate issued from this file? It cannot be undone." />
            </details>
          )}
        </section>
      )}

      <p className="text-sm text-muted">{certificates(list.total)}{filtered && " found"}</p>
      {list.list.length === 0 ? (
        <Empty>
          {filtered ? "Nothing matches." : status === "active" && role !== "viewer"
            ? <>Nothing issued yet. <Link href={`/manage/${org.slug}/templates/new`}>Make a template</Link>, then issue.</> : "Nothing issued yet."}
        </Empty>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Name</th><th>Certificate</th><th>Issued</th><th>Status</th><th>ID</th></tr></thead>
            <tbody>
              {list.list.map((c) => (
                <tr key={c.id}>
                  <td><b>{c.recipient_name}</b><br /><span className="break-all text-xs text-muted">{c.recipient_email}</span></td>
                  <td>{c.title}</td>
                  <td className="whitespace-nowrap">{fmtDate(c.issued_on)}</td>
                  <td><StateBadge state={c.state} /></td>
                  <td><Link href={`/c/${c.id}`}><CertId id={c.id} /></Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager page={page} more={list.more} href={(p) => `/manage/${org.slug}${query(p)}`} />
    </div>
  );
}
