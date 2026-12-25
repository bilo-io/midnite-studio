import type { SecurityFindingSeverity } from '@midnite/studio-shared';
import type { IconType } from 'react-icons';
import { LuCircleAlert, LuCircleDot, LuInfo, LuOctagonAlert, LuTriangleAlert } from 'react-icons/lu';

export const SEVERITY_ORDER: readonly SecurityFindingSeverity[] = ['critical', 'high', 'medium', 'low', 'info'];

export type SeverityStyle = {
  label: string;
  icon: IconType;
  badge: string;
  text: string;
  border: string;
  headerBg: string;
  fill: string;
  stroke: string;
};

/**
 * Single source of truth for security finding severity colour, glyph, and label.
 * Shared across Guardian Findings, Guardian Overview, and the Guard Loop Flyout + trigger pill.
 */
export const SEVERITY_STYLE: Record<SecurityFindingSeverity, SeverityStyle> = {
  critical: {
    label: 'Critical',
    icon: LuOctagonAlert,
    badge: 'bg-red-600 text-white',
    text: 'text-red-600 dark:text-red-400',
    border: 'border-red-500/35',
    headerBg: 'bg-red-500/10 hover:bg-red-500/15',
    fill: 'bg-red-600',
    stroke: 'stroke-red-600',
  },
  high: {
    label: 'High',
    icon: LuTriangleAlert,
    badge: 'bg-orange-500 text-white',
    text: 'text-orange-600 dark:text-orange-400',
    border: 'border-orange-500/35',
    headerBg: 'bg-orange-500/10 hover:bg-orange-500/15',
    fill: 'bg-orange-500',
    stroke: 'stroke-orange-500',
  },
  medium: {
    label: 'Medium',
    icon: LuCircleAlert,
    badge: 'bg-amber-400 text-black',
    text: 'text-amber-600 dark:text-amber-400',
    border: 'border-amber-500/35',
    headerBg: 'bg-amber-400/10 hover:bg-amber-400/15',
    fill: 'bg-amber-400',
    stroke: 'stroke-amber-400',
  },
  low: {
    label: 'Low',
    icon: LuInfo,
    badge: 'bg-sky-500 text-white',
    text: 'text-sky-600 dark:text-sky-400',
    border: 'border-sky-500/35',
    headerBg: 'bg-sky-500/10 hover:bg-sky-500/15',
    fill: 'bg-sky-500',
    stroke: 'stroke-sky-500',
  },
  info: {
    label: 'Info',
    icon: LuCircleDot,
    badge: 'bg-muted text-muted-foreground',
    text: 'text-muted-foreground',
    border: 'border-border',
    headerBg: 'bg-muted/40 hover:bg-muted/60',
    fill: 'bg-muted-foreground/60',
    stroke: 'stroke-muted-foreground/60',
  },
};

export function SeverityBadge({ severity, className = '' }: { severity: SecurityFindingSeverity; className?: string }) {
  return (
    <span
      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${SEVERITY_STYLE[severity].badge}${className ? ` ${className}` : ''}`}
    >
      {severity}
    </span>
  );
}
