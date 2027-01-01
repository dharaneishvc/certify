import { notFound } from "next/navigation";
import { cache } from "react";
import { one } from "@/lib/rules";
import type { Role } from "@/lib/types";
import { pool } from "@/server/db";
import { atLeast, bestRole, chain, chainStatus, getOrg } from "@/server/orgs";
import { requireUser } from "@/server/session";

/** Every manage page calls this: the layout is not a security boundary. Not a member: 404, so names are not given away. */
export const manage = cache(async (rawSlug: string, min: Role = "viewer") => {
  const slug = one(rawSlug, 60);
  const user = await requireUser(`/manage/${slug}`);
  const org = await getOrg(slug);
  if (!org) notFound();
  const up = await chain(org.id, pool(), user.id);
  const role = bestRole(up);
  if (!role || !atLeast(role, min)) notFound();
  return { user, org, role, up, status: chainStatus(up) };
});
