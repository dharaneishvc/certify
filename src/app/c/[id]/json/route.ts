import { access, documentFile, getCredential } from "@/server/credentials";
import { getUser } from "@/server/session";

export async function GET(_req: Request, { params }: RouteContext<"/c/[id]/json">) {
  const c = await getCredential((await params).id);
  if (!c) return new Response("Not found", { status: 404 });
  const a = await access(c, await getUser());
  if (!a.details) return new Response("The holder keeps this certificate private.", { status: 403 });
  return new Response(JSON.stringify(documentFile(c, a.holder), null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="certificate-${c.id}.json"`,
      "cache-control": "private, no-store",
    },
  });
}
