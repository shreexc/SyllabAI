import type { NextConfig } from "next";

const apiTarget = (
  process.env.API_PROXY_TARGET
  || process.env.NEXT_PUBLIC_API_URL
  || (process.env.NODE_ENV === "production" ? "" : "http://localhost:8000")
).replace(/\/$/, "");

if (!apiTarget) {
  throw new Error("Set NEXT_PUBLIC_API_URL to the deployed Django API URL before building the frontend.");
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  compress: true,
  skipTrailingSlashRedirect: true,
  turbopack: {
    root: process.cwd(),
  },
  async rewrites() {
    return [
      {
        source: "/api/:path*/",
        destination: `${apiTarget}/api/:path*/`,
      },
      {
        source: "/api/:path*",
        destination: `${apiTarget}/api/:path*/`,
      },
    ];
  },
};

export default nextConfig;
