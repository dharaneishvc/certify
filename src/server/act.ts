import { revalidatePath } from "next/cache";
import { after } from "next/server";
import type { Result, User } from "@/lib/types";
import { messageOf } from "./errors";
import { flushOutbox } from "./mail";
import { getUser } from "./session";

/**
 * Every save goes through here: checks someone is signed in, runs the service (which checks their role),
 * refreshes pages, sends any queued email after the answer, and turns any error into a message for the form.
 */
export async function run(fn: (user: User) => Promise<string | string[] | void>, ok = "Saved."): Promise<Result> {
  const user = await getUser();
  if (!user) return { error: "You are signed out. Sign in again; your typing is still on this page." };
  try {
    const out = await fn(user);
    revalidatePath("/", "layout");
    after(flushOutbox);
    return Array.isArray(out) ? { ok, warnings: out } : { ok: typeof out === "string" ? out : ok };
  } catch (e) {
    return { error: messageOf(e) };
  }
}

/** Text from a form. Postgres cannot hold a NUL, and no real form sends one. */
export function str(fd: FormData, name: string) {
  const v = fd.get(name);
  return typeof v === "string" ? v.replaceAll("\0", "") : "";
}

export function int(fd: FormData, name: string) {
  const n = Number(str(fd, name));
  return Number.isSafeInteger(n) ? n : 0;
}

export function checked(fd: FormData, name: string) {
  return fd.get(name) === "on" || fd.get(name) === "true";
}

/** A certificate's field values, sent as f_<key>. */
export function fieldValues(fd: FormData) {
  const v: Record<string, string> = {};
  for (const [k, x] of fd) if (k.startsWith("f_") && typeof x === "string") v[k.slice(2)] = x;
  return v;
}
