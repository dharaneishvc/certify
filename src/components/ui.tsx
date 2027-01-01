import Link from "next/link";
import type { ReactNode } from "react";
import { fmtId } from "@/lib/crypto";
import type { State } from "@/lib/types";
import { site } from "@/server/site";

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-lg border border-dashed border-line p-6 text-center text-sm text-muted">{children}</p>;
}

export function Crumbs({ items }: { items: { href?: string; label: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-3 text-sm text-muted">
      <ol className="flex flex-wrap items-center gap-1">
        {items.map((it, i) => (
          <li key={i} className="flex items-center gap-1">
            {i > 0 && <span aria-hidden>/</span>}
            {it.href ? <Link href={it.href} className="hover:underline">{it.label}</Link> : <span aria-current="page">{it.label}</span>}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function Title({ children, sub, actions }: { children: ReactNode; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight break-words sm:text-3xl">{children}</h1>
        {sub && <div className="mt-1 text-muted">{sub}</div>}
      </div>
      {actions && <div className="no-print flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Pager({ page, more, href }: { page: number; more: boolean; href: (page: number) => string }) {
  if (page === 1 && !more) return null;
  return (
    <nav className="mt-4 flex items-center justify-between" aria-label="Pages">
      {page > 1 ? <Link className="btn btn-sm" href={href(page - 1)}>← Previous</Link> : <span />}
      <span className="text-sm text-muted">Page {page}</span>
      {more ? <Link className="btn btn-sm" href={href(page + 1)}>Next →</Link> : <span />}
    </nav>
  );
}

const STATE: Record<State, { label: string; cls: string }> = {
  valid: { label: "Valid", cls: "border-ok text-ok" },
  expired: { label: "Expired", cls: "border-warn text-warn" },
  revoked: { label: "Revoked", cls: "border-bad text-bad" },
  invalid: { label: "Not valid", cls: "border-bad text-bad" },
};

export function StateBadge({ state }: { state: State }) {
  return <span className={`badge ${STATE[state].cls}`}>{STATE[state].label}</span>;
}

/** "1 certificate", "2 certificates". */
export const certificates = (n: number) => `${n} certificate${n === 1 ? "" : "s"}`;

export function CertId({ id }: { id: string }) {
  return <code className="whitespace-nowrap">{fmtId(id)}</code>;
}

export function fmtDate(d: Date | string | null | undefined) {
  if (!d) return "";
  const dateOnly = typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);
  return new Date(dateOnly ? `${d}T00:00:00Z` : d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: dateOnly ? "UTC" : site.timeZone });
}

export function fmtTime(d: Date | string) {
  return new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: site.timeZone });
}
