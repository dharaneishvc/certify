"use client";

export function PrintButton() {
  return <button type="button" className="btn btn-sm btn-primary" onClick={() => window.print()}>Print or save as PDF</button>;
}
