import { Collapse } from '@bilo-io/ui';
import {
  bridge,
  ControlTooltip,
  FindingActionButton,
  SEVERITY_STYLE,
  SeverityAccordion,
  SeverityBadge,
  useFrameChrome,
} from '@midnite/studio-frame';
import {
  DEFAULT_GUARD_SWEEP_CONFIG,
  guardFixPrompt,
  LEDGER_ACTION_TOOLTIP,
  REMEDIATION_ACTION_LABEL,
  REMEDIATION_PENDING,
  REMEDIATION_UNCONFIRMED,
  remediationActionTooltip,
  selectSweepFindings,
  type GuardSweepCap,
  type GuardSweepConfig,
  type GuardSweepMode,
  type GuardSweepRotate,
  type GuardSweepScope,
  type LoopRunRecord,
  type RemediationAction,
  type SecurityFinding,
  type SecurityFindingSeverity,
  type SecurityFindingStatus,
} from '@midnite/studio-shared';
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
  LuChevronsUpDown,
  LuClipboardCopy,
  LuNetwork,
  LuRefreshCw,
  LuRotateCcw,
  LuShieldAlert,
  LuShieldCheck,
  LuSlidersHorizontal,
  LuSparkles,
  LuX,
} from 'react-icons/lu';

import {
  categoriesOf,
  DEFAULT_GUARD_FILTER,
  filterGuardFindings,
  groupBySeverity,
  isNewSinceLastSweep,
  type GuardFindingFilter,
} from './guard-findings-model';
import { useLoopsHost } from './host';
import { countBySeverity, useGuardFindings, worstSeverity } from './use-guard-findings';

const FIX_WITH_AGENT_TOOLTIP =
  'Start an AI agent session scoped to this finding. Works on a new branch and opens a PR for review — never pushes to main.';

const MODE_LABEL: Record<GuardSweepMode, string> = {
  fleet: 'Fleet',
  swarm: 'Swarm',
};

const SCOPE_LABEL: Record<GuardSweepScope, string> = {
  'critical-high': 'Critical & High',
  critical: 'Critical only',
  visible: 'Visible',
  'all-open': 'All open',
};

export type GuardFindingsFlyoutProps = {
  open: boolean;
  onClose: () => void;
  triggerRef?: RefObject<HTMLButtonElement | null>;
  runs?: readonly LoopRunRecord[];
  onFixWithAgent?: ((finding: SecurityFinding) => void) | undefined;
  onSweepFindings?: ((findings: readonly SecurityFinding[], config: GuardSweepConfig) => Promise<boolean>) | undefined;
};

/**
 * The Guard tab's findings rendered in a glassy blurred Flyout anchored to the
 * top-right trigger pill (`origin-top-right`), matching Guardian Findings' visual
 * system (color-coded collapsible severity accordions, Guardian action tones & icons,
 * AI gradient-border "Fix with agent", exhaustive tooltips, and `/midnite-agents`
 * "Sweep now" with defaults + optional parameter drawer).
 */
function useFallbackEscapeDismiss(active: boolean, onDismiss: () => void): void {
  const latest = useRef(onDismiss);
  latest.current = onDismiss;
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      event.preventDefault();
      latest.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active]);
}

export function GuardFindingsFlyout({
  open,
  onClose,
  triggerRef,
  runs = [],
  onFixWithAgent,
  onSweepFindings,
}: GuardFindingsFlyoutProps) {
  const { findings, loaded } = useGuardFindings();
  const { Tooltip, useDismiss = useFallbackEscapeDismiss } = useLoopsHost();
  const flyoutRef = useRef<HTMLDivElement>(null);
  const wasOpenRef = useRef(false);
  const [rescanning, setRescanning] = useState(false);
  const [sweepingAgents, setSweepingAgents] = useState(false);
  const [sweepConfig, setSweepConfig] = useState<GuardSweepConfig>(DEFAULT_GUARD_SWEEP_CONFIG);
  const [configOpen, setConfigOpen] = useState(false);
  const [headerNote, setHeaderNote] = useState<string | null>(null);
  const [filter, setFilter] = useState<GuardFindingFilter>(DEFAULT_GUARD_FILTER);
  const [toggled, setToggled] = useState<Partial<Record<SecurityFindingSeverity, boolean>>>({});

  const openFindings = useMemo(() => filterGuardFindings(findings, DEFAULT_GUARD_FILTER), [findings]);
  const visible = useMemo(() => filterGuardFindings(findings, filter), [findings, filter]);
  const groups = useMemo(() => groupBySeverity(visible), [visible]);
  const categories = useMemo(() => categoriesOf(findings), [findings]);
  const scopedFindings = useMemo(
    () => selectSweepFindings(openFindings, visible, sweepConfig.scope),
    [openFindings, visible, sweepConfig.scope],
  );
  const worst = useMemo(() => worstSeverity(countBySeverity(openFindings)), [openFindings]);

  const hasCriticalOrHigh = useMemo(
    () => groups.some((g) => g.severity === 'critical' || g.severity === 'high'),
    [groups],
  );
  const isGroupOpen = useCallback(
    (severity: SecurityFindingSeverity, index: number): boolean =>
      toggled[severity] ?? (hasCriticalOrHigh ? severity === 'critical' || severity === 'high' : index === 0),
    [toggled, hasCriticalOrHigh],
  );
  const allExpanded = groups.length > 0 && groups.every((g, i) => isGroupOpen(g.severity, i));

  const handleClose = useCallback(() => {
    onClose();
    triggerRef?.current?.focus();
  }, [onClose, triggerRef]);

  useDismiss(open, handleClose, { layer: 'popover' });

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      flyoutRef.current?.focus({ preventScroll: true });
    }
    wasOpenRef.current = open;
  }, [open]);

  const rescanNow = useCallback((): void => {
    setRescanning(true);
    setHeaderNote(null);
    void Promise.resolve(bridge()?.guardSweepNow?.())
      .then((r) => setHeaderNote(r && !r.ok ? (r.message ?? 'The local security scan did not run.') : 'Local security scan finished.'))
      .catch(() => setHeaderNote('The local security scan did not run.'))
      .finally(() => setRescanning(false));
  }, []);

  const launchSweep = useCallback(async (): Promise<void> => {
    if (!onSweepFindings || scopedFindings.length === 0 || sweepingAgents) return;
    setSweepingAgents(true);
    setHeaderNote(null);
    try {
      const ok = await onSweepFindings(scopedFindings, sweepConfig);
      setHeaderNote(
        ok
          ? `Launched /midnite-agents (${sweepConfig.mode}) for ${scopedFindings.length} finding${scopedFindings.length === 1 ? '' : 's'}. Agents work on branches and open PRs for review.`
          : 'Could not launch /midnite-agents sweep.',
      );
      if (ok) setConfigOpen(false);
    } finally {
      setSweepingAgents(false);
    }
  }, [onSweepFindings, scopedFindings, sweepConfig, sweepingAgents]);

  const toggleAllGroups = useCallback(() => {
    const nextOpen = !allExpanded;
    const patch: Partial<Record<SecurityFindingSeverity, boolean>> = {};
    for (const g of groups) patch[g.severity] = nextOpen;
    setToggled((prev) => ({ ...prev, ...patch }));
  }, [allExpanded, groups]);

  const sweepDisabled = !onSweepFindings || scopedFindings.length === 0 || sweepingAgents;
  const rotateLabel = sweepConfig.autoRotatePercent === 0 ? 'off' : `${sweepConfig.autoRotatePercent}%`;
  const sweepTooltip = !onSweepFindings
    ? 'Select a repository first to sweep findings with /midnite-agents.'
    : scopedFindings.length === 0
      ? 'No open findings match the current sweep scope.'
      : sweepingAgents
        ? 'Launching /midnite-agents sweep…'
        : `Launch /midnite-agents to tackle ${scopedFindings.length} finding${scopedFindings.length === 1 ? '' : 's'} on separate branches and open PRs — ${sweepConfig.useDefaults ? 'starts immediately with current defaults' : 'opens interactive setup'} (${MODE_LABEL[sweepConfig.mode]} · ${SCOPE_LABEL[sweepConfig.scope]} · ${sweepConfig.cap} cap · ${rotateLabel} rotate). Click the gear button to customize parameters.`;

  return (
    <>
      <div
        data-testid="guard-findings-scrim"
        aria-hidden="true"
        onClick={onClose}
        className={`absolute inset-0 z-10 bg-background/25 transition-opacity duration-150 ease-out motion-reduce:transition-none ${
          open ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
        }`}
      />
      <div
        ref={flyoutRef}
        tabIndex={-1}
        data-testid="guard-findings-flyout"
        role={open ? 'dialog' : undefined}
        aria-label={open ? 'Guard findings' : undefined}
        aria-hidden={!open}
        inert={!open}
        className={`absolute inset-2.5 z-20 flex flex-col overflow-hidden rounded-xl border border-border/75 bg-popover/80 text-popover-foreground shadow-2xl backdrop-blur-xl ring-1 ring-foreground/5 origin-top-right transition-[transform,opacity] duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] focus:outline-none dark:bg-popover/75 dark:ring-white/10 motion-reduce:transition-none motion-reduce:transform-none ${
          open ? 'pointer-events-auto scale-100 opacity-100' : 'pointer-events-none scale-[0.88] opacity-0'
        }`}
      >
        {/* Sticky header */}
        <header className="shrink-0 border-b border-border/70 bg-popover/50 px-3 py-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <div className="flex min-w-0 items-center gap-1.5">
              <LuShieldAlert
                aria-hidden
                className={`h-4 w-4 shrink-0 ${worst ? SEVERITY_STYLE[worst].text : 'text-muted-foreground'}`}
              />
              <h3 className="text-xs font-semibold text-foreground">Findings</h3>
              <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-foreground">
                {visible.length}
              </span>
            </div>
            <div className="ml-auto flex min-w-0 flex-wrap items-center gap-1">
              <ControlTooltip
                TooltipComponent={Tooltip}
                label={
                  rescanning
                    ? 'Security scan in progress…'
                    : "Re-run Guard's local security checks now (CVEs, secrets, host config, sites) to refresh findings. Runs locally without launching an agent."
                }
                side="top"
                disabled={rescanning}
              >
                <FindingActionButton
                  tone="neutral"
                  icon={LuRefreshCw}
                  size="xs"
                  disabled={rescanning}
                  onClick={rescanNow}
                  aria-label="Rescan"
                  className={rescanning ? '[&>svg]:animate-spin motion-reduce:[&>svg]:animate-none' : ''}
                >
                  {rescanning ? 'Scanning…' : 'Rescan'}
                </FindingActionButton>
              </ControlTooltip>
              <div className="inline-flex items-stretch">
                <ControlTooltip
                  TooltipComponent={Tooltip}
                  label={sweepTooltip}
                  side="top"
                  disabled={sweepDisabled}
                >
                  <FindingActionButton
                    tone="fix"
                    icon={LuNetwork}
                    size="xs"
                    disabled={sweepDisabled}
                    onClick={() => void launchSweep()}
                    className="rounded-r-none border-r-0"
                  >
                    {sweepingAgents ? 'Launching…' : 'Sweep now'}
                  </FindingActionButton>
                </ControlTooltip>
                <ControlTooltip
                  TooltipComponent={Tooltip}
                  label="Configure /midnite-agents sweep parameters (Fleet vs Swarm, severity scope, subagent cap, auto-rotate, or interactive setup)."
                  side="top"
                >
                  <FindingActionButton
                    tone="fix"
                    icon={LuSlidersHorizontal}
                    size="xs"
                    aria-label="Configure sweep"
                    aria-expanded={configOpen}
                    onClick={() => setConfigOpen((v) => !v)}
                    className="rounded-l-none px-1.5"
                  >
                    <span className="sr-only">Configure sweep</span>
                  </FindingActionButton>
                </ControlTooltip>
              </div>
              <ControlTooltip TooltipComponent={Tooltip} label="Close Findings (Esc)" side="top">
                <button
                  type="button"
                  aria-label="Close Findings"
                  onClick={handleClose}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-transparent text-muted-foreground transition-colors hover:border-border hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
                >
                  <LuX aria-hidden className="h-3.5 w-3.5" />
                </button>
              </ControlTooltip>
            </div>
          </div>

          {/* Filter & accordion bar */}
          <div className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5 text-[10px]">
            <ControlTooltip
              TooltipComponent={Tooltip}
              label="Filter findings by category (vulnerabilities, secrets, config, agents, and more)."
              side="top"
            >
              <select
                aria-label="Filter by category"
                value={filter.category}
                onChange={(e) => setFilter({ ...filter, category: e.target.value as GuardFindingFilter['category'] })}
                className="min-w-0 max-w-full rounded-md border border-border bg-background/80 px-1.5 py-0.5 text-[11px] text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="all">All categories</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </ControlTooltip>
            <ControlTooltip
              TooltipComponent={Tooltip}
              label="Show only open findings, or include resolved and muted findings."
              side="top"
            >
              <select
                aria-label="Filter by status"
                value={filter.status}
                onChange={(e) => setFilter({ ...filter, status: e.target.value as GuardFindingFilter['status'] })}
                className="min-w-0 rounded-md border border-border bg-background/80 px-1.5 py-0.5 text-[11px] text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="open">Open</option>
                <option value="all">All</option>
              </select>
            </ControlTooltip>
            {groups.length > 0 ? (
              <ControlTooltip
                TooltipComponent={Tooltip}
                label={allExpanded ? 'Collapse all severity groups' : 'Expand all severity groups'}
                side="top"
              >
                <button
                  type="button"
                  onClick={toggleAllGroups}
                  className="ml-auto shrink-0 inline-flex items-center gap-1 rounded-md border border-border/70 bg-background/70 px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
                >
                  <LuChevronsUpDown aria-hidden className="h-3 w-3 shrink-0" />
                  {allExpanded ? 'Collapse all' : 'Expand all'}
                </button>
              </ControlTooltip>
            ) : null}
          </div>

          {/* Optional inline /midnite-agents Sweep configuration drawer */}
          <Collapse open={configOpen} className="grid-cols-1 [&>*]:min-w-0">
            <div
              data-testid="guard-sweep-config"
              className="mt-2 flex min-w-0 flex-col gap-2 rounded-lg border border-border/80 bg-background/80 p-2.5 text-[11px]"
            >
              <p className="text-[10px] font-medium text-muted-foreground">
                Configure <span className="font-mono text-foreground">/midnite-agents</span> sweep parameters
              </p>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex min-w-0 flex-col gap-0.5 text-[10px] text-muted-foreground">
                  Mode
                  <select
                    aria-label="Sweep mode"
                    value={sweepConfig.mode}
                    onChange={(e) => setSweepConfig((c) => ({ ...c, mode: e.target.value as GuardSweepMode }))}
                    className="min-w-0 rounded-md border border-border bg-background px-1.5 py-1 text-[11px] text-foreground"
                  >
                    <option value="fleet">Fleet (parallel)</option>
                    <option value="swarm">Swarm (staged)</option>
                  </select>
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  Scope
                  <select
                    aria-label="Sweep scope"
                    value={sweepConfig.scope}
                    onChange={(e) => setSweepConfig((c) => ({ ...c, scope: e.target.value as GuardSweepScope }))}
                    className="rounded-md border border-border bg-background px-1.5 py-1 text-[11px] text-foreground"
                  >
                    <option value="critical-high">Critical &amp; High</option>
                    <option value="critical">Critical only</option>
                    <option value="visible">Visible ({visible.length})</option>
                    <option value="all-open">All open ({openFindings.length})</option>
                  </select>
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  Subagent cap
                  <select
                    aria-label="Subagent cap"
                    value={String(sweepConfig.cap)}
                    onChange={(e) =>
                      setSweepConfig((c) => ({
                        ...c,
                        cap: (e.target.value === 'auto' ? 'auto' : Number(e.target.value)) as GuardSweepCap,
                      }))
                    }
                    className="rounded-md border border-border bg-background px-1.5 py-1 text-[11px] text-foreground"
                  >
                    <option value="auto">Auto</option>
                    <option value="2">2</option>
                    <option value="3">3</option>
                    <option value="4">4</option>
                  </select>
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  Auto-rotate
                  <select
                    aria-label="Auto-rotate"
                    value={String(sweepConfig.autoRotatePercent)}
                    onChange={(e) =>
                      setSweepConfig((c) => ({
                        ...c,
                        autoRotatePercent: Number(e.target.value) as GuardSweepRotate,
                      }))
                    }
                    className="rounded-md border border-border bg-background px-1.5 py-1 text-[11px] text-foreground"
                  >
                    <option value="50">50%</option>
                    <option value="40">40%</option>
                    <option value="60">60%</option>
                    <option value="0">Off</option>
                  </select>
                </label>
              </div>
              <label className="flex items-center gap-1.5 text-[11px] text-foreground">
                <input
                  type="checkbox"
                  checked={sweepConfig.useDefaults}
                  onChange={(e) => setSweepConfig((c) => ({ ...c, useDefaults: e.target.checked }))}
                  className="rounded border-border"
                />
                Start immediately with defaults (skip interview)
              </label>
              <div className="flex items-center gap-1.5 pt-0.5">
                <ControlTooltip
                  TooltipComponent={Tooltip}
                  label="Launch /midnite-agents with the parameters selected above. Works on branches and opens PRs for review."
                  side="top"
                  disabled={sweepDisabled}
                >
                  <FindingActionButton
                    tone="fix"
                    icon={LuNetwork}
                    size="xs"
                    disabled={sweepDisabled}
                    onClick={() => void launchSweep()}
                  >
                    Sweep {scopedFindings.length} finding{scopedFindings.length === 1 ? '' : 's'} now
                  </FindingActionButton>
                </ControlTooltip>
                <ControlTooltip
                  TooltipComponent={Tooltip}
                  label="Restore default /midnite-agents sweep parameters (Fleet, Critical & High, auto cap, 50% auto-rotate, immediate start)."
                  side="top"
                >
                  <FindingActionButton
                    tone="neutral"
                    icon={LuRotateCcw}
                    size="xs"
                    onClick={() => setSweepConfig(DEFAULT_GUARD_SWEEP_CONFIG)}
                  >
                    Reset
                  </FindingActionButton>
                </ControlTooltip>
              </div>
            </div>
          </Collapse>

          {headerNote ? (
            <p role="status" className="mt-1.5 text-[11px] text-muted-foreground">
              {headerNote}
            </p>
          ) : null}
        </header>

        {/* Scrollable findings body */}
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto p-2.5">
          {!loaded ? (
            <p className="py-6 text-center text-xs text-muted-foreground">Loading findings…</p>
          ) : groups.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border/70 p-6 text-center">
              <LuShieldCheck aria-hidden className="h-6 w-6 text-muted-foreground" />
              <p className="text-xs text-muted-foreground">No findings from the last sweep.</p>
            </div>
          ) : (
            <div className="flex min-w-0 flex-col gap-2">
              {groups.map((g, index) => {
                const newCount = g.findings.filter(isNewSinceLastSweep).length;
                const expanded = isGroupOpen(g.severity, index);
                return (
                  <SeverityAccordion
                    key={g.severity}
                    severity={g.severity}
                    count={g.findings.length}
                    newCount={newCount}
                    open={expanded}
                    onToggle={() =>
                      setToggled((prev) => ({
                        ...prev,
                        [g.severity]: !expanded,
                      }))
                    }
                    TooltipComponent={Tooltip}
                  >
                    <div className="flex min-w-0 flex-col gap-1">
                      {g.findings.map((f) => (
                        <FindingRow
                          key={f.id}
                          finding={f}
                          fixRun={latestFixRun(runs, f.fingerprint)}
                          {...(onFixWithAgent ? { onFixWithAgent } : {})}
                        />
                      ))}
                    </div>
                  </SeverityAccordion>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

/** The newest *Fix with agent* run scoped to this finding, if one was started. */
function latestFixRun(runs: readonly LoopRunRecord[], fingerprint: string): LoopRunRecord | undefined {
  return runs.filter((r) => r.findingFingerprint === fingerprint).sort((a, b) => b.startedAt - a.startedAt)[0];
}

function FindingRow({
  finding,
  fixRun,
  onFixWithAgent,
}: {
  finding: SecurityFinding;
  fixRun?: LoopRunRecord | undefined;
  onFixWithAgent?: ((finding: SecurityFinding) => void) | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const dialogs = useFrameChrome().useDialogs();
  const Tooltip = useLoopsHost().Tooltip;

  const act = useCallback(
    async (action: RemediationAction, confirmed?: string): Promise<void> => {
      const result = await bridge()?.vanguard?.findings?.act({ findingId: finding.id, action, ...(confirmed ? { confirmed } : {}) });
      if (!result) return;
      if (!result.ok) setMessage('message' in result && typeof result.message === 'string' ? result.message : 'That did not go through.');
      else setMessage(result.value.unavailable?.reason ?? result.value.detail ?? null);
    },
    [finding.id],
  );

  const setStatus = useCallback(
    async (status: SecurityFindingStatus): Promise<void> => {
      setMessage(null);
      const result = await bridge()?.vanguard?.findings?.setStatus({ id: finding.id, status });
      if (result && !result.ok) {
        setMessage('message' in result && typeof result.message === 'string' ? result.message : 'That did not go through.');
      }
    },
    [finding.id],
  );

  const run = useCallback(
    async (action: RemediationAction): Promise<void> => {
      setMessage(null);
      if (action.id === 'copy-fix-command') {
        await navigator.clipboard?.writeText(action.command).catch(() => undefined);
        setMessage('Copied. Run it in a terminal.');
        return;
      }
      const pending = REMEDIATION_PENDING[action.id];
      if (pending) {
        setMessage(pending.reason);
        return;
      }
      if (REMEDIATION_UNCONFIRMED.has(action.id)) return act(action);
      const preview = await bridge()?.vanguard?.findings?.preview({ findingId: finding.id, action });
      if (!preview) return;
      if (!preview.ok) {
        setMessage('message' in preview && typeof preview.message === 'string' ? preview.message : 'That did not go through.');
        return;
      }
      const radius = preview.value;
      if (radius.unavailable) {
        setMessage(radius.unavailable.reason);
        return;
      }
      dialogs.confirm({
        title: radius.title,
        body: radius.summary,
        confirmLabel: radius.confirmLabel,
        danger: true,
        blastRadius: null,
        warnings: [...radius.dies.map((l) => `Stops: ${l}`), ...radius.moves.map((l) => `Moves: ${l}`), ...radius.pauses.map((l) => `Pauses: ${l}`), ...radius.warnings],
        onConfirm: () => void act(action, radius.digest),
      });
    },
    [act, dialogs, finding.id],
  );

  return (
    <div className="min-w-0 rounded-md border border-border/60 bg-background/60 px-2 py-1.5">
      <ControlTooltip
        TooltipComponent={Tooltip}
        label={`${finding.title} — click to ${open ? 'hide' : 'view'} details, evidence, and remediation actions.`}
        side="top"
      >
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex w-full min-w-0 items-center gap-1.5 text-left text-[11px] text-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
        >
          <span className="shrink-0 rounded border border-border/60 bg-muted/70 px-1.5 py-0.5 text-[9px] font-medium text-muted-foreground">
            {finding.category}
          </span>
          <span className="min-w-0 flex-1 truncate font-medium">{finding.title}</span>
          {isNewSinceLastSweep(finding) ? (
            <span className="shrink-0 rounded-full border border-primary/30 bg-primary/15 px-1.5 py-0.5 text-[9px] font-semibold text-primary">
              new
            </span>
          ) : null}
          {finding.count > 1 ? (
            <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 font-mono text-[9px] tabular-nums text-muted-foreground">
              ×{finding.count}
            </span>
          ) : null}
        </button>
      </ControlTooltip>
      {open ? (
        <div className="mt-1.5 min-w-0 space-y-2 rounded-md border border-border/50 bg-muted/40 p-2 text-[11px] text-muted-foreground">
          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
            <SeverityBadge severity={finding.severity} />
            <span>
              {finding.category} · seen {finding.count}× · {finding.status}
            </span>
          </div>
          <p className="break-words text-foreground/90">{finding.detail}</p>
          {finding.evidence.length > 0 ? (
            <ul className="space-y-0.5 font-mono text-[10px]">
              {finding.evidence.map((e, i) => (
                <li key={i} className="break-all">
                  {e.kind === 'path'
                    ? e.path
                    : e.kind === 'host'
                      ? `${e.host}${e.port ? `:${e.port}` : ''}`
                      : e.kind === 'pid'
                        ? `pid ${e.pid} ${e.command ?? ''}`
                        : e.kind === 'command'
                          ? [e.command, ...(e.args ?? [])].join(' ')
                          : `${e.algorithm} ${e.value}`}
                </li>
              ))}
            </ul>
          ) : null}
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {finding.remediation.map((a, i) => {
              const pending = REMEDIATION_PENDING[a.id];
              const disabled = Boolean(pending);
              return (
                <ControlTooltip
                  key={`${a.id}-${i}`}
                  TooltipComponent={Tooltip}
                  label={pending ? pending.reason : remediationActionTooltip(a)}
                  side="top"
                  disabled={disabled}
                >
                  <FindingActionButton
                    action={a.id}
                    size="xs"
                    disabled={disabled}
                    onClick={() => void run(a)}
                  >
                    {REMEDIATION_ACTION_LABEL[a.id]}
                  </FindingActionButton>
                </ControlTooltip>
              );
            })}
            <ControlTooltip
              TooltipComponent={Tooltip}
              label="Copy a scoped remediation prompt for this finding (fenced as untrusted data) to paste into any agent session."
              side="top"
            >
              <FindingActionButton
                tone="neutral"
                icon={LuClipboardCopy}
                size="xs"
                onClick={() =>
                  void navigator.clipboard
                    ?.writeText(guardFixPrompt(finding))
                    .then(() => setMessage('Prompt copied: paste it into a Guard run with Report only off.'))
                }
              >
                Copy agent prompt
              </FindingActionButton>
            </ControlTooltip>
            <ControlTooltip
              TooltipComponent={Tooltip}
              label={
                onFixWithAgent
                  ? FIX_WITH_AGENT_TOOLTIP
                  : 'Select a repository first to fix this finding with an agent.'
              }
              side="top"
              disabled={!onFixWithAgent}
            >
              <FindingActionButton
                tone="ai"
                icon={LuSparkles}
                size="xs"
                disabled={!onFixWithAgent}
                onClick={() => {
                  if (!onFixWithAgent) return;
                  onFixWithAgent(finding);
                  setMessage('Started an agent run scoped to this finding. It works on a branch and opens a PR; read it before merging.');
                }}
              >
                Fix with agent
              </FindingActionButton>
            </ControlTooltip>
            {finding.status !== 'acknowledged' && finding.status !== 'resolved' ? (
              <ControlTooltip TooltipComponent={Tooltip} label={LEDGER_ACTION_TOOLTIP.acknowledge} side="top">
                <FindingActionButton
                  action="acknowledge"
                  size="xs"
                  onClick={() => void setStatus('acknowledged')}
                >
                  Acknowledge
                </FindingActionButton>
              </ControlTooltip>
            ) : null}
            {finding.status !== 'resolved' ? (
              <ControlTooltip TooltipComponent={Tooltip} label={LEDGER_ACTION_TOOLTIP.resolve} side="top">
                <FindingActionButton
                  action="resolve"
                  size="xs"
                  onClick={() => void setStatus('resolved')}
                >
                  Resolve
                </FindingActionButton>
              </ControlTooltip>
            ) : (
              <ControlTooltip TooltipComponent={Tooltip} label={LEDGER_ACTION_TOOLTIP.reopen} side="top">
                <FindingActionButton
                  action="reopen"
                  size="xs"
                  onClick={() => void setStatus('open')}
                >
                  Reopen
                </FindingActionButton>
              </ControlTooltip>
            )}
          </div>
          {fixRun ? (
            <p className="text-[10px] text-muted-foreground">
              Agent run {fixRun.status} (started {new Date(fixRun.startedAt).toLocaleString()}).
            </p>
          ) : null}
          {message ? (
            <p role="status" className="text-[10px] text-foreground">
              {message}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
