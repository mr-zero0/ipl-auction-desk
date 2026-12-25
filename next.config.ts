import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  compress: true,
  images: { unoptimized: true },
  experimental: {
    optimizePackageImports: ['framer-motion'],
  },
};

export default nextConfig;
