import { access, certUrl, check, getCredential } from "@/server/credentials";

const CORS = { "access-control-allow-origin": "*", "cache-control": "no-store" };

/** For other systems: the state, and the signed document unless the holder made it private. Not signed in, so no salt. */
export async function GET(_req: Request, { params }: RouteContext<"/api/verify/[id]">) {
  const c = await getCredential((await params).id);
  if (!c) return Response.json({ found: false }, { status: 404, headers: CORS });
  const { state, why } = check(c);
  const { details } = await access(c, null);
  return Response.json({
    found: true, id: c.id, state, why, url: certUrl(c.id),
    revoked: c.revoked_at ? { on: c.revoked_at, reason: c.revoked_reason, replacedBy: c.replaced_by } : null,
    issuer: { name: c.org_name, slug: c.org_slug },
    ...(details ? { document: c.payload, signature: c.signature, publicKey: c.public_key.toString("base64url") } : {}),
  }, { headers: CORS });
}
