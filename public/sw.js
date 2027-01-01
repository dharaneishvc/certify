// Service worker: makes the site installable and keeps pages someone opened readable offline.
// Pages: network first, the saved copy when offline. Built files: saved once, they never change.
// Signed-in areas and sign-in pages are never saved.
const CACHE = "certify-v1";
const SHELL = ["/offline", "/logo", "/icons/192.png"];
const saveShell = async () => (await caches.open(CACHE)).addAll(SHELL);

self.addEventListener("install", (e) => e.waitUntil(saveShell().then(() => self.skipWaiting())));

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

const privatePath = (path) => /^\/(admin|login|auth|me|manage|orgs|api|c\/[^/]+\/json)(\/|$)/.test(path);

const pageKey = (address) => {
  const url = new URL(address);
  url.searchParams.delete("_rsc");
  return url.href;
};

/** Stored as a new response, because a browser refuses a saved one that was redirected. */
const savePage = async (res) => {
  if (!res.ok || privatePath(new URL(res.url).pathname)) return;
  await (await caches.open(CACHE)).put(pageKey(res.url), new Response(res.body, { headers: res.headers }));
};

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || privatePath(url.pathname)) return;

  if (url.pathname.startsWith("/_next/static/")) {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })),
    );
  } else if (req.mode === "navigate") {
    e.respondWith(
      fetch(req)
        .then((res) => { e.waitUntil(savePage(res.clone())); return res; })
        .catch(async () => (await caches.match(pageKey(req.url))) || caches.match("/offline")),
    );
  } else if (req.headers.get("RSC") && !req.headers.get("Next-Router-Prefetch") && !req.headers.get("Next-Router-Segment-Prefetch")) {
    // Tapping a link inside the app loads only the part that changes, so the whole page is fetched once more to keep it.
    e.waitUntil(fetch(pageKey(req.url)).then(savePage).catch(() => {}));
  }
});

// Signing out clears saved pages, so pages seen while signed in do not stay on a shared phone.
self.addEventListener("message", (e) => {
  if (e.data === "clear") e.waitUntil(caches.delete(CACHE).then(saveShell));
});
