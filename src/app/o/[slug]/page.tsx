import type { Metadata } from "next";
import { page } from "@/server/site";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Crumbs, fmtDate, Title } from "@/components/ui";
import { one, tidy } from "@/lib/rules";
import { pool } from "@/server/db";
import { bestRole, chain, chainStatus, children, getOrg, keys, verifiedDomain } from "@/server/orgs";
import { getUser } from "@/server/session";

const load = cache((slug: string) => getOrg(slug));

export async function generateMetadata({ params }: PageProps<"/o/[slug]">): Promise<Metadata> {
  const o = await load(one((await params).slug, 60));
  return o ? page(o.name, tidy(o.description, 200) || `Certificates issued by ${o.name}.`) : { title: "Not found" };
}

export default async function OrgPage({ params }: PageProps<"/o/[slug]">) {
  const o = await load(one((await params).slug, 60));
  if (!o) notFound();
  const user = await getUser();
  const [up, subs, keyList] = await Promise.all([chain(o.id, pool(), user?.id), children(o.id), keys(o.id)]);
  const domain = verifiedDomain(up);
  const status = chainStatus(up);
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {up.length > 1 && <Crumbs items={[...up].reverse().map((x) => ({ href: x.id === o.id ? undefined : `/o/${x.slug}`, label: x.name }))} />}
      <Title
        sub={<>{o.kind}{o.website && <> · <a href={o.website} rel="nofollow noopener noreferrer" target="_blank">{o.website.replace(/^https?:\/\//, "")}</a></>}</>}
        actions={bestRole(up) && <Link href={`/manage/${o.slug}`} className="btn btn-primary">Manage</Link>}
      >
        <span className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- uploaded logo */}
          {o.has_logo && <img src={`/o/${o.slug}/logo`} alt="" className="size-12 rounded object-contain" />}
          {o.name}
        </span>
      </Title>
      {status !== "active" && (
        <p className="alert alert-warn">{status === "closed" ? "This organisation has closed." : "The platform has suspended this organisation."} Certificates it issued still verify.</p>
      )}
      {domain ? (
        <p className="alert alert-ok">
          ✓ {domain.own ? "Proved it owns" : `Part of ${domain.of}, which proved it owns`} <b>{domain.domain}</b>
          {domain.own && <> (last checked {fmtDate(o.domain_checked_at)})</>}.
        </p>
      ) : <p className="text-sm text-muted">This organisation has not proved it owns a web domain, so check its name carefully.</p>}
      {o.description && <p className="whitespace-pre-line">{o.description}</p>}
      {subs.length > 0 && (
        <section>
          <h2 className="mb-2 font-semibold">Within {o.name}</h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {subs.map((s) => <li key={s.id} className="card"><Link href={`/o/${s.slug}`}>{s.name}</Link> <span className="text-sm text-muted">{s.kind}</span></li>)}
          </ul>
        </section>
      )}
      <details className="card text-sm">
        <summary className="cursor-pointer font-semibold">Signing keys</summary>
        <p className="my-2 text-muted">To check a downloaded certificate file without this site: its publicKey must be one of these, and not a revoked one.</p>
        <ul className="space-y-1">{keyList.map((k) => <li key={k.id}><code className="break-all">{k.public_key.toString("base64url")}</code> <span className="text-muted">#{k.id}, {k.status}</span></li>)}</ul>
      </details>
    </div>
  );
}
