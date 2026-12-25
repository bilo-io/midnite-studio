import type { SecurityTooltipProps } from '@midnite/studio-frame';
import type { LoopRunRecord, SecurityFinding } from '@midnite/studio-shared';
import { createContext, useContext, type ComponentType, type ReactNode } from 'react';

export type VanguardTooltipProps = SecurityTooltipProps;

export type VanguardFixHandle = {
  canFix: boolean;
  reason?: string;
  fix: () => Promise<{ ok: boolean; message?: string }> | void;
};

export type VanguardHost = {
  useFixFinding?: (finding: SecurityFinding) => VanguardFixHandle;
  useFixRuns?: () => readonly LoopRunRecord[];
  Tooltip?: ComponentType<VanguardTooltipProps>;
};

const EMPTY_RUNS: readonly LoopRunRecord[] = [];
const STANDALONE_FIX_REASON = 'Open this finding in Midnite Studio to launch an agent fix.';
const STANDALONE_FIX_HANDLE: VanguardFixHandle = {
  canFix: false,
  reason: STANDALONE_FIX_REASON,
  fix: () => undefined,
};

const DEFAULT_VANGUARD_HOST: VanguardHost = {
  Tooltip: undefined,
  useFixRuns: () => EMPTY_RUNS,
  useFixFinding: () => STANDALONE_FIX_HANDLE,
};

const VanguardHostContext = createContext<VanguardHost>(DEFAULT_VANGUARD_HOST);

export function VanguardHostProvider({ host, children }: { host: VanguardHost; children: ReactNode }) {
  return <VanguardHostContext.Provider value={host}>{children}</VanguardHostContext.Provider>;
}

export function useVanguardHost(): VanguardHost {
  return useContext(VanguardHostContext);
}
