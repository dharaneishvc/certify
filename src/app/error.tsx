"use client";

export default function Error({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <div className="mx-auto max-w-md py-10 text-center">
      <h1 className="mb-2 text-2xl font-semibold">Something went wrong</h1>
      <p className="mb-6 text-muted">
        Please try again. If it keeps happening, tell the site admin{error.digest ? ` this code: ${error.digest}` : ""}.
      </p>
      <button className="btn btn-primary" onClick={retry}>Try again</button>
    </div>
  );
}
