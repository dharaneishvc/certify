import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md py-10 text-center">
      <h1 className="mb-2 text-2xl font-semibold">Not found</h1>
      <p className="mb-6 text-muted">There is no such page, or you do not have access to it. To check a certificate, type its ID on the verify page.</p>
      <div className="flex justify-center gap-2">
        <Link href="/verify" className="btn btn-primary">Verify a certificate</Link>
        <Link href="/" className="btn">Home</Link>
      </div>
    </div>
  );
}
