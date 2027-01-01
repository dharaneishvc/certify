import QRCode from "qrcode";
import { normId } from "@/lib/crypto";
import { certUrl } from "@/server/credentials";

/** Only the link is in the code, so it does not need the database. */
export async function GET(_req: Request, { params }: RouteContext<"/c/[id]/qr">) {
  const id = normId((await params).id);
  if (!id) return new Response("Not found", { status: 404 });
  const svg = await QRCode.toString(certUrl(id), { type: "svg", margin: 2, errorCorrectionLevel: "M" });
  return new Response(svg, { headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff" } });
}
