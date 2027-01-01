import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { safeNext } from "@/lib/rules";
import { link, ssoEnabled } from "@/server/site";
import { oidc, signState, ssoConfig } from "@/server/sso";

/** Starts SSO: PKCE and state are kept in a short signed cookie. */
export async function GET(req: NextRequest) {
  if (!ssoEnabled()) return NextResponse.redirect(link("/login"));
  try {
    const config = await ssoConfig();
    const verifier = oidc.randomPKCECodeVerifier();
    const state = oidc.randomState();
    const next = safeNext(req.nextUrl.searchParams.get("next"));
    (await cookies()).set("sso", await signState({ verifier, state, next }), {
      httpOnly: true, sameSite: "lax", secure: link("").startsWith("https:"), path: "/auth", maxAge: 600,
    });
    const url = oidc.buildAuthorizationUrl(config, {
      redirect_uri: link("/auth/callback"),
      scope: "openid email profile",
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      code_challenge_method: "S256",
      state,
    });
    return NextResponse.redirect(url.href);
  } catch (e) {
    console.error("SSO start failed", e);
    return NextResponse.redirect(link("/login?error=failed"));
  }
}
