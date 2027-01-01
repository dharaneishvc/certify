import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton } from "@/components/form";
import { Empty, fmtDate } from "@/components/ui";
import { archiveTemplateAction } from "@/app/manage/actions";
import { templates } from "@/server/templates";
import { manage } from "../load";

export const metadata: Metadata = { title: "Templates" };

export default async function TemplatesPage({ params }: PageProps<"/manage/[slug]/templates">) {
  const { org } = await manage((await params).slug, "issuer");
  const list = await templates(org.id, true);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted">A template is the wording, extra fields, colour and signatories. Editing it never changes certificates already issued.</p>
        <Link href={`/manage/${org.slug}/templates/new`} className="btn btn-primary">New template</Link>
      </div>
      {list.length === 0 ? <Empty>No templates yet.</Empty> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Name</th><th>Printed title</th><th className="num">Issued</th><th>Changed</th><th /></tr></thead>
            <tbody>
              {list.map((t) => (
                <tr key={t.id} className={t.archived ? "opacity-60" : ""}>
                  <td>
                    <span className="mr-2 inline-block size-3 rounded-full align-middle" style={{ background: t.accent }} aria-hidden />
                    <Link href={`/manage/${org.slug}/templates/${t.id}`}>{t.name}</Link>{t.archived && <span className="badge ml-2">Archived</span>}
                  </td>
                  <td>{t.title}</td>
                  <td className="num">{t.issued}</td>
                  <td className="whitespace-nowrap">{fmtDate(t.updated_at)}</td>
                  <td className="text-right">
                    <span className="inline-flex gap-2">
                      {!t.archived && <Link className="btn btn-sm" href={`/manage/${org.slug}/issue?template=${t.id}`}>Issue</Link>}
                      <ActionButton action={archiveTemplateAction} values={{ org: org.id, id: t.id, archived: t.archived ? 0 : 1 }} className="btn btn-sm">
                        {t.archived ? "Restore" : "Archive"}
                      </ActionButton>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
