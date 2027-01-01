import type { Metadata } from "next";
import { ActionForm, Submit } from "@/components/form";
import { Title } from "@/components/ui";
import { one, safeNext } from "@/lib/rules";
import { rows } from "@/server/db";
import { getUser } from "@/server/session";
import { sampleMode, site, ssoEnabled } from "@/server/site";
import { viewAs } from "./actions";
import { CodeLogin } from "./code-login";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Sign in" };

const errors: Record<string, string> = {
  failed: "Sign-in did not finish. Please try again.",
  expired: "The sign-in took too long. Please try again.",
  noemail: "Your account did not give a verified email. Sign in with an email code instead.",
};

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const next = safeNext(one(sp.next));
  const error = sp.error ? errors[one(sp.error)] ?? errors.failed : null;
  const user = await getUser();
  if (user && !sampleMode()) redirect(next);
  const people = sampleMode()
    ? await rows<{ id: number; name: string; email: string; about: string }>(
      `select p.id, p.name, e.email,
              concat_ws(', ', case when p.platform_admin then 'platform admin' end,
                (select string_agg(m.role || ' of ' || o.name, ', ' order by o.id) from membership m join organisation o on o.id = m.org_id where m.person_id = p.id),
                (select count(*) || ' certificates' from credential c join person_email x on x.email = c.recipient_email where x.person_id = p.id having count(*) > 0)) as about
         from person p join person_email e on e.person_id = p.id and e.is_primary order by p.id`)
    : [];

  return (
    <div className="mx-auto max-w-md">
      <Title sub={`Sign in to see your certificates, or to issue them for your organisation. No password: ${site.shortName} emails you a code.`}>Sign in</Title>
      {error && <p role="alert" className="alert alert-bad mb-4">{error}</p>}
      <section className="card">
        <CodeLogin next={next} />
        {ssoEnabled() && (
          <>
            <p className="my-3 text-center text-sm text-muted">or</p>
            <a href={`/auth/sso?next=${encodeURIComponent(next)}`} className="btn w-full">Sign in with your work account</a>
          </>
        )}
      </section>
      {sampleMode() && (
        <section className="card mt-4">
          <h2 className="font-semibold">Sample site: view as</h2>
          <p className="mb-3 text-sm text-muted">Skip the code and see what each sample person can do.</p>
          <ul className="divide-y divide-line">
            {people.map((p) => (
              <li key={p.id} className="py-2">
                <ActionForm action={viewAs} className="flex items-center justify-between gap-2">
                  <input type="hidden" name="person" value={p.id} />
                  <input type="hidden" name="next" value={next} />
                  <span className="min-w-0 text-sm">
                    <b>{p.name}</b> <span className="break-all text-muted">{p.email}</span>
                    {p.about && <span className="block text-xs text-muted">{p.about}</span>}
                  </span>
                  <Submit className={`btn btn-sm shrink-0 ${user?.id === p.id ? "" : "btn-primary"}`}>{user?.id === p.id ? "Current" : "View as"}</Submit>
                </ActionForm>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
