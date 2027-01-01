"use client";

import { unstable_rethrow } from "next/navigation";
import {
  createContext, startTransition, useActionState, useContext, useEffect, useEffectEvent, useRef, useState, type ComponentProps, type ReactNode,
} from "react";
import type { Result } from "@/lib/types";

export type Action = (prev: Result, fd: FormData) => Promise<Result>;

const Pending = createContext(false);

/**
 * A form that calls a server action and shows its message. What was typed stays when a save is refused or the
 * connection drops; React would otherwise reset the form, or show the error page.
 * version: what the form was opened with. It changes only after this form's own save, so if someone else saves
 * and the page refreshes meanwhile, the server can still tell that this form is the older one.
 */
export function ActionForm({
  action, children, className, confirm, resetOnOk, onOk, version,
}: {
  action: Action; children: ReactNode; className?: string; confirm?: string; resetOnOk?: boolean; onOk?: () => void; version?: string;
}) {
  const [state, dispatch, pending] = useActionState(async (prev: Result, fd: FormData): Promise<Result> => {
    try {
      return await action(prev, fd);
    } catch (e) {
      unstable_rethrow(e); // the redirect after a save
      return { error: "No answer from the server. Check your connection and try again. What you typed is still here." };
    }
  }, {});
  const [opened, setOpened] = useState({ version, state });
  if (state.ok && state !== opened.state) setOpened({ version, state });

  const form = useRef<HTMLFormElement>(null);
  const saved = useEffectEvent(() => {
    if (resetOnOk) form.current?.reset();
    onOk?.();
  });
  useEffect(() => { if (state.ok) saved(); }, [state]);

  return (
    <form
      ref={form}
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        if (confirm && !window.confirm(confirm)) return;
        const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        const fd = new FormData(e.currentTarget, submitter);
        startTransition(() => dispatch(fd));
      }}
    >
      {version !== undefined && <input type="hidden" name="version" value={opened.version} />}
      <Pending.Provider value={pending}>
        {children}
        <Message state={state} />
      </Pending.Provider>
    </form>
  );
}

function Message({ state }: { state: Result }) {
  if (state.error) return <p role="alert" className="alert alert-bad mt-3 basis-full">{state.error}</p>;
  if (!state.ok) return null;
  return (
    <div role="status" className="mt-3 basis-full space-y-1">
      <p className="alert alert-ok">{state.ok}</p>
      {state.warnings?.map((w) => <p key={w} className="alert alert-warn">{w}</p>)}
    </div>
  );
}

export function Submit({ className = "btn btn-primary", ...button }: ComponentProps<"button">) {
  const pending = useContext(Pending);
  return <button {...button} type="submit" className={className} disabled={pending} aria-busy={pending} />;
}

const Hidden = ({ values }: { values: Record<string, string | number> }) => Object.entries(values).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />);

/** One button that runs an action, with hidden values. */
export function ActionButton({
  action, values = {}, children, className = "btn", confirm,
}: {
  action: Action; values?: Record<string, string | number>; children: ReactNode; className?: string; confirm?: string;
}) {
  return (
    <ActionForm action={action} confirm={confirm} className="inline-flex flex-wrap items-start">
      <Hidden values={values} />
      <Submit className={className}>{children}</Submit>
    </ActionForm>
  );
}

/** Asks for the reason before revoking one certificate or everything from a file. */
export function RevokeForm({ action, values, confirm }: { action: Action; values: Record<string, string | number>; confirm: string }) {
  return (
    <ActionForm action={action} confirm={confirm} className="mt-2 space-y-2">
      <Hidden values={values} />
      <label className="block space-y-1"><span className="label">Reason (shown to everyone)</span><input name="reason" className="input" required maxLength={300} /></label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="notify" defaultChecked /> Tell the recipient by email</label>
      <Submit className="btn btn-danger">Revoke</Submit>
    </ActionForm>
  );
}
