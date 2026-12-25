import { defineFeatureMain } from '@midnite/studio-runtime';

import { vanguardManifest } from '../manifest';
import { registerCyberThreatsHandlers } from './cyber-threats/handlers';
import { registerFindingsHandlers, type FindingsHandlersServices } from './findings-handlers';
import { registerSensorHandlers, type SensorHandlersServices } from './sensor-handlers';

export { vanguardManifest, type VanguardManifest } from '../manifest';
export { registerCyberThreatsHandlers, type CyberThreatsHandlersServices } from './cyber-threats/handlers';
export {
  createCyberThreatsService,
  type CyberThreatsFetch,
  type CyberThreatsService,
  type CyberThreatsServiceOptions,
} from './cyber-threats/service';
export { registerFindingsHandlers, type FindingsHandlersServices } from './findings-handlers';
export { registerSensorHandlers, type SensorHandlersServices } from './sensor-handlers';
export {
  createSensorHost,
  type SensorContext,
  type SensorDefinition,
  type SensorHost,
  type SensorHostOptions,
  type SensorLogLevel,
  type SensorRunProcess,
  type SensorRunProcessResult,
  type SensorRunResult,
  type SensorSchedule,
  type SensorTrigger,
  type SensorTimers,
} from './sensor-host';
export {
  BUILTIN_SENSORS,
  builtinSensors,
  resolveByFingerprint,
  type ResolvableLedger,
  type VanguardSensorDeps,
} from './sensors';
export {
  BUNDLE_SENSOR_ID,
  createBundleIntegritySensor,
  createIntegritySensor,
  INTEGRITY_SENSOR_ID,
  type IntegrityLiveSession,
  type IntegrityRepo,
} from './integrity-sensor';
export {
  createConnectionStore,
  createNetworkSensor,
  NETWORK_SENSOR_ID,
  type ConnectionStore,
  type NetworkAgentSession,
  type NetworkSensorDeps,
  type NetworkSuiteIdentity,
} from './network-sensor';
export {
  createPersistenceProcessSensors,
  type PersistenceProcessDeps,
} from './persistence-process-sensors';
export {
  createMalwareScanner,
  MALWARE_SENSOR_ID,
  type MalwareScanner,
  type MalwareScannerDeps,
} from './malware/scanner';
export type { BinaryProbe } from './malware/engines';
export type { PtyOutputChunk, PtyOutputSource } from './clickfix';
export * from './rogue-rules';
export { createAutoPause, type AutoPause, type AutoPauseDeps } from './rogue-pause';
export { createRogueAgentSensor, ROGUE_SENSOR_ID, type RogueSensorDeps } from './rogue-sensor';
export { createSensorRunProcess } from './run-process';
export {
  createVanguardService,
  type VanguardResponseOptions,
  type VanguardService,
  type VanguardServiceOptions,
} from './vanguard-service';
export type { OpenRunOutput, RunOutput } from './response/run-log';
export { appBundlePath } from './response/target';
export {
  createResponseActions,
  INTERRUPT,
  previewAction,
  runAction,
  type GuardBrowser,
  type GuardSecretStore,
  type ResponseActionDeps,
  type ResponseActions,
  type ResponseSession,
} from './actions';
export {
  createVanguardSettingsState,
  createVanguardStore,
  type VanguardSettingsState,
  type VanguardStore,
} from './vanguard-store';

export type VanguardMainServices = FindingsHandlersServices & SensorHandlersServices;

export const vanguardMain = defineFeatureMain<VanguardMainServices>({
  feature: 'vanguard',
  channels: vanguardManifest.ipc,
  register(ctx, services) {
    registerFindingsHandlers(ctx, {
      ...services,
      response: services.response ?? (async () => (await services.service()).response),
    });
    registerSensorHandlers(ctx, services);
    registerCyberThreatsHandlers(ctx, services);
  },
});
