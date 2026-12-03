import { frameContent, frameTailwindPreset } from '../../packages/frame/tailwind-preset';

import type { Config } from 'tailwindcss';

/**
 * Midnite Git's Tailwind config: the frame's preset plus the globs of what this build
 * compiles from source (the frame, and the forge-host, forge and tasks features) and its own src.
 */
const config: Config = {
  presets: [frameTailwindPreset],
  content: frameContent(__dirname, ['forge-host', 'forge', 'tasks']),
};

export default config;
