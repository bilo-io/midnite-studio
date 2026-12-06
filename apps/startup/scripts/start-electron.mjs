#!/usr/bin/env node
/**
 * `moon run app-startup:start` — launch the built Midnite Startup (`dist/main.cjs`, which `build` writes beside the
 * renderer and the preload) in a stock Electron, with a sanitised environment.
 *
 * `ELECTRON_RUN_AS_NODE=1`, which editors built on Electron export into their terminals, turns the binary
 * into plain Node and main dies on its first touch of `app`; a moon task can set env vars but not unset
 * them, hence this launcher (the launcher app has the same one). Extra args pass through, so
 * `MIDNITE_STARTUP_USER_DATA=/tmp/x moon run app-startup:start` gives a throwaway profile.
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const electron = require('electron');
const main = fileURLToPath(new URL('../dist/main.cjs', import.meta.url));

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(electron, [main, ...process.argv.slice(2)], { stdio: 'inherit', env });
child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});
