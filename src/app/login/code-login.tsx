"use client";

import { useState } from "react";
import { ActionForm, Submit } from "@/components/form";
import { sendCode, verifyCode } from "./actions";

/** Email, then the 6-digit code. The code step stays open, so a new code can be asked for. */
export function CodeLogin({ next }: { next: string }) {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  return (
    <div className="space-y-4">
      <ActionForm action={sendCode} onOk={() => setSent(true)} className="space-y-3">
        <label className="block">
          <span className="label">Email</span>
          <input className="input" name="email" type="email" required autoComplete="email" inputMode="email" value={email}
            onChange={(e) => { setEmail(e.target.value); setSent(false); }} />
        </label>
        <Submit className={sent ? "btn w-full" : "btn btn-primary w-full"}>{sent ? "Send a new code" : "Send code"}</Submit>
      </ActionForm>
      {sent && (
        <ActionForm action={verifyCode} className="space-y-3">
          <input type="hidden" name="email" value={email} />
          <input type="hidden" name="next" value={next} />
          <label className="block">
            <span className="label">6-digit code</span>
            <input className="input text-center text-lg tracking-[0.4em]" name="code" required autoComplete="one-time-code" inputMode="numeric"
              pattern="\s*\d{3}\s*\d{3}\s*" maxLength={8} autoFocus />
          </label>
          <Submit className="btn btn-primary w-full">Sign in</Submit>
        </ActionForm>
      )}
    </div>
  );
}
