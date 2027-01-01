import type { Metadata } from "next";
import { ActionForm, Submit } from "@/components/form";
import { Title } from "@/components/ui";
import { one } from "@/lib/rules";
import { ORG_KINDS } from "@/lib/types";
import { myOrgs } from "@/server/orgs";
import { requireUser } from "@/server/session";
import { newOrgAction } from "../../actions";

export const metadata: Metadata = { title: "Start an organisation" };

export default async function NewOrgPage({ searchParams }: PageProps<"/orgs/new">) {
  const user = await requireUser("/orgs/new");
  const parent = Number(one((await searchParams).parent)) || 0;
  const parents = (await myOrgs(user.id)).filter((o) => o.role === "admin" && o.status === "active");
  return (
    <div className="mx-auto max-w-2xl">
      <Title sub="Any company, college, department, club or event. You become its admin, and can invite others.">Start an organisation</Title>
      <ActionForm action={newOrgAction} className="card grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 sm:col-span-2"><span className="label">Name</span><input name="name" className="input" required maxLength={120} autoFocus /></label>
        <label className="space-y-1">
          <span className="label">Kind</span>
          <select name="kind" className="input" required defaultValue="">
            <option value="" disabled>Pick one</option>
            {ORG_KINDS.map((k) => <option key={k}>{k}</option>)}
          </select>
        </label>
        <label className="space-y-1">
          <span className="label">Address (optional)</span>
          <span className="flex items-center gap-1"><span className="text-muted">/o/</span><input name="slug" className="input" maxLength={60} placeholder="made from the name" /></span>
        </label>
        {parents.length > 0 && (
          <label className="space-y-1 sm:col-span-2">
            <span className="label">Part of</span>
            <select name="parent" className="input" defaultValue={parents.some((p) => p.id === parent) ? parent : ""}>
              <option value="">Nothing: a separate organisation</option>
              {parents.map((p) => <option key={p.id} value={p.id}>{p.path}</option>)}
            </select>
            <span className="hint">A department under a college, say. Admins of the parent can manage it too.</span>
          </label>
        )}
        <label className="space-y-1 sm:col-span-2"><span className="label">Website (optional)</span><input name="website" type="url" className="input" placeholder="https://" maxLength={200} /></label>
        <label className="space-y-1 sm:col-span-2"><span className="label">About (optional)</span><textarea name="description" className="input" rows={3} maxLength={2000} /></label>
        <div className="sm:col-span-2"><Submit>Create</Submit></div>
      </ActionForm>
    </div>
  );
}
