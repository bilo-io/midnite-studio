import { LuCheck, LuTriangleAlert } from 'react-icons/lu';

import { FOCUS_RING } from './ui';

export interface WizardStep {
  id: string;
  label: string;
  count?: number | undefined;
  complete: boolean;
  invalid: boolean;
}

const stateLabel = (step: WizardStep): string => (step.invalid ? ', has errors' : step.complete ? ', complete' : '');

/** The named steps above the page. When `narrow`, only the current step shows its name. */
export function WizardSteps({
  steps,
  current,
  onSelect,
  narrow,
}: {
  steps: WizardStep[];
  current: number;
  onSelect: (index: number) => void;
  narrow: boolean;
}) {
  return (
    <nav aria-label="Builder steps" className="sticky top-0 z-10 border-b border-border/60 bg-background/95 py-1">
      <ol className="flex items-center gap-1 overflow-x-auto p-0.5">
        {steps.map((step, index) => {
          const active = index === current;
          return (
            <li key={step.id} className="flex flex-1 items-center gap-1 last:flex-none">
              <button
                type="button"
                data-testid={`builder-step-${step.id}`}
                data-state={step.invalid ? 'error' : step.complete ? 'complete' : 'todo'}
                aria-current={active ? 'step' : undefined}
                aria-label={`${step.label}${stateLabel(step)}${step.count ? `, ${step.count} chosen` : ''}`}
                onClick={() => onSelect(index)}
                className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-1.5 py-1 text-xs transition-colors motion-reduce:transition-none ${FOCUS_RING} ${
                  active ? 'bg-accent font-medium text-foreground' : 'text-muted-foreground hover:bg-accent/40 hover:text-foreground'
                }`}
              >
                <span
                  aria-hidden
                  className={`grid h-5 w-5 place-items-center rounded-full border text-[10px] tabular-nums ${
                    step.invalid
                      ? 'border-destructive text-destructive'
                      : active
                        ? 'border-primary bg-primary text-primary-foreground'
                        : step.complete
                          ? 'border-primary text-primary'
                          : 'border-border'
                  }`}
                >
                  {step.invalid ? <LuTriangleAlert className="h-3 w-3" /> : step.complete && !active ? <LuCheck className="h-3 w-3" /> : index + 1}
                </span>
                {!narrow || active ? <span>{step.label}</span> : null}
                {step.count && !narrow ? <span className="rounded-full bg-muted px-1.5 text-[10px] tabular-nums">{step.count}</span> : null}
              </button>
              {index < steps.length - 1 ? <span aria-hidden className="h-px min-w-2 flex-1 bg-border" /> : null}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** One dot per page, under it. The current one is wider. */
export function WizardDots({ steps, current, onSelect }: { steps: WizardStep[]; current: number; onSelect: (index: number) => void }) {
  return (
    <div role="group" aria-label="Builder pages" className="flex items-center justify-center">
      {steps.map((step, index) => (
        <button
          key={step.id}
          type="button"
          data-testid={`builder-dot-${step.id}`}
          aria-label={`Page ${index + 1} of ${steps.length}: ${step.label}${stateLabel(step)}`}
          aria-current={index === current ? 'step' : undefined}
          onClick={() => onSelect(index)}
          className={`grid h-4 min-w-4 place-items-center rounded-full px-1 ${FOCUS_RING}`}
        >
          <span
            aria-hidden
            className={`h-1.5 rounded-full transition-all motion-reduce:transition-none ${index === current ? 'w-4' : 'w-1.5'} ${
              step.invalid ? 'bg-destructive' : index === current ? 'bg-primary' : 'bg-muted-foreground/40'
            }`}
          />
        </button>
      ))}
    </div>
  );
}
