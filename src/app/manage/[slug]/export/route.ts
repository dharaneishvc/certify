import { idNo, one } from "@/lib/rules";
import { exportCredentials } from "@/server/credentials";
import { getOrg, roleIn, atLeast } from "@/server/orgs";
import { getUser } from "@/server/session";

export async function GET(req: Request, { params }: RouteContext<"/manage/[slug]/export">) {
  const user = await getUser();
  if (!user) return new Response("Sign in first.", { status: 401 });
  const org = await getOrg(one((await params).slug, 60));
  if (!org || !atLeast(await roleIn(user.id, org.id), "viewer")) return new Response("Not found", { status: 404 });
  const sp = new URL(req.url).searchParams;
  const csv = await exportCredentials(user, org.id, { q: one(sp.get("q")), template: idNo(sp.get("template")), state: one(sp.get("state")), batch: one(sp.get("batch")) });
  return new Response(`\uFEFF${csv}`, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${org.slug}-certificates.csv"`,
      "cache-control": "private, no-store",
    },
  });
}
