import type { Metadata } from "next";
import { headers } from "next/headers";
import config from "../../site/site.json";
import { readMasterKey, SAMPLE_MASTER_KEY } from "@/lib/crypto";

type Site = {
  name: string;
  shortName: string;
  description: string;
  contact: string;
  logo: string;
  themeColor: string;
  timeZone: string;
  sample: boolean;
};

export const site: Site = config;

/** The app's developer, credited in the footer and on Help. Not part of the site's branding. */
export const developer = {
  name: "Dharaneish V C",
  linkedIn: "https://www.linkedin.com/in/dharaneishvc",
  gitHub: "https://github.com/dharaneishvc",
};

export function ssoEnabled() {
  return Boolean(process.env.SSO_ISSUER && process.env.SSO_CLIENT_ID);
}

/**
 * Sample data and the "view as" picker. On only with the public sample MASTER_KEY and without SSO,
 * so a real site cannot show it even if "sample" is left on in site.json.
 */
export function sampleMode() {
  return site.sample && process.env.MASTER_KEY === SAMPLE_MASTER_KEY && !ssoEnabled();
}

export function smtpEnabled() {
  return Boolean(process.env.SMTP_HOST);
}

/** A full address on this site, for emails, QR codes and signed files. */
export function link(path: string) {
  return (process.env.APP_URL ?? "").replace(/\/+$/, "") + path;
}

/** Run when the server starts: a wrong setting stops it and says why, instead of failing on someone's certificate later. */
export function checkSettings() {
  const wrong: string[] = [];
  if (!process.env.DATABASE_URL) wrong.push("DATABASE_URL is empty.");
  if ((process.env.AUTH_SECRET ?? "").length < 32) wrong.push("AUTH_SECRET needs at least 32 characters.");
  if (!/^https?:\/\/[^/\s]+\/*$/.test(process.env.APP_URL ?? "")) wrong.push("APP_URL must be this site's address, like https://certs.example.com. It is printed in every QR code.");
  try { readMasterKey(); } catch (e) { wrong.push((e as Error).message); }
  if (process.env.MASTER_KEY === SAMPLE_MASTER_KEY && !site.sample) wrong.push("MASTER_KEY is the public sample key. Make your own.");
  if (wrong.length) throw new Error(`Fix these settings (see .env.example):\n- ${wrong.join("\n- ")}`);
}

/** This site's address, for link previews. APP_URL when set, otherwise the address the visitor used. */
export async function siteOrigin() {
  if (process.env.APP_URL) return new URL(process.env.APP_URL);
  const h = await headers();
  const host = h.get("x-forwarded-host")?.split(",")[0].trim() || h.get("host") || "localhost";
  const proto = h.get("x-forwarded-proto")?.split(",")[0].trim() || (/^(localhost|127\.0\.0\.1)(:|$)/.test(host) ? "http" : "https");
  try {
    return new URL(`${proto}://${host}`);
  } catch {
    return new URL("http://localhost");
  }
}

/** Title and description for a page and its link preview. A page's openGraph replaces the layout's, so it repeats the shared parts. */
export function page(title: string, description?: string): Metadata {
  return {
    title,
    description,
    openGraph: { type: "website", siteName: site.name, title, description, images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: site.name }] },
    twitter: { card: "summary_large_image", title, description },
  };
}
