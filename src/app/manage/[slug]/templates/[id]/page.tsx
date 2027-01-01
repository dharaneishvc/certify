import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Certificate } from "@/components/certificate";
import { ActionButton, ActionForm, Submit } from "@/components/form";
import { certificates } from "@/components/ui";
import { archiveTemplateAction, deleteTemplateAction, templateAction } from "@/app/manage/actions";
import { buildDoc } from "@/lib/doc";
import { addMonths, idNo, today } from "@/lib/rules";
import { issuerInfo } from "@/server/orgs";
import { site } from "@/server/site";
import { getTemplate, signers, TEMPLATE_MAX } from "@/server/templates";
import { manage } from "../../load";
import { FieldsEditor } from "./fields-editor";

export const metadata: Metadata = { title: "Template" };

export default async function TemplatePage({ params, searchParams }: PageProps<"/manage/[slug]/templates/[id]">) {
  const p = await params;
  const sp = await searchParams;
  const { org, up } = await manage(p.slug, "issuer");
  const isNew = p.id === "new";
  const from = await getTemplate(idNo(isNew ? sp.from : p.id), org.id); // a new one can start as a copy
  const t = isNew ? undefined : from;
  if (!isNew && !t) notFound();
  const people = await signers(org.id);
  const chosen = from?.signatories.map((s) => s.person_id) ?? [];
  const now = today(site.timeZone);

  return (
    <div className="space-y-4">
      <p className="text-sm"><Link href={`/manage/${org.slug}/templates`}>← Templates</Link></p>
      {sp.warn && <p className="alert alert-warn">Saved, but the text uses a {"{{placeholder}}"} that is not a field. Check the wording.</p>}
      {t && t.issued > 0 && <p className="alert alert-warn">{certificates(t.issued)} issued with this template. Changes apply only to new ones.</p>}
      <ActionForm action={templateAction} version={t ? String(t.version) : undefined} className="card grid gap-4 sm:grid-cols-2">
        <input type="hidden" name="org" value={org.id} />
        <input type="hidden" name="slug" value={org.slug} />
        {t && <input type="hidden" name="id" value={t.id} />}
        <label className="space-y-1"><span className="label">Template name (only you see it)</span><input name="name" className="input" defaultValue={t?.name ?? (from && `${from.name.slice(0, 113).replace(/[\uD800-\uDBFF]$/, "")} (copy)`)} required maxLength={TEMPLATE_MAX.name} placeholder="Python workshop, March 2026" /></label>
        <label className="space-y-1"><span className="label">Printed title</span><input name="title" className="input" defaultValue={from?.title} required maxLength={TEMPLATE_MAX.title} placeholder="Certificate of Participation" /></label>
        <label className="space-y-1 sm:col-span-2">
          <span className="label">Text under the name</span>
          <textarea name="body" className="input" rows={3} maxLength={TEMPLATE_MAX.body} defaultValue={from?.body}
            placeholder="for taking part in the {{course}} workshop, {{hours}} hours." />
          <span className="hint">Use {"{{name}}"}, {"{{issued on}}"}, {"{{expires on}}"} or any extra field below by its name, like {"{{Course}}"}.</span>
        </label>
        <fieldset className="space-y-2 sm:col-span-2">
          <legend className="label">Extra fields (up to 10)</legend>
          <FieldsEditor initial={from?.fields ?? []} />
        </fieldset>
        <label className="space-y-1"><span className="label">Colour</span><input name="accent" type="color" className="input h-10 w-24 p-1" defaultValue={from?.accent ?? "#4338ca"} /></label>
        <label className="space-y-1">
          <span className="label">Valid for (months)</span>
          <input name="validity_months" type="number" min={1} max={600} className="input" defaultValue={from?.validity_months ?? ""} placeholder="Empty: never expires" />
        </label>
        <fieldset className="space-y-1 sm:col-span-2">
          <legend className="label">Signatories (up to 3)</legend>
          {people.length === 0 ? (
            <p className="hint">Nobody has agreed to sign yet. A member agrees on the <Link href={`/manage/${org.slug}/members`}>Members</Link> tab; only they can put their own name on certificates.</p>
          ) : people.map((s) => (
            <label key={s.person_id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="signatory" value={s.person_id} defaultChecked={chosen.includes(s.person_id)} /> {s.name}, {s.title}
            </label>
          ))}
        </fieldset>
        <div className="sm:col-span-2"><Submit>{t ? "Save" : "Add template"}</Submit></div>
      </ActionForm>
      {t && (
        <div className="flex flex-wrap gap-2">
          {!t.archived && <Link className="btn" href={`/manage/${org.slug}/issue?template=${t.id}`}>Issue with it</Link>}
          <Link className="btn" href={`/manage/${org.slug}/templates/new?from=${t.id}`}>Copy</Link>
          <ActionButton action={archiveTemplateAction} values={{ org: org.id, id: t.id, archived: t.archived ? 0 : 1 }}>{t.archived ? "Restore" : "Archive"}</ActionButton>
          {t.issued === 0 && (
            <ActionButton action={deleteTemplateAction} values={{ org: org.id, id: t.id, slug: org.slug }} className="btn btn-danger" confirm={`Delete “${t.name}”?`}>Delete</ActionButton>
          )}
        </div>
      )}
      {t && (
        <section className="space-y-2">
          <h2 className="font-semibold">Preview of the saved template</h2>
          <Certificate stamp="PREVIEW" logo={org.has_logo ? `/o/${org.slug}/logo` : null} doc={buildDoc("000000000000", issuerInfo(up), 0, t, {
            name: "Name of the person", email: "", values: Object.fromEntries(t.fields.map((f) => [f.key, `[${f.label}]`])),
            issuedOn: now, expiresOn: t.validity_months ? addMonths(now, t.validity_months) : null,
          }, "")} />
        </section>
      )}
    </div>
  );
}
