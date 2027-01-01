import { ImageResponse } from "next/og";
import { logoFile } from "@/server/logo";
import { site } from "@/server/site";

// Link preview for WhatsApp, LinkedIn, X and others. PNG, because most of them do not show SVG.
export const alt = site.name;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image() {
  const { data, type } = await logoFile();
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#ffffff" }}>
        <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 56, padding: "0 80px" }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- rendered to PNG, not a web page */}
          <img src={`data:${type};base64,${data.toString("base64")}`} width={240} height={240} alt="" />
          <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
            <div style={{ fontSize: 72, fontWeight: 700, color: "#111827" }}>{site.name}</div>
            <div style={{ fontSize: 32, color: "#4b5563", lineHeight: 1.35, marginTop: 20 }}>{site.description}</div>
          </div>
        </div>
        <div style={{ height: 18, background: site.themeColor }} />
      </div>
    ),
    size,
  );
}
