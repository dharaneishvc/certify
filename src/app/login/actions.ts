"use server";

import { redirect } from "next/navigation";
import { safeNext } from "@/lib/rules";
import type { Result } from "@/lib/types";
import { int, str } from "@/server/act";
import { requestCode, signInWithCode } from "@/server/auth";
import { row } from "@/server/db";
import { messageOf } from "@/server/errors";
import { clientIp, endSession, startSession } from "@/server/session";
import { sampleMode } from "@/server/site";

export async function sendCode(_prev: Result, fd: FormData): Promise<Result> {
  try {
    const { email, shown } = await requestCode(str(fd, "email"), await clientIp());
    return { ok: shown ? `Sample site: your code is ${shown}. (A real site emails it to ${email}.)` : `We sent a 6-digit code to ${email}. It works for 10 minutes.` };
  } catch (e) {
    return { error: messageOf(e) };
  }
}

export async function verifyCode(_prev: Result, fd: FormData): Promise<Result> {
  let r: Awaited<ReturnType<typeof signInWithCode>>;
  try {
    r = await signInWithCode(str(fd, "email"), str(fd, "code"));
  } catch (e) {
    return { error: messageOf(e) };
  }
  if ("error" in r) return { error: r.error };
  await startSession(r.personId, "code");
  redirect(r.created ? "/me?welcome=1" : safeNext(str(fd, "next")));
}

/** The sample site's "view as" picker. Refused on a real site. */
export async function viewAs(_prev: Result, fd: FormData): Promise<Result> {
  if (!sampleMode()) return { error: "Sign in with your email." };
  const p = await row<{ id: number }>("select id from person where id = $1", [int(fd, "person")]);
  if (!p) return { error: "This person is not there now." };
  await startSession(p.id, "sample");
  redirect(safeNext(str(fd, "next")));
}

export async function logout() {
  await endSession();
  redirect("/");
}
