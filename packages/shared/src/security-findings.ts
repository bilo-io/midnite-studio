import { z } from 'zod';

/**
 * Security finding source — Phase 120 Theme A.
 *
 * Three suite layers produce findings into the shared ledger:
 * - `vanguard`: always-on sensors watching host, processes, network & filesystem (Phase 120).
 * - `guard`: scheduled security sweeps checking CVEs, lockfiles & visited sites (Phase 122).
 * - `agents`: the agent policy and sandbox enforcement layer (Phase 121).
 */
export const SecurityFindingSourceSchema = z.enum(['vanguard', 'guard', 'agents']);
export type SecurityFindingSource = z.infer<typeof SecurityFindingSourceSchema>;

export const SecurityFindingSeveritySchema = z.enum(['critical', 'high', 'medium', 'low', 'info']);
export type SecurityFindingSeverity = z.infer<typeof SecurityFindingSeveritySchema>;

export const SecurityFindingCategorySchema = z.enum([
  'persistence',
  'process',
  'network',
  'integrity',
  'malware',
  'agent',
  'vulnerability',
  'config',
  'secret',
  'supply-chain',
  'site',
]);
export type SecurityFindingCategory = z.infer<typeof SecurityFindingCategorySchema>;

export const SecurityFindingStatusSchema = z.enum(['open', 'acknowledged', 'resolved', 'muted']);
export type SecurityFindingStatus = z.infer<typeof SecurityFindingStatusSchema>;

// --- Typed evidence items ----------------------------------------------------

export const EvidencePathSchema = z.object({
  kind: z.literal('path'),
  path: z.string(),
  hash: z.string().optional(),
  mode: z.number().int().optional(),
});
export type EvidencePath = z.infer<typeof EvidencePathSchema>;

export const EvidencePidSchema = z.object({
  kind: z.literal('pid'),
  pid: z.number().int(),
  command: z.string().optional(),
  args: z.array(z.string()).optional(),
  ppid: z.number().int().optional(),
  uid: z.number().int().optional(),
});
export type EvidencePid = z.infer<typeof EvidencePidSchema>;

export const EvidenceHostSchema = z.object({
  kind: z.literal('host'),
  host: z.string(),
  port: z.number().int().optional(),
  protocol: z.string().optional(),
});
export type EvidenceHost = z.infer<typeof EvidenceHostSchema>;

export const EvidenceHashSchema = z.object({
  kind: z.literal('hash'),
  algorithm: z.enum(['sha256', 'sha1', 'md5']),
  value: z.string(),
  path: z.string().optional(),
});
export type EvidenceHash = z.infer<typeof EvidenceHashSchema>;

export const EvidenceCommandSchema = z.object({
  kind: z.literal('command'),
  command: z.string(),
  args: z.array(z.string()).optional(),
});
export type EvidenceCommand = z.infer<typeof EvidenceCommandSchema>;

export const EvidenceItemSchema = z.discriminatedUnion('kind', [
  EvidencePathSchema,
  EvidencePidSchema,
  EvidenceHostSchema,
  EvidenceHashSchema,
  EvidenceCommandSchema,
]);
export type EvidenceItem = z.infer<typeof EvidenceItemSchema>;

// --- Closed remediation actions ---------------------------------------------

export const RemediationActionIdSchema = z.enum([
  'pause-session',
  'kill-process-group',
  'bootout-launch-item',
  'quarantine-file',
  'restore-file',
  'revoke-mcp-server',
  'chmod-600',
  'report-issue',
  'open-in-agents',
  'mute',
  'update-package',
  'pin-package',
  'remove-package',
  'open-system-settings',
  'copy-fix-command',
  'move-to-vault',
  'redact-line',
  'rotate',
  'open-tab',
  'close-tab',
  'forget-origin',
]);
export type RemediationActionId = z.infer<typeof RemediationActionIdSchema>;

export const PauseSessionActionSchema = z.object({
  id: z.literal('pause-session'),
  sessionId: z.string(),
  description: z.string().optional(),
});
export type PauseSessionAction = z.infer<typeof PauseSessionActionSchema>;

export const KillProcessGroupActionSchema = z.object({
  id: z.literal('kill-process-group'),
  pid: z.number().int(),
  description: z.string().optional(),
});
export type KillProcessGroupAction = z.infer<typeof KillProcessGroupActionSchema>;

export const BootoutLaunchItemActionSchema = z.object({
  id: z.literal('bootout-launch-item'),
  domain: z.string(),
  path: z.string(),
  description: z.string().optional(),
});
export type BootoutLaunchItemAction = z.infer<typeof BootoutLaunchItemActionSchema>;

export const QuarantineFileActionSchema = z.object({
  id: z.literal('quarantine-file'),
  path: z.string(),
  description: z.string().optional(),
});
export type QuarantineFileAction = z.infer<typeof QuarantineFileActionSchema>;

export const RestoreFileActionSchema = z.object({
  id: z.literal('restore-file'),
  findingId: z.string(),
  path: z.string(),
  description: z.string().optional(),
});
export type RestoreFileAction = z.infer<typeof RestoreFileActionSchema>;

export const RevokeMcpServerActionSchema = z.object({
  id: z.literal('revoke-mcp-server'),
  serverName: z.string(),
  description: z.string().optional(),
});
export type RevokeMcpServerAction = z.infer<typeof RevokeMcpServerActionSchema>;

export const Chmod600ActionSchema = z.object({
  id: z.literal('chmod-600'),
  path: z.string(),
  description: z.string().optional(),
});
export type Chmod600Action = z.infer<typeof Chmod600ActionSchema>;

export const ReportIssueActionSchema = z.object({
  id: z.literal('report-issue'),
  title: z.string(),
  body: z.string().optional(),
  description: z.string().optional(),
});
export type ReportIssueAction = z.infer<typeof ReportIssueActionSchema>;

export const OpenInAgentsActionSchema = z.object({
  id: z.literal('open-in-agents'),
  findingId: z.string(),
  prompt: z.string().optional(),
  description: z.string().optional(),
});
export type OpenInAgentsAction = z.infer<typeof OpenInAgentsActionSchema>;

export const MuteActionSchema = z.object({
  id: z.literal('mute'),
  description: z.string().optional(),
});
export type MuteAction = z.infer<typeof MuteActionSchema>;

/** Guard Theme B: bump a dependency to the version that fixes an advisory. Runs on a new branch from the finding's confirm (Theme G). */
export const UpdatePackageActionSchema = z.object({
  id: z.literal('update-package'),
  name: z.string(),
  from: z.string(),
  to: z.string(),
  description: z.string().optional(),
});
export type UpdatePackageAction = z.infer<typeof UpdatePackageActionSchema>;

/** Guard Theme B: the fix is only on a newer major, so the action pins an override at that version. */
export const PinPackageActionSchema = z.object({
  id: z.literal('pin-package'),
  name: z.string(),
  from: z.string(),
  to: z.string(),
  description: z.string().optional(),
});
export type PinPackageAction = z.infer<typeof PinPackageActionSchema>;

/** Guard Theme C: a package the threat feed names as poisoned is taken out, not upgraded. */
export const RemovePackageActionSchema = z.object({
  id: z.literal('remove-package'),
  name: z.string(),
  version: z.string(),
  description: z.string().optional(),
});
export type RemovePackageAction = z.infer<typeof RemovePackageActionSchema>;

/** Guard Theme G: open a System Settings pane (the user flips the switch; the app never calls sudo). */
export const OpenSystemSettingsActionSchema = z.object({
  id: z.literal('open-system-settings'),
  pane: z.string(),
  description: z.string().optional(),
});
export type OpenSystemSettingsAction = z.infer<typeof OpenSystemSettingsActionSchema>;

/** Guard Theme G: put a one-line fix on the clipboard for the user to run (the app never runs it). */
export const CopyFixCommandActionSchema = z.object({
  id: z.literal('copy-fix-command'),
  command: z.string(),
  description: z.string().optional(),
});
export type CopyFixCommandAction = z.infer<typeof CopyFixCommandActionSchema>;

/** Guard Theme G: a secret in a file outside the vault moves into it (Phase 118's import path). */
export const MoveToVaultActionSchema = z.object({
  id: z.literal('move-to-vault'),
  path: z.string(),
  line: z.number().int().positive().optional(),
  description: z.string().optional(),
});
export type MoveToVaultAction = z.infer<typeof MoveToVaultActionSchema>;

/** Guard Theme G: blank the secret on one line of a file. */
export const RedactLineActionSchema = z.object({
  id: z.literal('redact-line'),
  path: z.string(),
  line: z.number().int().positive(),
  description: z.string().optional(),
});
export type RedactLineAction = z.infer<typeof RedactLineActionSchema>;

/** Guard Theme G: open the forge or provider page where the exposed credential is rotated. */
export const RotateActionSchema = z.object({
  id: z.literal('rotate'),
  url: z.string().url(),
  description: z.string().optional(),
});
export type RotateAction = z.infer<typeof RotateActionSchema>;

/** Guard Theme G: open a visited site in the browser to look at it. */
export const OpenTabActionSchema = z.object({
  id: z.literal('open-tab'),
  url: z.string().url(),
  description: z.string().optional(),
});
export type OpenTabAction = z.infer<typeof OpenTabActionSchema>;

/** Guard Theme G: close a browser tab that is still open on a flagged site. */
export const CloseTabActionSchema = z.object({
  id: z.literal('close-tab'),
  tabId: z.string(),
  description: z.string().optional(),
});
export type CloseTabAction = z.infer<typeof CloseTabActionSchema>;

/** Guard Theme G: clear the browser's storage for an origin. */
export const ForgetOriginActionSchema = z.object({
  id: z.literal('forget-origin'),
  origin: z.string(),
  description: z.string().optional(),
});
export type ForgetOriginAction = z.infer<typeof ForgetOriginActionSchema>;

export const RemediationActionSchema = z.discriminatedUnion('id', [
  PauseSessionActionSchema,
  KillProcessGroupActionSchema,
  BootoutLaunchItemActionSchema,
  QuarantineFileActionSchema,
  RestoreFileActionSchema,
  RevokeMcpServerActionSchema,
  Chmod600ActionSchema,
  ReportIssueActionSchema,
  OpenInAgentsActionSchema,
  MuteActionSchema,
  UpdatePackageActionSchema,
  PinPackageActionSchema,
  RemovePackageActionSchema,
  OpenSystemSettingsActionSchema,
  CopyFixCommandActionSchema,
  MoveToVaultActionSchema,
  RedactLineActionSchema,
  RotateActionSchema,
  OpenTabActionSchema,
  CloseTabActionSchema,
  ForgetOriginActionSchema,
]);
export type RemediationAction = z.infer<typeof RemediationActionSchema>;

/**
 * Response actions that are part of the closed set but cannot run yet (Phase 120 Theme H). `open-in-agents`
 * needs Phase 121 Theme A's untrusted tagging so the finding can ride into a Chats thread without being read
 * as instructions. Its handler answers with this reason instead of half-working, and the view shows the
 * button disabled with it. Delete an entry when its dependency lands. (`revoke-mcp-server` left this table
 * with Phase 121 Theme C: it runs wherever the composer supplies the MCP allowlist.)
 */
export const REMEDIATION_PENDING: Readonly<Partial<Record<RemediationActionId, { reason: string; dependsOn: string }>>> = {
  'pin-package': {
    reason: 'Pinning an override is not run from the app yet; the finding names the version to pin. Update runs on a branch from the Guard tab.',
    dependsOn: 'Phase 122 Theme G follow-up',
  },
  rotate: { reason: 'Rotate the credential at its provider until Guard can open the page.', dependsOn: 'Phase 122 Theme G follow-up' },
  'open-in-agents': {
    reason:
      'Available once Phase 121 lands: a finding goes into a Chats thread only once it can be tagged untrusted (Phase 121 Theme A).',
    dependsOn: 'Phase 121 Theme A',
  },
};

/** The one label per action id, shared by the Vanguard view and the Guard tab. */
export const REMEDIATION_ACTION_LABEL: Record<RemediationActionId, string> = {
  'pause-session': 'Pause session',
  'kill-process-group': 'Kill process group',
  'bootout-launch-item': 'Unload launch item',
  'quarantine-file': 'Quarantine file',
  'restore-file': 'Restore file',
  'revoke-mcp-server': 'Revoke MCP server',
  'chmod-600': 'Restrict to owner (chmod 600)',
  'report-issue': 'Report issue',
  'open-in-agents': 'Open in Agents',
  mute: 'Mute',
  'update-package': 'Update package',
  'pin-package': 'Pin package',
  'remove-package': 'Remove package',
  'open-system-settings': 'Open System Settings',
  'copy-fix-command': 'Copy fix command',
  'move-to-vault': 'Move to vault',
  'redact-line': 'Redact line',
  rotate: 'Rotate credential',
  'open-tab': 'Open tab',
  'close-tab': 'Close tab',
  'forget-origin': 'Forget site data',
};

/** Actions that act without a confirm: they change nothing on the machine (Phase 120 Theme H). */
export const REMEDIATION_UNCONFIRMED: ReadonlySet<RemediationActionId> = new Set<RemediationActionId>(['mute', 'report-issue', 'copy-fix-command']);

/** Tooltips for the three findings-ledger status transitions, shared by Guardian and Guard. */
export const LEDGER_ACTION_TOOLTIP: Record<'acknowledge' | 'resolve' | 'reopen', string> = {
  acknowledge: 'Mark this finding as seen and under review — keeps it in the ledger without resolving it.',
  resolve: 'Mark this finding as fixed and close it in the ledger.',
  reopen: 'Return this finding to open status so it appears in active triage and sweeps again.',
};

/**
 * Exhaustive human explanation for a remediation action button tooltip.
 * Prefers the producer's explicit `action.description` when present.
 */
export function remediationActionTooltip(action: RemediationAction): string {
  const custom = action.description?.trim();
  if (custom) return custom;
  switch (action.id) {
    case 'pause-session':
      return `Pause agent session ${action.sessionId} so it stops issuing tool calls while you inspect this finding (asks to confirm first).`;
    case 'kill-process-group':
      return `Terminate process group for PID ${action.pid} to stop the flagged activity immediately (asks to confirm first).`;
    case 'bootout-launch-item':
      return `Unload launch item ${action.path} from ${action.domain} so it cannot keep running or restart at login (asks to confirm first).`;
    case 'quarantine-file':
      return `Move ${action.path} into Midnyte quarantine so it cannot execute while keeping a copy for review (asks to confirm first).`;
    case 'restore-file':
      return `Restore ${action.path} from quarantine back to its original location (asks to confirm first).`;
    case 'revoke-mcp-server':
      return `Revoke MCP server "${action.serverName}" from the trusted allowlist so agents can no longer call its tools (asks to confirm first).`;
    case 'chmod-600':
      return `Restrict file permissions on ${action.path} to owner read/write only (chmod 600) (asks to confirm first).`;
    case 'report-issue':
      return `Open a pre-filled issue report for "${action.title}" — changes nothing on your machine.`;
    case 'open-in-agents':
      return 'Open this finding in a new Agents chat thread as untrusted context for investigation.';
    case 'mute':
      return 'Mute this finding so it stops alerting in open views — changes nothing on your machine and can be reopened later.';
    case 'update-package':
      return `Update ${action.name} from ${action.from} to ${action.to} on a new branch and open a PR (asks to confirm first).`;
    case 'pin-package':
      return `Pin a dependency override for ${action.name} from ${action.from} to ${action.to} to remediate the advisory.`;
    case 'remove-package':
      return `Remove ${action.name}@${action.version} from the project on a new branch (asks to confirm first).`;
    case 'open-system-settings':
      return `Open macOS System Settings (${action.pane}) so you can change the setting directly (asks to confirm first).`;
    case 'copy-fix-command':
      return `Copy "${action.command}" to your clipboard so you can review and run it yourself — nothing is executed automatically.`;
    case 'move-to-vault':
      return `Import the plaintext secret in ${action.path}${action.line ? `:${action.line}` : ''} into Midnyte Vault (asks to confirm first).`;
    case 'redact-line':
      return `Blank out the exposed secret on line ${action.line} of ${action.path} (asks to confirm first).`;
    case 'rotate':
      return `Open ${action.url} to revoke and rotate the exposed credential at its provider.`;
    case 'open-tab':
      return `Open ${action.url} in the embedded browser so you can inspect the flagged site (asks to confirm first).`;
    case 'close-tab':
      return `Close the open browser tab (${action.tabId}) currently on the flagged site (asks to confirm first).`;
    case 'forget-origin':
      return `Clear cookies, cache, and stored browser data for ${action.origin} (asks to confirm first).`;
  }
}

export const FindingActionResultSchema = z.object({
  id: RemediationActionIdSchema,
  at: z.number().int().nonnegative(),
  ok: z.boolean(),
  error: z.string().optional(),
});
export type FindingActionResult = z.infer<typeof FindingActionResultSchema>;

// --- The central SecurityFinding schema --------------------------------------

export const SecurityFindingSchema = z.object({
  id: z.string(),
  fingerprint: z.string(),
  source: SecurityFindingSourceSchema,
  severity: SecurityFindingSeveritySchema,
  category: SecurityFindingCategorySchema,
  title: z.string(),
  detail: z.string(),
  evidence: z.array(EvidenceItemSchema),
  remediation: z.array(RemediationActionSchema),
  firstSeen: z.number().int().nonnegative(),
  lastSeen: z.number().int().nonnegative(),
  count: z.number().int().positive(),
  status: SecurityFindingStatusSchema,
  sessionId: z.string().optional(),
  repoId: z.string().optional(),
  actions: z.array(FindingActionResultSchema).optional(),
  resolvedBy: z.string().optional(),
});
export type SecurityFinding = z.infer<typeof SecurityFindingSchema>;

/** Payload shape when recording a new finding (id, timestamps, count and status defaulted if absent). */
export const NewSecurityFindingSchema = SecurityFindingSchema.partial({
  id: true,
  firstSeen: true,
  lastSeen: true,
  count: true,
  status: true,
});
export type NewSecurityFinding = z.infer<typeof NewSecurityFindingSchema>;

/**
 * Fingerprints for host-configuration findings more than one producer can raise (Vanguard's Apple-signals
 * sensor, Phase 120 D; the Guard loop's host check, Phase 122 D). Both use these, so the ledger dedupes
 * them into one open finding whichever notices first.
 */
export const CONFIG_FINDING_FINGERPRINTS = {
  gatekeeperDisabled: 'config:gatekeeper-disabled',
  sipDisabled: 'config:sip-disabled',
} as const;

// --- Guard sweep record (Phase 122 Theme A) ---------------------------------

export const SeverityCountsSchema = z.object({
  critical: z.number().int().nonnegative().default(0),
  high: z.number().int().nonnegative().default(0),
  medium: z.number().int().nonnegative().default(0),
  low: z.number().int().nonnegative().default(0),
  info: z.number().int().nonnegative().default(0),
});
export type SeverityCounts = z.infer<typeof SeverityCountsSchema>;

export const GuardSweepRecordSchema = z.object({
  id: z.string().min(1),
  startedAt: z.number().int().nonnegative(),
  endedAt: z.number().int().nonnegative(),
  checksRun: z.array(z.string()),
  inputsSkipped: z.record(z.string(), z.string()),
  counts: SeverityCountsSchema,
  findingsPath: z.string().optional(),
});
export type GuardSweepRecord = z.infer<typeof GuardSweepRecordSchema>;

