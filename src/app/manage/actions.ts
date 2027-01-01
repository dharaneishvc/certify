"use server";

import { redirect } from "next/navigation";
import type { Action } from "@/components/form";
import { checked, fieldValues, int, run, str } from "@/server/act";
import { issueMany, issueOne, NO_MAIL, revokeBatch, type BulkReport } from "@/server/credentials";
import {
  cancelInvite, checkDomain, deleteOrg, invite, removeMember, revokeKey, rotateKey, setClosed, setDomain, setLogo, setRole, setSigning, updateOrg,
} from "@/server/orgs";
import { deleteTemplate, saveTemplate, setArchived } from "@/server/templates";

const org = (fd: FormData) => int(fd, "org");

export const issueAction: Action = async (_p, fd) => {
  let id = "";
  const r = await run(async (u) => {
    id = await issueOne(u, org(fd), int(fd, "template"), {
      name: str(fd, "name"), email: str(fd, "email"), values: fieldValues(fd), issued_on: str(fd, "issued_on"), expires_on: str(fd, "expires_on"),
    }, { notify: checked(fd, "notify"), again: checked(fd, "again") });
  });
  if (r.error) return r;
  redirect(`/c/${id}?issued=1`);
};

/** Check (commit off) or issue a whole CSV file. */
export async function bulkAction(fd: FormData): Promise<BulkReport | { error: string }> {
  let report: BulkReport | undefined;
  const r = await run(async (u) => {
    report = await issueMany(u, org(fd), int(fd, "template"), str(fd, "text"), { commit: checked(fd, "commit"), notify: checked(fd, "notify"), again: checked(fd, "again") });
  });
  return report ?? { error: r.error! };
}

export const revokeBatchAction: Action = async (_p, fd) =>
  run(async (u) => {
    const notify = checked(fd, "notify");
    const { revoked, mailed } = await revokeBatch(u, org(fd), str(fd, "batch"), str(fd, "reason"), notify);
    return `Revoked ${revoked}. Each certificate's page now says so.${notify && !mailed ? NO_MAIL : ""}`;
  });

export const templateAction: Action = async (_p, fd) => {
  const required = fd.getAll("field_required").map(Number);
  let saved = { id: 0, warnings: [] as string[] };
  const r = await run(async (u) => {
    saved = await saveTemplate(u, org(fd), {
      id: int(fd, "id") || null, version: int(fd, "version") || null, name: str(fd, "name"), title: str(fd, "title"), body: str(fd, "body"),
      fields: fd.getAll("field_label").map((label, n) => ({ label: String(label), required: required.includes(n) })), accent: str(fd, "accent"),
      validity_months: str(fd, "validity_months").trim() ? int(fd, "validity_months") : null, signatories: fd.getAll("signatory").map(Number).filter(Boolean),
    });
    return saved.warnings;
  });
  if (r.error || int(fd, "id")) return r;
  redirect(`/manage/${str(fd, "slug")}/templates/${saved.id}${saved.warnings.length ? "?warn=1" : ""}`);
};

export const archiveTemplateAction: Action = async (_p, fd) =>
  run((u) => setArchived(u, org(fd), int(fd, "id"), str(fd, "archived") === "1"), str(fd, "archived") === "1" ? "Archived." : "Restored.");

export const deleteTemplateAction: Action = async (_p, fd) => {
  const r = await run((u) => deleteTemplate(u, org(fd), int(fd, "id")));
  if (r.error) return r;
  redirect(`/manage/${str(fd, "slug")}/templates`);
};

export const inviteAction: Action = async (_p, fd) => run((u) => invite(u, org(fd), str(fd, "email"), str(fd, "role")), "Invitation sent.");
export const cancelInviteAction: Action = async (_p, fd) => run((u) => cancelInvite(u, org(fd), str(fd, "email")), "Invitation cancelled.");
export const roleAction: Action = async (_p, fd) => run((u) => setRole(u, org(fd), int(fd, "person"), str(fd, "role")), "Role changed.");
export const removeMemberAction: Action = async (_p, fd) => run((u) => removeMember(u, org(fd), int(fd, "person")), "Removed.");
export const signingAction: Action = async (_p, fd) =>
  run((u) => setSigning(u, org(fd), checked(fd, "can_sign"), str(fd, "sign_title")), checked(fd, "can_sign") ? "Your name can now be put on certificates." : "Your name was taken off every template.");

export const orgAction: Action = async (_p, fd) =>
  run((u) => updateOrg(u, org(fd), { name: str(fd, "name"), kind: str(fd, "kind"), description: str(fd, "description"), website: str(fd, "website") }));

export const logoAction: Action = async (_p, fd) => {
  const remove = checked(fd, "remove");
  const file = fd.get("logo");
  if (!remove && !(file instanceof File && file.size)) return { error: "Pick an image file first." };
  return run((u) => setLogo(u, org(fd), remove ? null : (file as File)), remove ? "Logo removed." : "Logo saved.");
};

export const domainAction: Action = async (_p, fd) =>
  run((u) => setDomain(u, org(fd), str(fd, "domain")), str(fd, "domain").trim() ? "Saved. Add the DNS record below, then check." : "Domain removed.");

export const checkDomainAction: Action = async (_p, fd) => {
  let found = false;
  const r = await run(async (u) => { found = await checkDomain(u, org(fd)); });
  return r.error ? r : found ? { ok: "Verified. Certificates issued from now on show this domain." } : { error: "The DNS record was not found yet. DNS changes can take up to an hour." };
};

export const rotateKeyAction: Action = async (_p, fd) => run((u) => rotateKey(u, org(fd)), "New key made. Old certificates still verify.");
export const revokeKeyAction: Action = async (_p, fd) => run((u) => revokeKey(u, org(fd), int(fd, "key"), str(fd, "reason")), "Key revoked.");
export const closeAction: Action = async (_p, fd) =>
  run((u) => setClosed(u, org(fd), str(fd, "closed") === "1"), str(fd, "closed") === "1" ? "Closed. It can no longer issue." : "Reopened.");

export const deleteOrgAction: Action = async (_p, fd) => {
  const r = await run((u) => deleteOrg(u, org(fd)));
  if (r.error) return r;
  redirect("/me");
};
