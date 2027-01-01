import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton, ActionForm, Submit } from "@/components/form";
import { Empty, fmtDate, Pager, Title } from "@/components/ui";
import { one, pageNo } from "@/lib/rules";
import { platformOrgs, platformStats } from "@/server/admin";
import { requirePlatformAdmin } from "@/server/session";
import { retryMailAction, suspendAction } from "../actions";

export const metadata: Metadata = { title: "Platform" };

export default async function AdminPage({ searchParams }: PageProps<"/admin">) {
  const user = await requirePlatformAdmin();
  const sp = await searchParams;
  const q = one(sp.q);
  const page = pageNo(sp.page);
  const [stats, { list, more }] = await Promise.all([platformStats(), platformOrgs(user, q, page)]);

  return (
    <div className="space-y-5">
      <Title>Platform</Title>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[["Organisations", stats.orgs], ["People", stats.people], ["Certificates", stats.credentials], ["Emails waiting", stats.pending_mail], ["Emails failed", stats.failed_mail]].map(([k, v]) => (
          <div key={k} className="card"><dt className="text-sm text-muted">{k}</dt><dd className={`text-2xl font-semibold ${k === "Emails failed" && Number(v) > 0 ? "text-bad" : ""}`}>{v}</dd></div>
        ))}
      </dl>
      {stats.failed_mail > 0 && <ActionButton action={retryMailAction}>Try the failed emails again</ActionButton>}
      <form className="flex gap-2" role="search">
        <label htmlFor="q" className="sr-only">Search organisations</label>
        <input id="q" name="q" className="input" defaultValue={q} placeholder="Name or address" />
        <button className="btn">Search</button>
      </form>
      {list.length === 0 ? <Empty>No organisations match.</Empty> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Organisation</th><th className="num">Issued</th><th>Started</th><th>Status</th></tr></thead>
            <tbody>
              {list.map((o) => (
                <tr key={o.id}>
                  <td><Link href={`/o/${o.slug}`}>{o.name}</Link><br /><span className="text-xs text-muted">{o.kind}{o.parent && ` · in ${o.parent}`}</span></td>
                  <td className="num">{o.issued}</td>
                  <td className="whitespace-nowrap">{fmtDate(o.created_at)}</td>
                  <td>
                    {o.status === "suspended" ? (
                      <div className="space-y-1">
                        <p className="text-bad">Suspended: {o.status_note}</p>
                        <ActionButton action={suspendAction} values={{ org: o.id, on: 0 }} className="btn btn-sm">Restore</ActionButton>
                      </div>
                    ) : (
                      <ActionForm action={suspendAction} className="flex flex-wrap gap-1" confirm={`Suspend ${o.name}? It and its sub-organisations stop issuing.`}>
                        <input type="hidden" name="org" value={o.id} />
                        <input type="hidden" name="on" value="1" />
                        <span className="self-center text-sm">{o.status}</span>
                        <input name="note" className="input w-36 py-1" placeholder="Reason" required aria-label={`Reason to suspend ${o.name}`} />
                        <Submit className="btn btn-sm btn-danger">Suspend</Submit>
                      </ActionForm>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager page={page} more={more} href={(p) => `/admin?${new URLSearchParams({ ...(q && { q }), page: String(p) })}`} />
    </div>
  );
}
