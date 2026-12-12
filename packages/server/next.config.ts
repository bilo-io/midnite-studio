import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { NextConfig } from 'next';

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
};

export default nextConfig;
