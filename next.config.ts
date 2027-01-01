import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  // Every page reads the sign-in cookie, so pages are rendered per request. The queries take a few ms.
  cacheComponents: false,
  poweredByHeader: false,
  // The site/ folder (logo for the app icon) must ship with the server code.
  outputFileTracingIncludes: { "/**": ["./site/**"] },
  serverExternalPackages: ["pg", "nodemailer"],
  experimental: {
    serverActions: { bodySizeLimit: "4mb" }, // a CSV file of up to 2 MB, which can grow when it is sent as UTF-8
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] },
    ];
  },
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
};

export default nextConfig;
