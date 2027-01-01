import Link from "next/link";
import { site } from "@/server/site";

export default async function Home({ searchParams }: PageProps<"/">) {
  const sp = await searchParams;
  return (
    <div className="mx-auto max-w-3xl space-y-8">
      {sp.deleted && <p role="status" className="alert alert-ok">Your account is deleted. Certificates sent to you still verify.</p>}
      <section className="text-center">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Certificates anyone can check</h1>
        <p className="mt-2 text-muted">{site.description}</p>
        <form action="/verify" className="mx-auto mt-6 flex max-w-md gap-2">
          <label htmlFor="verify-id" className="sr-only">Certificate ID</label>
          <input id="verify-id" name="id" className="input" placeholder="Certificate ID, like abcd-efgh-jkmn" required autoComplete="off" />
          <button className="btn btn-primary shrink-0">Verify</button>
        </form>
      </section>
      <section className="grid gap-4 sm:grid-cols-3">
        <div className="card"><h2 className="font-semibold">Issue</h2><p className="text-sm text-muted">Any company, college, club or event makes templates and issues one certificate or a whole CSV at once.</p></div>
        <div className="card"><h2 className="font-semibold">Keep</h2><p className="text-sm text-muted">People sign in with the email it was sent to. Every certificate they got, from anyone, is in one place.</p></div>
        <div className="card"><h2 className="font-semibold">Verify</h2><p className="text-sm text-muted">Scan the QR code or type the ID. Each certificate is digitally signed, so a changed one shows as not valid.</p></div>
      </section>
      <p className="text-center">
        <Link href="/orgs/new" className="btn btn-primary">Start issuing for your organisation</Link>{" "}
        <Link href="/me" className="btn">See my certificates</Link>
      </p>
    </div>
  );
}
