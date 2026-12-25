// The Science module's main half (Phase 126 Theme A). Never imports `electron`: the host injects it.
export * from './agent-tools';
export * from './bridge';
export * from './context';
export * from './module';
export * from './notebook-files';
export * from './notebook-store';
export { scienceManifest } from '../manifest';
