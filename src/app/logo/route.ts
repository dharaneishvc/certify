import { logoFile } from "@/server/logo";

export async function GET() {
  const { data, type } = await logoFile();
  return new Response(new Uint8Array(data), {
    headers: { "Content-Type": type, "Cache-Control": "public, max-age=86400", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'" },
  });
}
