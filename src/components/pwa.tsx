"use client";

import { useEffect, useState } from "react";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

/** Registers the service worker and offers "Install app" (Android, desktop) or a hint (iPhone). */
export function Pwa() {
  const [event, setEvent] = useState<InstallEvent | null>(null);
  const [ios, setIos] = useState(false);

  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone;
    const onPrompt = (e: Event) => { e.preventDefault(); setEvent(e as InstallEvent); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    const t = setTimeout(() => {
      if (!standalone && /iphone|ipad|ipod/i.test(navigator.userAgent) && !localStorage.getItem("ios-hint")) setIos(true);
    }, 0);
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); clearTimeout(t); };
  }, []);

  if (event) {
    return (
      <p className="no-print mt-3">
        <button className="btn btn-sm" onClick={async () => { await event.prompt(); await event.userChoice; setEvent(null); }}>
          Install as an app
        </button>
      </p>
    );
  }
  if (ios) {
    return (
      <p className="no-print mt-3">
        To install: tap Share, then <b>Add to Home Screen</b>.{" "}
        <button className="underline" onClick={() => { localStorage.setItem("ios-hint", "1"); setIos(false); }}>Hide</button>
      </p>
    );
  }
  return null;
}
