import { cloneElement, type ComponentType, type ReactElement, type ReactNode } from 'react';

export type SecurityTooltipProps = {
  label: ReactNode;
  side?: 'top' | 'bottom' | 'right';
  children: ReactElement<Record<string, unknown>>;
};

/**
 * Shared tooltip wrapper for security controls across Guardian and Guard.
 *
 * - When a portalled `TooltipComponent` (Studio's `<Tooltip>`) is provided, attaches no native
 *   `title=` (preventing double tooltips). For `disabled` controls, wraps in a focusable `<span>`
 *   so hover and keyboard focus still reveal the disabled reason in Chromium while preserving native
 *   `disabled` on the inner button.
 * - When `TooltipComponent` is omitted (standalone apps or unit tests without StudioProviders),
 *   falls back cleanly to a native `title` attribute directly on the child element.
 */
export function ControlTooltip({
  TooltipComponent,
  label,
  side = 'top',
  disabled = false,
  children,
}: {
  TooltipComponent?: ComponentType<SecurityTooltipProps>;
  label: string;
  side?: 'top' | 'bottom' | 'right';
  disabled?: boolean;
  children: ReactElement<Record<string, unknown>>;
}) {
  if (!TooltipComponent) {
    return cloneElement(children, { title: label || undefined });
  }
  if (disabled) {
    return (
      <TooltipComponent label={label} side={side}>
        <span
          tabIndex={0}
          className="inline-flex cursor-not-allowed rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&>*]:pointer-events-none"
        >
          {children}
        </span>
      </TooltipComponent>
    );
  }
  return (
    <TooltipComponent label={label} side={side}>
      {children}
    </TooltipComponent>
  );
}
