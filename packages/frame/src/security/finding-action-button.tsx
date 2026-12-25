import type { ComponentPropsWithRef, ReactNode } from 'react';
import type { IconType } from 'react-icons';

import {
  ACTION_STYLE,
  AI_ACTION_CLASS,
  AI_DISABLED_CLASS,
  TONE_CLASS,
  type ActionTone,
  type VanguardActionId,
} from './finding-action-style';

const BASE =
  'inline-flex items-center rounded-md border font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none';

const SIZE_CLASS = {
  sm: { button: 'gap-1.5 px-2.5 py-1.5 text-xs', icon: 'h-3.5 w-3.5 shrink-0' },
  xs: { button: 'gap-1 px-2 py-1 text-[11px]', icon: 'h-3 w-3 shrink-0' },
} as const;

export type FindingActionButtonProps = Omit<ComponentPropsWithRef<'button'>, 'type'> & {
  children: ReactNode;
  size?: 'sm' | 'xs';
} & (
  | { action: VanguardActionId; tone?: never; icon?: never }
  | { action?: never; tone: ActionTone; icon: IconType }
);

/**
 * Shared security action button for Guardian Findings and the Guard Loop Flyout:
 * tone colour and icon by action (or explicitly provided), including the AI gradient-border
 * + hover-glow variant (`tone="ai"`).
 */
export function FindingActionButton({
  action,
  tone,
  icon,
  size = 'sm',
  className = '',
  children,
  disabled,
  ...rest
}: FindingActionButtonProps) {
  const style = action ? ACTION_STYLE[action] : { tone: tone as ActionTone, icon: icon as IconType };
  const Icon = style.icon;
  const sizing = SIZE_CLASS[size];
  const toneClass =
    style.tone === 'ai' ? (disabled ? AI_DISABLED_CLASS : AI_ACTION_CLASS) : TONE_CLASS[style.tone];

  return (
    <button
      {...rest}
      type="button"
      disabled={disabled}
      data-tone={style.tone}
      className={`${BASE} ${sizing.button} ${toneClass}${className ? ` ${className}` : ''}`}
    >
      <Icon aria-hidden className={sizing.icon} />
      {children}
    </button>
  );
}
