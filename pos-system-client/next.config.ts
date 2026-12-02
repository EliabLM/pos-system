import type { NextConfig } from "next";
import path from "node:path";
import { PrismaPlugin } from '@prisma/nextjs-monorepo-workaround-plugin';

const nextConfig: NextConfig = {
  /* config options here */
  // Self-contained server for the production image (see
  // docs/deployment/docker-produccion.md). `next start` keeps working for local
  // dev and CI; the Docker image runs `node server.js`.
  output: 'standalone',
  // Explicit, so the layout does not depend on which lockfiles the build host
  // has (repo root locally; the Docker build only copies the client's). The
  // standalone mirrors the monorepo: .next/standalone/pos-system-client/server.js
  // and .next/standalone/node_modules/.pnpm. The Dockerfile copies that subtree.
  outputFileTracingRoot: path.resolve(process.cwd(), '..'),
  // Product images are served locally from /api/images (see docs/deployment/imagenes-producto.md).
  images: {
    // Never optimize SVG through /_next/image.
    dangerouslyAllowSVG: false,
  },
  serverExternalPackages: ['@prisma/client', 'prisma'],
  outputFileTracingIncludes: {
    '/**/*': ['./src/generated/prisma/**/*'],
  },
  webpack: (config, { isServer }) => {
    if (isServer) {
      config.externals.push('@prisma/client');
      config.plugins = [...config.plugins, new PrismaPlugin()];
    }
    return config;
  },
};

export default nextConfig;
