import { useEffect, useState, type ReactNode } from 'react';
import {
  LuChevronDown,
  LuChevronRight,
  LuPanelRightClose,
  LuPanelRightOpen,
  LuRotateCcw,
} from 'react-icons/lu';

import { useScenarioRequest } from '../scenario-events';

export type ParameterControlProps = {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  defaultValue?: number;
  onChange(value: number): void;
  /** Optional custom validation beyond min/max clamping. */
  validate?(n: number): boolean;
  /** Optional display formatter for the numeric input when not focused. */
  disabled?: boolean;
};

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/**
 * Reusable slider + numeric input pair with min/max/step, optional unit label, and individual
 * **Reset to default** button (Phase 158 Theme H).
 */
export function ParameterControl({
  label,
  value,
  min,
  max,
  step,
  unit,
  defaultValue,
  onChange,
  validate,
  disabled = false,
}: ParameterControlProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const parsed = draft === null ? value : Number(draft);
  const isInvalid =
    draft !== null &&
    (draft.trim() === '' || !Number.isFinite(parsed) || (validate !== undefined && !validate(parsed)));

  const commit = () => {
    if (draft === null) return;
    const raw = draft.trim();
    const n = Number(raw);
    setDraft(null);
    if (raw === '' || !Number.isFinite(n)) return;
    if (validate !== undefined && !validate(n)) return;
    onChange(clamp(n, min, max));
  };

  const canReset = defaultValue !== undefined && Math.abs(value - defaultValue) > 1e-12;

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="truncate font-medium text-foreground/90">{label}</span>
        <div className="flex items-center gap-1">
          <input
            aria-label={label}
            aria-invalid={isInvalid}
            type="number"
            min={min}
            max={max}
            step={step}
            disabled={disabled}
            value={draft ?? String(value)}
            onChange={(e) => {
              const next = e.target.value;
              setDraft(next);
              const n = Number(next);
              if (
                next.trim() !== '' &&
                Number.isFinite(n) &&
                n >= min &&
                n <= max &&
                (validate === undefined || validate(n))
              ) {
                onChange(n);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit();
              else if (e.key === 'Escape') setDraft(null);
            }}
            onBlur={commit}
            className={`w-16 rounded border bg-background px-1.5 py-0.5 text-right text-[11px] tabular-nums outline-none focus:ring-1 focus:ring-ring ${
              isInvalid ? 'border-destructive' : 'border-border'
            }`}
          />
          {unit && <span className="text-[10px] text-muted-foreground">{unit}</span>}
          {defaultValue !== undefined && (
            <button
              type="button"
              aria-label={`Reset ${label}`}
              title={`Reset ${label} to ${defaultValue}${unit ? ` ${unit}` : ''}`}
              disabled={disabled || !canReset}
              onClick={() => {
                setDraft(null);
                onChange(defaultValue);
              }}
              className="inline-flex size-5 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-30"
            >
              <LuRotateCcw className="size-3" />
            </button>
          )}
        </div>
      </div>
      <input
        aria-label={`${label} slider`}
        type="range"
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        value={clamp(value, min, max)}
        onChange={(e) => {
          setDraft(null);
          onChange(clamp(Number(e.target.value), min, max));
        }}
        className="h-1.5 w-full cursor-pointer accent-primary disabled:opacity-40"
      />
    </div>
  );
}

const STORAGE_PREFIX = 'midnite:simulator:inspector:';

function readStoredBool(key: string, fallback: boolean): boolean {
  try {
    const raw = window.localStorage.getItem(STORAGE_PREFIX + key);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
  } catch {
    // Ignore storage access errors in restricted contexts.
  }
  return fallback;
}

function writeStoredBool(key: string, value: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_PREFIX + key, String(value));
  } catch {
    // Ignore storage access errors.
  }
}

export type InspectorSectionProps = {
  title: string;
  /** Optional storage suffix so section collapse state persists across mounts. */
  storageKey?: string;
  defaultOpen?: boolean;
  badge?: string;
  children: ReactNode;
};

/** Collapsible parameter group inside the docked inspector drawer. */
export function InspectorSection({
  title,
  storageKey,
  defaultOpen = true,
  badge,
  children,
}: InspectorSectionProps) {
  const [open, setOpen] = useState<boolean>(() =>
    storageKey ? readStoredBool(`section:${storageKey}`, defaultOpen) : defaultOpen,
  );

  const toggle = () => {
    setOpen((prev) => {
      const next = !prev;
      if (storageKey) writeStoredBool(`section:${storageKey}`, next);
      return next;
    });
  };

  return (
    <section className="rounded-md border border-border/70 bg-background/40">
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className="flex w-full items-center gap-1.5 px-2.5 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground"
      >
        {open ? <LuChevronDown className="size-3.5 shrink-0" /> : <LuChevronRight className="size-3.5 shrink-0" />}
        <span className="truncate">{title}</span>
        {badge && (
          <span className="ml-auto rounded bg-muted px-1.5 py-0.5 text-[10px] font-normal normal-case tracking-normal text-muted-foreground tabular-nums">
            {badge}
          </span>
        )}
      </button>
      {open && <div className="flex flex-col gap-2.5 border-t border-border/50 p-2.5">{children}</div>}
    </section>
  );
}

export type InspectorDrawerProps = {
  /** Accessible label for the `<aside>` drawer. */
  label: string;
  /** Storage key used to remember open/collapsed state. */
  storageKey: string;
  /** Optional header title shown inside the drawer. */
  title?: string;
  defaultOpen?: boolean;
  className?: string;
  children: ReactNode;
};

/**
 * Docked, toggleable right-hand inspector drawer (Phase 158 Theme H). Remembers its open/collapsed
 * state in `localStorage`.
 */
export function InspectorDrawer({
  label,
  storageKey,
  title = 'Inspector',
  defaultOpen = true,
  className,
  children,
}: InspectorDrawerProps) {
  const [open, setOpen] = useState<boolean>(() => readStoredBool(`drawer:${storageKey}`, defaultOpen));

  // A scenario asked for from outside is loaded by the panel inside this drawer, so a collapsed drawer opens for it.
  const scenarioWanted = useScenarioRequest() !== null;
  useEffect(() => {
    if (scenarioWanted) setOpen(true);
  }, [scenarioWanted]);

  useEffect(() => {
    writeStoredBool(`drawer:${storageKey}`, open);
  }, [storageKey, open]);

  if (!open) {
    return (
      <div className="flex shrink-0 flex-col items-center border-l border-border bg-card/60 py-2 px-1">
        <button
          type="button"
          aria-label={`Open ${label}`}
          aria-expanded={false}
          title={`Open ${title}`}
          onClick={() => setOpen(true)}
          className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <LuPanelRightOpen className="size-4" />
        </button>
      </div>
    );
  }

  return (
    <aside
      aria-label={label}
      className={`flex w-76 shrink-0 flex-col border-l border-border bg-card/50 text-sm ${className ?? ''}`}
    >
      <div className="flex items-center justify-between border-b border-border/70 px-3 py-1.5">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{title}</span>
        <button
          type="button"
          aria-label={`Collapse ${label}`}
          aria-expanded={true}
          title={`Collapse ${title}`}
          onClick={() => setOpen(false)}
          className="inline-flex size-6 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <LuPanelRightClose className="size-3.5" />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-2.5">{children}</div>
    </aside>
  );
}
