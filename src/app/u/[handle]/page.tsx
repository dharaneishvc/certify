import type { Metadata } from "next";
import { page } from "@/server/site";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Empty, fmtDate, StateBadge, Title } from "@/components/ui";
import { one } from "@/lib/rules";
import { profile } from "@/server/holder";

const load = cache((handle: string) => profile(handle));

export async function generateMetadata({ params }: PageProps<"/u/[handle]">): Promise<Metadata> {
  const p = await load(one((await params).handle, 40));
  return p ? page(p.name, p.headline ?? `Certificates of ${p.name}.`) : { title: "Not found" };
}

export default async function ProfilePage({ params }: PageProps<"/u/[handle]">) {
  const p = await load(one((await params).handle, 40));
  if (!p) notFound();
  return (
    <div className="mx-auto max-w-3xl">
      <Title sub={p.headline}>{p.name}</Title>
      {p.list.length === 0 ? <Empty>No certificates shown yet.</Empty> : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {p.list.map((c) => (
            <li key={c.id} className="card">
              <Link href={`/c/${c.id}`} className="font-semibold">{c.title}</Link>
              <p className="text-sm text-muted"><Link href={`/o/${c.org_slug}`}>{c.org_name}</Link> · {fmtDate(c.issued_on)}</p>
              {c.state === "expired" && <StateBadge state="expired" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
