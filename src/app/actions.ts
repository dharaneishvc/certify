"use server";

import { redirect } from "next/navigation";
import type { Action } from "@/components/form";
import { checked, fieldValues, int, run, str } from "@/server/act";
import { retryMail, suspend } from "@/server/admin";
import { addEmail, requestCode } from "@/server/auth";
import { checkEmail, correct, NO_MAIL, resend, revoke } from "@/server/credentials";
import { messageOf } from "@/server/errors";
import { deleteAccount, endOtherSessions, makePrimary, removeEmail, saveProfile, setVisibility } from "@/server/holder";
import { answerInvite, createOrg, removeMember } from "@/server/orgs";
import { clientIp, currentTokenHash, endSession, getUser } from "@/server/session";

// Holder

export const visibilityAction: Action = async (_p, fd) =>
  run((u) => setVisibility(u, str(fd, "id"), str(fd, "visibility")), "Saved. Who can see it is changed.");

export const profileAction: Action = async (_p, fd) =>
  run((u) => saveProfile(u, { name: str(fd, "name"), handle: str(fd, "handle"), headline: str(fd, "headline"), profile_public: checked(fd, "profile_public") }));

export const emailCodeAction: Action = async (_p, fd) =>
  run(async (u) => {
    const { email, shown } = await requestCode(str(fd, "email"), await clientIp(), u.id);
    return shown ? `Sample site: the code is ${shown}.` : `We sent a code to ${email}.`;
  });

export const addEmailAction: Action = async (_p, fd) =>
  run((u) => addEmail(u, str(fd, "email"), str(fd, "code")), "Email added. Certificates sent to it now show here.");

export const primaryEmailAction: Action = async (_p, fd) => run((u) => makePrimary(u, str(fd, "email")), "This is now your main email.");
export const removeEmailAction: Action = async (_p, fd) => run((u) => removeEmail(u, str(fd, "email")), "Email removed.");
export const otherSessionsAction: Action = async () => run(async (u) => endOtherSessions(u, await currentTokenHash()), "Signed out on every other device.");

export const deleteAccountAction: Action = async (_p, fd) => {
  const user = await getUser();
  if (!user) return { error: "You are signed out." };
  if (str(fd, "confirm").trim().toLowerCase() !== user.email) return { error: `Type ${user.email} to confirm.` };
  try {
    await deleteAccount(user);
  } catch (e) {
    return { error: messageOf(e) };
  }
  await endSession();
  redirect("/?deleted=1");
};

export const inviteAnswerAction: Action = async (_p, fd) =>
  run((u) => answerInvite(u, int(fd, "org"), str(fd, "accept") === "1"), str(fd, "accept") === "1" ? "Joined." : "Declined.");

/** Afterwards the organisation's pages are closed to this person, so they go back to their own. */
export const leaveAction: Action = async (_p, fd) => {
  const r = await run((u) => removeMember(u, int(fd, "org"), u.id));
  if (r.error) return r;
  redirect("/me");
};

export const newOrgAction: Action = async (_p, fd) => {
  let slug = "";
  const r = await run(async (u) => {
    slug = (await createOrg(u, { name: str(fd, "name"), slug: str(fd, "slug"), kind: str(fd, "kind"), parentId: int(fd, "parent") || null,
      description: str(fd, "description"), website: str(fd, "website") })).slug;
  });
  if (r.error) return r;
  redirect(`/manage/${slug}`);
};

// Certificates

export const checkEmailAction: Action = async (_p, fd) => {
  try {
    const same = await checkEmail(str(fd, "id"), str(fd, "email"), await clientIp());
    return same ? { ok: "Yes: this certificate was sent to that email." } : { error: "No: this certificate was not sent to that email." };
  } catch (e) {
    return { error: messageOf(e) };
  }
};

export const revokeAction: Action = async (_p, fd) =>
  run(async (u) => {
    const notify = checked(fd, "notify");
    const mailed = await revoke(u, str(fd, "id"), str(fd, "reason"), notify);
    return `Revoked. The certificate's page now says so.${notify && !mailed ? NO_MAIL : ""}`;
  });

export const resendAction: Action = async (_p, fd) => run((u) => resend(u, str(fd, "id")), "Sent again.");

export const correctAction: Action = async (_p, fd) => {
  let id = "";
  const r = await run(async (u) => {
    id = await correct(u, str(fd, "id"), { name: str(fd, "name"), email: str(fd, "email"), values: fieldValues(fd) }, str(fd, "reason"), checked(fd, "notify"));
  });
  if (r.error) return r;
  redirect(`/c/${id}?corrected=1`);
};

// Platform

export const suspendAction: Action = async (_p, fd) =>
  run((u) => suspend(u, int(fd, "org"), str(fd, "on") === "1", str(fd, "note")), str(fd, "on") === "1" ? "Suspended." : "Restored.");

export const retryMailAction: Action = async () => run(async (u) => `Trying ${await retryMail(u)} again now.`);
