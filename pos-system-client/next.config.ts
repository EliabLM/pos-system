import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  eslint: { ignoreDuringBuilds: true },
  output: 'standalone',
  outputFileTracingRoot: path.resolve(process.cwd(), '..'),
  images: {
    dangerouslyAllowSVG: false,
  },
};

export default nextConfig;
