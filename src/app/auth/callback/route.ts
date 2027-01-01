import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { findOrCreatePerson } from "@/server/auth";
import { tx } from "@/server/db";
import { startSession } from "@/server/session";
import { link } from "@/server/site";
import { emailFrom, oidc, readState, ssoConfig } from "@/server/sso";

/** SSO comes back here. The verified email finds the account, or makes one, like an email code would. */
export async function GET(req: NextRequest) {
  const jar = await cookies();
  const saved = await readState<{ verifier: string; state: string; next: string }>(jar.get("sso")?.value);
  jar.delete({ name: "sso", path: "/auth" });
  if (!saved) return NextResponse.redirect(link("/login?error=expired"));
  let claims: oidc.IDToken | undefined;
  try {
    const config = await ssoConfig();
    const current = new URL(link(req.nextUrl.pathname + req.nextUrl.search));
    const tokens = await oidc.authorizationCodeGrant(config, current, { pkceCodeVerifier: saved.verifier, expectedState: saved.state });
    claims = tokens.claims();
    if (!claims) throw new Error("No ID token");
  } catch (e) {
    console.error("SSO callback failed", e);
    return NextResponse.redirect(link("/login?error=failed"));
  }
  const email = emailFrom(claims);
  if (!email) return NextResponse.redirect(link("/login?error=noemail"));
  const name = typeof claims.name === "string" ? claims.name : null;
  const { personId, created } = await tx((c) => findOrCreatePerson(c, email, name));
  await startSession(personId, "sso");
  return NextResponse.redirect(link(created ? "/me?welcome=1" : saved.next));
}
