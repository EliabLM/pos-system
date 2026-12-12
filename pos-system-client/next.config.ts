import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  /* config options here */
  eslint: { ignoreDuringBuilds: true },
  // Self-contained server for the production image (see
  // docs/deployment/docker-produccion.md). `next start` keeps working for local
  // dev and CI; the Docker image runs `node server.js`.
  output: 'standalone',
  // The monorepo root, where pnpm keeps the shared node_modules. The standalone
  // mirrors that layout (server.js under pos-system-client/) and the Dockerfile
  // copies the whole subtree to /app.
  outputFileTracingRoot: path.resolve(process.cwd(), '..'),
  // Loaded by Node, not bundled, when pages render on the server: `unzipper`
  // requires the optional `@aws-sdk/client-s3`, which webpack cannot resolve.
  // The browser keeps getting the prebuilt bundle of exceljs.
  serverExternalPackages: ['exceljs'],
  // Product images are served from /api/images, read from the bucket through
  // the core (see docs/deployment/imagenes-producto.md).
  images: {
    // Never optimize SVG through /_next/image.
    dangerouslyAllowSVG: false,
  },
};

export default nextConfig;
