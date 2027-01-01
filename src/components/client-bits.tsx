"use client";

/** Also clears saved pages, so a signed-in editor's view does not remain on a shared device. */
export function SignOutButton({ title }: { title: string }) {
  return (
    <button className="btn btn-sm" title={title} onClick={() => navigator.serviceWorker?.controller?.postMessage("clear")}>
      Sign out
    </button>
  );
}
