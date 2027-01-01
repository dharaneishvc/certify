import Link from "next/link";
import { Crumbs } from "@/components/ui";
import { ROLE_LABEL } from "@/lib/types";
import { site } from "@/server/site";
import { manage } from "./load";
import { Tabs } from "./tabs";

export default async function ManageLayout({ children, params }: LayoutProps<"/manage/[slug]">) {
  const { org, role, up, status } = await manage((await params).slug);
  const base = `/manage/${org.slug}`;
  const top = up.findLastIndex((o) => o.role); // above this level the person can open only the public page
  const tabs = [
    { href: base, label: "Certificates" },
    ...(role !== "viewer" ? [{ href: `${base}/issue`, label: "Issue" }, { href: `${base}/templates`, label: "Templates" }] : []),
    { href: `${base}/members`, label: "Members" },
    ...(role === "admin" ? [{ href: `${base}/settings`, label: "Settings" }, { href: `${base}/log`, label: "Log" }] : []),
  ];
  return (
    <div>
      <Crumbs items={[{ href: "/me", label: "My certificates" }, ...up.map((o, n) => ({ href: n === 0 ? undefined : `/${n <= top ? "manage" : "o"}/${o.slug}`, label: o.name })).reverse()]} />
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{org.name}</h1>
        <span className="text-sm text-muted">You: {ROLE_LABEL[role]} · <Link href={`/o/${org.slug}`}>Public page</Link></span>
      </div>
      {status === "suspended" && (
        <p role="alert" className="alert alert-bad mb-3">
          The platform suspended {org.status === "suspended" ? "this organisation" : "an organisation above this one"}, so it cannot issue.
          {org.status_note && <> Reason: {org.status_note}</>} Questions? <a href={`mailto:${site.contact}`}>{site.contact}</a>
        </p>
      )}
      {status === "closed" && <p className="alert alert-warn mb-3">{org.status === "closed" ? "This organisation is closed" : "An organisation above this one is closed"}, so it cannot issue. What it issued still verifies.</p>}
      <Tabs tabs={tabs} />
      <div className="mt-5">{children}</div>
    </div>
  );
}
