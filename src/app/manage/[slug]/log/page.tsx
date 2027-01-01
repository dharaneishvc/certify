import type { Metadata } from "next";
import { Empty, fmtTime, Pager } from "@/components/ui";
import { pageNo } from "@/lib/rules";
import { orgLog } from "@/server/admin";
import { manage } from "../load";

export const metadata: Metadata = { title: "Log" };

const show = (v: unknown) => (v === null || v === undefined ? "" : JSON.stringify(v));

export default async function LogPage({ params, searchParams }: PageProps<"/manage/[slug]/log">) {
  const { user, org } = await manage((await params).slug, "admin");
  const page = pageNo((await searchParams).page);
  const { list, more } = await orgLog(user, org.id, page);
  return (
    <div>
      <p className="mb-3 text-sm text-muted">Every change made in this organisation, newest first. Nothing here can be edited or deleted.</p>
      {list.length === 0 ? <Empty>Nothing yet.</Empty> : (
        <div className="table-wrap">
          <table className="table text-sm">
            <thead><tr><th>When</th><th>Who</th><th>What</th><th>Details</th></tr></thead>
            <tbody>
              {list.map((e) => (
                <tr key={e.id}>
                  <td className="whitespace-nowrap">{fmtTime(e.at)}</td>
                  <td className="break-all">{e.actor_email ?? "system"}</td>
                  <td>{e.action} <span className="text-muted">{e.entity}{e.entity_id && ` ${e.entity_id}`}</span></td>
                  <td className="max-w-md break-all font-mono text-xs">
                    {e.before !== null && e.before !== undefined && <div className="text-muted">before: {show(e.before)}</div>}
                    {show(e.after)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager page={page} more={more} href={(p) => `/manage/${org.slug}/log?page=${p}`} />
    </div>
  );
}
