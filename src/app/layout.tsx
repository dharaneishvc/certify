import type { Metadata, Viewport } from "next";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import "./globals.css";
import { SignOutButton } from "@/components/client-bits";
import { Pwa } from "@/components/pwa";
import { getUser } from "@/server/session";
import { logoType } from "@/server/logo";
import { developer, sampleMode, site, siteOrigin } from "@/server/site";
import { logout } from "./login/actions";

export async function generateMetadata(): Promise<Metadata> {
  return {
    metadataBase: await siteOrigin(),
    title: { default: site.name, template: `%s · ${site.shortName}` },
    description: site.description,
    applicationName: site.shortName,
    openGraph: { type: "website", siteName: site.name, title: site.name, description: site.description },
    twitter: { card: "summary_large_image" },
    appleWebApp: { capable: true, title: site.shortName, statusBarStyle: "default" },
    icons: {
      icon: [{ url: "/logo", type: logoType(site.logo) }, { url: "/icons/192.png", type: "image/png", sizes: "192x192" }],
      apple: [{ url: "/icons/apple-180.png", sizes: "180x180" }],
    },
    formatDetection: { telephone: false },
  };
}

export const viewport: Viewport = { themeColor: site.themeColor, width: "device-width", initialScale: 1, viewportFit: "cover" };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const user = await getUser();
  return (
    <html lang="en" style={{ "--brand-base": site.themeColor } as CSSProperties}>
      <body className="flex min-h-dvh flex-col antialiased">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 btn">Skip to content</a>
        <header className="sticky top-0 z-30 border-b border-line bg-panel/95 pt-[env(safe-area-inset-top)] backdrop-blur">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
            <Link href="/" className="flex min-w-0 items-center gap-2 text-text no-underline">
              {/* eslint-disable-next-line @next/next/no-img-element -- the site's own logo file */}
              <img src="/logo" alt="" width={32} height={32} className="size-8 shrink-0 rounded" />
              <span className="truncate font-semibold">{site.name}</span>
            </Link>
            <nav className="ml-auto flex flex-wrap items-center justify-end gap-2" aria-label="Account">
              <Link href="/verify" className="btn btn-sm">Verify</Link>
              <Link href="/help" className="btn btn-sm">Help</Link>
              {user ? (
                <>
                  {user.platformAdmin && <Link href="/admin" className="btn btn-sm">Platform</Link>}
                  <Link href="/me" className="btn btn-sm">My certificates</Link>
                  <form action={logout}><SignOutButton title={`Signed in as ${user.email}`} /></form>
                </>
              ) : (
                <Link href="/login" className="btn btn-sm btn-primary">Sign in</Link>
              )}
            </nav>
          </div>
          {user && sampleMode() && (
            <p className="no-print border-t border-line bg-brand-soft px-4 py-1 text-center text-xs">
              Sample site: signed in as <b>{user.name}</b> ({user.email}). <Link href="/login">Switch</Link>
            </p>
          )}
        </header>
        <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">{children}</main>
        <footer className="border-t border-line px-4 py-5 text-center text-xs text-muted">
          {site.name} · <Link href="/verify">Verify a certificate</Link> · <Link href="/orgs/new">Issue certificates</Link> · <Link href="/help">Help</Link> · <a href={`mailto:${site.contact}`}>Contact</a>
          <Pwa />
          <p className="mt-2">
            Developed by {developer.name} ·{" "}
            <a href={developer.gitHub} target="_blank" rel="noopener noreferrer">GitHub</a> ·{" "}
            <a href={developer.linkedIn} target="_blank" rel="noopener noreferrer">LinkedIn</a>
          </p>
        </footer>
      </body>
    </html>
  );
}
