import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { NextConfig } from 'next';

import { mediaRewrites } from './src/lib/media-rewrite';

// The monorepo root: Next traces server files (and Turbopack resolves) from
// here, so a `shared` source file outside this package is bundled rather than
// left behind on Vercel.
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  outputFileTracingRoot: repoRoot,
  turbopack: { root: repoRoot },
  // `shared` is consumed from source (tsconfig `paths`), not from its `dist`.
  transpilePackages: ['@midnite/studio-shared'],
  // Phase 157 Theme F: banner and ad-creative images live in Vercel Blob but are
  // served from this origin, so apps' egress/CSP lists keep one host. Read at
  // build time; without it `/media/*` is simply a 404.
  async rewrites() {
    return mediaRewrites(process.env.BLOB_PUBLIC_BASE_URL);
  },
};

export default nextConfig;
