import { ImageResponse } from "next/og";
import { notFound } from "next/navigation";
import { logoFile } from "@/server/logo";

// Phone app icons made from the site logo. "maskable" leaves room for round and squircle masks.
const sizes: Record<string, { size: number; scale: number }> = {
  "192.png": { size: 192, scale: 0.86 },
  "512.png": { size: 512, scale: 0.86 },
  "maskable-512.png": { size: 512, scale: 0.6 },
  "apple-180.png": { size: 180, scale: 0.8 },
};

export async function GET(_req: Request, { params }: RouteContext<"/icons/[name]">) {
  const spec = sizes[(await params).name];
  if (!spec) notFound();
  const { data, type } = await logoFile();
  const src = `data:${type};base64,${data.toString("base64")}`;
  const inner = Math.round(spec.size * spec.scale);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#ffffff" }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- rendered to PNG, not a web page */}
        <img src={src} width={inner} height={inner} alt="" />
      </div>
    ),
    { width: spec.size, height: spec.size, headers: { "Cache-Control": "public, max-age=86400" } },
  );
}
