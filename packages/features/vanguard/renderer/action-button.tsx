import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { IconType } from 'react-icons';

import { ACTION_STYLE, TONE_CLASS, type ActionTone, type VanguardActionId } from './action-style';

const BASE =
  'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none';

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'type'> & { children: ReactNode } & (
    | { action: VanguardActionId; tone?: never; icon?: never }
    | { action?: never; tone: ActionTone; icon: IconType }
  );

/** A Guardian action button: tone colour and icon by action (or given), always with its label. */
export function ActionButton({ action, tone, icon, children, ...rest }: Props) {
  const style = action ? ACTION_STYLE[action] : { tone: tone as ActionTone, icon: icon as IconType };
  const Icon = style.icon;
  return (
    <button {...rest} type="button" data-tone={style.tone} className={`${BASE} ${TONE_CLASS[style.tone]}`}>
      <Icon aria-hidden className="h-3.5 w-3.5 shrink-0" />
      {children}
    </button>
  );
}
