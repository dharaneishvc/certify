"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import type { BulkReport } from "@/server/credentials";
import { bulkAction } from "@/app/manage/actions";

const MAX_BYTES = 2_000_000;

async function readText(file: File) {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes); // Excel's "CSV" on Windows
  }
}

/** Pick a file, check it (nothing is issued), then issue. A file with any error issues nothing. */
export function Bulk({ orgId, templateId, header, slug }: { orgId: number; templateId: number; header: string; slug: string }) {
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const [notify, setNotify] = useState(true);
  const [again, setAgain] = useState(false);
  const [report, setReport] = useState<BulkReport | { error: string } | null>(null);
  const [pending, start] = useTransition();

  const run = (commit: boolean) => start(async () => {
    try {
      const fd = new FormData();
      for (const [k, v] of Object.entries({ org: orgId, template: templateId, text, commit, notify, again })) fd.set(k, String(v));
      setReport(await bulkAction(fd));
    } catch {
      setReport({ error: "No answer from the server. Check your connection and try again." });
    }
  });
  const r = report && "rows" in report ? report : null;
  // The mark at the start makes Excel open and save it as UTF-8, so names in any language survive.
  const sample = `data:text/csv;charset=utf-8,${encodeURIComponent(`\uFEFF${header}\r\n`)}`;

  return (
    <div className="card space-y-3">
      <p className="text-sm">
        One line per person. The first line must be the column names: <code className="break-all">{header}</code>.{" "}
        <a href={sample} download="recipients.csv">Download an empty file with these columns</a>. Dates as YYYY-MM-DD; up to 500 lines.
      </p>
      <label className="block space-y-1">
        <span className="label">CSV file</span>
        <input type="file" accept=".csv,text/csv" className="input" onChange={async (e) => {
          const f = e.target.files?.[0];
          setReport(null);
          if (!f) return;
          if (f.size > MAX_BYTES) { setText(""); setReport({ error: "The file is over 2 MB. Split it." }); return; }
          setName(f.name);
          setText(await readText(f));
        }} />
      </label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> Email each person their certificate</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={again} onChange={(e) => { setAgain(e.target.checked); setReport(null); }} /> Issue again to people who already have it</label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" disabled={!text || pending} onClick={() => run(false)}>Check {name}</button>
        <button type="button" className="btn btn-primary" disabled={!r || r.saved || r.errors.length > 0 || r.issued === 0 || pending}
          onClick={() => run(true)}>{r && !r.saved && !r.errors.length ? `Sign and issue ${r.issued}` : "Sign and issue"}</button>
      </div>
      <div aria-live="polite" className="space-y-1">
        {pending && <p className="text-sm text-muted">Working…</p>}
        {report && "error" in report && <p role="alert" className="alert alert-bad">{report.error}</p>}
        {r && (
          r.saved ? (
            <p className="alert alert-ok">Issued {r.issued}{r.skipped > 0 && `, skipped ${r.skipped}`}. <Link href={`/manage/${slug}?batch=${r.batch}`}>See them, or undo</Link>.</p>
          ) : r.errors.length ? (
            <div className="alert alert-bad"><p><b>Nothing was issued. Fix these lines and check again:</b></p><ul className="list-disc pl-5">{r.errors.slice(0, 50).map((e) => <li key={e}>{e}</li>)}</ul>{r.errors.length > 50 && <p>…and {r.errors.length - 50} more.</p>}</div>
          ) : (
            <p className="alert alert-ok">All {r.rows} lines are fine: {r.issued} to issue{r.skipped > 0 && `, ${r.skipped} skipped`}. Nothing is issued until you press Sign and issue.</p>
          )
        )}
        {r?.warnings.slice(0, 50).map((w) => <p key={w} className="alert alert-warn">{w}</p>)}
      </div>
    </div>
  );
}
