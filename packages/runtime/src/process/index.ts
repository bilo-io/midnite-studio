/**
 * What is running inside a pty, read from the machine's process table: moved from desktop so an app that
 * only attaches to another app's broker can ask it too. Electron-free and node-pty-free.
 */
export {
  commandLabel,
  descendantsOf,
  foregroundOf,
  isOurProcess,
  matchRunningAgent,
  parsePsTable,
  probeTarget,
  readProcessRows,
  // `security/confine.ts` has a `readProcessTable` of its own.
  readProcessTable as readPsTable,
  setPsReadLog,
  type ProcessRow,
  type PsParse,
} from './agent-process';
export { createAgentWatcher, realAgentWatcherDeps, type AgentWatcher, type AgentWatcherDeps } from './agent-watcher';
