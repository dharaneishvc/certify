import { pool, row } from "@/server/db";
import type { User } from "@/lib/types";
import { loadSample } from "../db/sample.ts";

/** The sample, loaded fresh. */
export async function freshSample() {
  const c = await pool().connect();
  try { await loadSample(c); } finally { c.release(); }
}

export async function as(email: string): Promise<User> {
  const u = await row<User>(
    `select p.id, p.name, e.email, p.platform_admin as "platformAdmin", 'code' as via
       from person_email x join person p on p.id = x.person_id join person_email e on e.person_id = p.id and e.is_primary where x.email = $1`, [email]);
  if (!u) throw new Error(`No sample person ${email}`);
  return u;
}

export const orgId = async (slug: string) => (await row<{ id: number }>("select id from organisation where slug = $1", [slug]))!.id;
export const templateId = async (name: string) => (await row<{ id: number }>("select id from template where name = $1", [name]))!.id;
export const lastMail = async (to: string) => row<{ subject: string; body: string }>("select subject, body from email_outbox where to_email = $1 order by id desc limit 1", [to]);
