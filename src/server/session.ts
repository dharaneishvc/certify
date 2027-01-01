import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { randomToken, sha256 } from "@/lib/crypto";
import type { User } from "@/lib/types";
import { pool, row } from "./db";
import { sampleMode } from "./site";

const COOKIE = "certify_session"; // cookies ignore the port, so other apps on localhost must not use the same name
const DAYS = 14;

/** Sessions are rows: signing out deletes the row, so a copied cookie stops working too. */
export async function startSession(personId: number, via: User["via"]) {
  const token = randomToken();
  await pool().query(
    "insert into session (token_hash, person_id, via, expires_at, user_agent) values ($1, $2, $3, now() + make_interval(days => $4), $5)",
    [sha256(token), personId, via, DAYS, (await headers()).get("user-agent")?.slice(0, 200) ?? null],
  );
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: DAYS * 86400,
  });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await pool().query("delete from session where token_hash = $1", [sha256(token)]);
  jar.delete(COOKIE);
}

export async function currentTokenHash() {
  const token = (await cookies()).get(COOKIE)?.value;
  return token ? sha256(token) : null;
}

export const getUser = cache(async (): Promise<User | null> => {
  const hash = await currentTokenHash();
  if (!hash) return null;
  const u = await row<User>(
    `select p.id, p.name, e.email, p.platform_admin as "platformAdmin", s.via
       from session s join person p on p.id = s.person_id
       join person_email e on e.person_id = p.id and e.is_primary
      where s.token_hash = $1 and s.expires_at > now()`, [hash]);
  if (!u || (u.via === "sample" && !sampleMode())) return null;
  return u;
});

export async function requireUser(next = "/me"): Promise<User> {
  const u = await getUser();
  if (!u) redirect(`/login?next=${encodeURIComponent(next)}`);
  return u;
}

export async function requirePlatformAdmin(): Promise<User> {
  const u = await requireUser("/admin");
  if (!u.platformAdmin) notFound();
  return u;
}

/**
 * The visitor's address, for rate limits. TRUST_PROXY is the number of proxies in front of the app: each adds one entry at
 * the end of X-Forwarded-For, and anything before those can be typed by anyone. With 0 there is no address to trust,
 * so only the per-email and per-certificate limits apply.
 */
export async function clientIp() {
  const proxies = Number(process.env.TRUST_PROXY) || 0;
  const list = (await headers()).get("x-forwarded-for")?.split(",") ?? [];
  return proxies > 0 ? list.at(-proxies)?.trim() || null : null;
}
