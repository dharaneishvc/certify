import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Offline" };

export default function Offline() {
  return (
    <div className="mx-auto max-w-md py-10 text-center">
      <h1 className="mb-2 text-2xl font-semibold">You are offline</h1>
      <p className="mb-6 text-muted">Pages you opened before still work. Connect to the internet to see the rest.</p>
      <Link href="/" className="btn btn-primary">Try again</Link>
    </div>
  );
}
