"use client";

import { useState } from "react";
import { ActionForm, Submit } from "@/components/form";
import { addEmailAction, emailCodeAction } from "../../actions";

/** Get a code at the new email, then type it. The first step stays open, so a new code can be asked for. */
export function AddEmail() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  return (
    <div className="space-y-2">
      <ActionForm action={emailCodeAction} className="flex flex-wrap items-end gap-2" onOk={() => setSent(true)}>
        <label className="min-w-0 flex-1 space-y-1">
          <span className="label">Add another email</span>
          <input name="email" type="email" className="input" required value={email} onChange={(e) => { setEmail(e.target.value); setSent(false); }} />
        </label>
        <Submit className="btn">{sent ? "Send a new code" : "Send code"}</Submit>
      </ActionForm>
      {sent && (
        <ActionForm action={addEmailAction} className="flex flex-wrap items-end gap-2" onOk={() => { setEmail(""); setSent(false); }}>
          <input type="hidden" name="email" value={email} />
          <label className="space-y-1">
            <span className="label">Code from that email</span>
            <input name="code" className="input w-40" inputMode="numeric" autoComplete="one-time-code" required maxLength={8} autoFocus />
          </label>
          <Submit>Add email</Submit>
        </ActionForm>
      )}
    </div>
  );
}
