import { jwtVerify, SignJWT } from "jose";
import * as oidc from "openid-client";
import { cleanEmail, isEmail } from "@/lib/rules";

// Platform sign-in through OpenID Connect: Microsoft Entra ID, Google, Keycloak and others.
let config: Promise<oidc.Configuration> | undefined;

export function ssoConfig() {
  config ??= oidc.discovery(new URL(process.env.SSO_ISSUER!), process.env.SSO_CLIENT_ID!, process.env.SSO_CLIENT_SECRET);
  config.catch(() => (config = undefined)); // try again on the next sign-in
  return config;
}

/**
 * The email the provider vouches for, or null. An unverified one could belong to someone else. Microsoft Entra never says
 * "verified", but there only the company's own admins set the address, so its email or sign-in name counts.
 */
export function emailFrom(claims: Record<string, unknown>) {
  const entra = String(claims.iss).startsWith("https://login.microsoftonline.com/");
  const email = cleanEmail(String((entra ? claims.email ?? claims.preferred_username : claims.email_verified === true && claims.email) || ""));
  return isEmail(email) ? email : null;
}

const key = () => new TextEncoder().encode(process.env.AUTH_SECRET);

/** The PKCE verifier, state and return address, kept in a short signed cookie during the SSO round trip. */
export async function signState(data: Record<string, string>) {
  return new SignJWT(data).setProtectedHeader({ alg: "HS256" }).setExpirationTime("10m").sign(key());
}

export async function readState<T>(token: string | undefined): Promise<T | null> {
  if (!token) return null;
  try {
    return (await jwtVerify(token, key())).payload as T;
  } catch {
    return null;
  }
}

export { oidc };
