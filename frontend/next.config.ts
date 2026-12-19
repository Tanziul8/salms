import type { NextConfig } from "next";

// The browser only ever talks to this Next.js server; /api/* is proxied to the Node.js backend.
// This keeps one origin (no CORS) and the backend address out of the browser.
const BACKEND_URL = process.env.BACKEND_URL || "http://localhost:8000";

const nextConfig: NextConfig = {
  output: "standalone",
  devIndicators: false, // hide the Next.js "N" badge in dev
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${BACKEND_URL}/api/:path*/` }];
  },
  skipTrailingSlashRedirect: true,
};

export default nextConfig;
