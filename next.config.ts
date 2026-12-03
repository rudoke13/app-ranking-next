import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // A página /regulamento lê docs/REGULAMENTO-RANKING.md no servidor.
  outputFileTracingIncludes: {
    "/regulamento": ["./docs/REGULAMENTO-RANKING.md"],
  },
  experimental: {
    optimizePackageImports: ["lucide-react"],
  },
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "**" },
      { protocol: "http", hostname: "**" },
    ],
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 60 * 60 * 24 * 7,
  },
};

export default nextConfig;
