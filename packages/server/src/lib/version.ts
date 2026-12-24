import pkg from '../../package.json';

/**
 * The deployed build: the package version, plus the short commit on Vercel
 * (`0.0.7+1a2b3c4`). Not a secret, and read per call rather than through
 * `getEnv` because it is optional everywhere.
 */
export function serverVersion(env: Record<string, string | undefined> = process.env): string {
  const sha = env.VERCEL_GIT_COMMIT_SHA?.trim().slice(0, 7);
  return sha ? `${pkg.version}+${sha}` : pkg.version;
}
