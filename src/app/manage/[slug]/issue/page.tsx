import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, Submit } from "@/components/form";
import { Empty } from "@/components/ui";
import { csvHeader } from "@/lib/issue";
import { idNo, one, today } from "@/lib/rules";
import { site } from "@/server/site";
import { templates } from "@/server/templates";
import { issueAction } from "@/app/manage/actions";
import { manage } from "../load";
import { Bulk } from "./bulk";

export const metadata: Metadata = { title: "Issue" };

export default async function IssuePage({ params, searchParams }: PageProps<"/manage/[slug]/issue">) {
  const { org, status } = await manage((await params).slug, "issuer");
  const sp = await searchParams;
  const list = await templates(org.id);
  const base = `/manage/${org.slug}/issue`;
  if (status !== "active") return <Empty>This organisation cannot issue right now (see above).</Empty>;
  if (!list.length) return <Empty>No templates yet. <Link href={`/manage/${org.slug}/templates/new`}>Make one first</Link>.</Empty>;
  const t = list.find((x) => x.id === idNo(sp.template)) ?? list[0];
  const many = one(sp.mode) === "file";
  const now = today(site.timeZone);

  return (
    <div className="space-y-4">
      <form className="flex flex-wrap items-end gap-2">
        <label className="space-y-1">
          <span className="label">Template</span>
          <select name="template" className="input" defaultValue={t.id}>{list.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        </label>
        <input type="hidden" name="mode" value={many ? "file" : ""} />
        <button className="btn">Use</button>
        <span className="ml-auto flex gap-1" role="group" aria-label="How many">
          <Link href={`${base}?template=${t.id}`} className={`btn btn-sm ${many ? "" : "btn-primary"}`} aria-current={many ? undefined : "page"}>One person</Link>
          <Link href={`${base}?template=${t.id}&mode=file`} className={`btn btn-sm ${many ? "btn-primary" : ""}`} aria-current={many ? "page" : undefined}>Many, from a CSV file</Link>
        </span>
      </form>
      <p className="text-sm text-muted">
        Prints “{t.title}”{t.signatories.length > 0 && <>, signed by {t.signatories.map((s) => s.name).join(", ")}</>}
        {t.validity_months && <>, valid for {t.validity_months} months</>}. <Link href={`/manage/${org.slug}/templates/${t.id}`}>Edit template</Link>
      </p>

      {many ? (
        <Bulk orgId={org.id} templateId={t.id} header={csvHeader(t.fields)} slug={org.slug} />
      ) : (
        <ActionForm key={t.id} action={issueAction} className="card grid gap-3 sm:grid-cols-2">
          <input type="hidden" name="org" value={org.id} />
          <input type="hidden" name="template" value={t.id} />
          <label className="space-y-1"><span className="label">Name, as printed *</span><input name="name" className="input" required maxLength={120} autoFocus /></label>
          <label className="space-y-1"><span className="label">Email *</span><input name="email" type="email" className="input" required /></label>
          {t.fields.map((f) => (
            <label key={f.key} className="space-y-1">
              <span className="label">{f.label}{f.required && " *"}</span>
              <input name={`f_${f.key}`} className="input" required={f.required} maxLength={300} />
            </label>
          ))}
          <label className="space-y-1"><span className="label">Issued on</span><input name="issued_on" type="date" className="input" defaultValue={now} max={now} /></label>
          <label className="space-y-1">
            <span className="label">Valid until</span>
            <input name="expires_on" type="date" className="input" />
            <span className="hint">{t.validity_months ? `Empty: ${t.validity_months} months after it is issued.` : "Empty: never expires."}</span>
          </label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="notify" defaultChecked /> Email it to them</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="again" /> Issue again even if they already have it</label>
          <div className="sm:col-span-2"><Submit>Sign and issue</Submit></div>
        </ActionForm>
      )}
    </div>
  );
}
