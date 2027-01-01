import { one } from "@/lib/rules";
import { orgLogo } from "@/server/orgs";

/** Logos are stored as data URLs after a magic-byte check; served so they can never run as a page. */
export async function GET(_req: Request, { params }: RouteContext<"/o/[slug]/logo">) {
  const logo = await orgLogo(one((await params).slug, 60));
  const m = logo?.match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/);
  if (!m) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(m[2], "base64"), {
    headers: {
      "content-type": m[1], "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'",
      "cache-control": "public, no-cache",
    },
  });
}
