import { readFile } from "node:fs/promises";
import path from "node:path";
import { site } from "./site";

/** The platform logo from the site/ folder, as it is. */
export async function logoFile() {
  const data = await readFile(path.join(process.cwd(), "site", path.basename(site.logo)));
  return { data, type: logoType(site.logo) };
}

export function logoType(file: string) {
  const ext = path.extname(file).toLowerCase();
  return ext === ".svg" ? "image/svg+xml" : ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
}
