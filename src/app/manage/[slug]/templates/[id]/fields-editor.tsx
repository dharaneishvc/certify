"use client";

import { useState } from "react";
import type { Field } from "@/lib/rules";

/** Rows of label + required. Sent as field_label (in order) and field_required (the row's position). */
export function FieldsEditor({ initial }: { initial: Field[] }) {
  const [rows, setRows] = useState(() => initial.map((f, n) => ({ id: n, label: f.label, required: f.required })));
  const [next, setNext] = useState(initial.length);
  return (
    <div className="space-y-2">
      {rows.map((r, n) => (
        <div key={r.id} className="flex flex-wrap items-center gap-2">
          <input name="field_label" className="input min-w-0 flex-1" defaultValue={r.label} maxLength={60} placeholder="Course, Hours, Grade…" aria-label={`Field ${n + 1}`} />
          <label className="flex items-center gap-1 text-sm"><input type="checkbox" name="field_required" value={n} defaultChecked={r.required} /> Required</label>
          <button type="button" className="btn btn-sm" onClick={() => setRows(rows.filter((x) => x.id !== r.id))} aria-label={`Remove field ${n + 1}`}>Remove</button>
        </div>
      ))}
      {rows.length < 10 && (
        <button type="button" className="btn btn-sm" onClick={() => { setRows([...rows, { id: next, label: "", required: false }]); setNext(next + 1); }}>
          Add a field
        </button>
      )}
    </div>
  );
}
