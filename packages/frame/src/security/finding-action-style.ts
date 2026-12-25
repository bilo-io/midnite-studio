import type { RemediationActionId } from '@midnite/studio-shared';
import type { IconType } from 'react-icons';
import {
  LuArrowUpFromLine,
  LuBot,
  LuCircleCheck,
  LuClipboardCopy,
  LuEraser,
  LuExternalLink,
  LuEye,
  LuFileWarning,
  LuKeyRound,
  LuLock,
  LuLockKeyhole,
  LuOctagonX,
  LuPackageMinus,
  LuPause,
  LuPin,
  LuPowerOff,
  LuRotateCcw,
  LuSettings,
  LuShieldOff,
  LuSquareArrowOutUpRight,
  LuTrash2,
  LuUnplug,
  LuVolumeX,
  LuX,
} from 'react-icons/lu';

/**
 * What an action does, which decides its colour. `destructive` stops or removes something, `fix` repairs or
 * updates, `protective` contains a threat (or undoes a containment, so it warrants a second look), `neutral`
 * only informs or navigates, and `ai` launches a Midnyte AI agent flow (gradient border + hover glow).
 * The icon and the label carry the meaning too: colour is never alone.
 */
export type ActionTone = 'destructive' | 'fix' | 'protective' | 'neutral' | 'ai';

/** The response actions plus the three the findings ledger takes itself. */
export type VanguardActionId = RemediationActionId | 'acknowledge' | 'resolve' | 'reopen';

/** Midnyte layered violet/blue/pink hover & focus glow for AI-powered finding actions. */
export const AI_GLOW_HOVER =
  'hover:shadow-[0_0_0_1px_rgba(139,92,246,0.35),0_0_14px_-2px_rgba(59,130,246,0.55),0_0_26px_-4px_rgba(236,72,153,0.5)] focus-visible:shadow-[0_0_0_1px_rgba(139,92,246,0.35),0_0_14px_-2px_rgba(59,130,246,0.55),0_0_26px_-4px_rgba(236,72,153,0.5)]';

/** Enabled AI action styling: resting conic gradient border, animated spin + layered glow on hover with constant 1.5px border width (zero hover shift). */
export const AI_ACTION_CLASS = `gradient-border gradient-border--hover after:hidden !border-[1.5px] border-transparent text-foreground motion-safe:transition-shadow ${AI_GLOW_HOVER}`;

/** Disabled AI action styling: crisp neutral surface with no spinning border or glow. */
export const AI_DISABLED_CLASS = 'border-border bg-muted/40 text-muted-foreground opacity-50';

/** Text shades are chosen for contrast on a 10% tint over the light and dark backgrounds. */
export const TONE_CLASS: Record<ActionTone, string> = {
  destructive: 'border-red-500/50 bg-red-500/10 text-red-700 hover:bg-red-500/20 dark:text-red-300',
  fix: 'border-emerald-500/50 bg-emerald-500/10 text-emerald-800 hover:bg-emerald-500/20 dark:text-emerald-300',
  protective: 'border-amber-500/60 bg-amber-500/10 text-amber-800 hover:bg-amber-500/20 dark:text-amber-300',
  neutral: 'border-sky-500/40 bg-sky-500/10 text-sky-800 hover:bg-sky-500/20 dark:text-sky-300',
  ai: AI_ACTION_CLASS,
};

/** Exhaustive: a new `RemediationActionId` fails typecheck until it is given a tone and an icon. */
export const ACTION_STYLE: Record<VanguardActionId, { tone: ActionTone; icon: IconType }> = {
  'pause-session': { tone: 'protective', icon: LuPause },
  'kill-process-group': { tone: 'destructive', icon: LuOctagonX },
  'bootout-launch-item': { tone: 'destructive', icon: LuPowerOff },
  'quarantine-file': { tone: 'protective', icon: LuFileWarning },
  'restore-file': { tone: 'protective', icon: LuRotateCcw },
  'revoke-mcp-server': { tone: 'destructive', icon: LuUnplug },
  'chmod-600': { tone: 'fix', icon: LuLock },
  'report-issue': { tone: 'neutral', icon: LuExternalLink },
  'open-in-agents': { tone: 'neutral', icon: LuBot },
  mute: { tone: 'neutral', icon: LuVolumeX },
  'update-package': { tone: 'fix', icon: LuArrowUpFromLine },
  'pin-package': { tone: 'fix', icon: LuPin },
  'remove-package': { tone: 'destructive', icon: LuPackageMinus },
  'open-system-settings': { tone: 'neutral', icon: LuSettings },
  'copy-fix-command': { tone: 'neutral', icon: LuClipboardCopy },
  'move-to-vault': { tone: 'fix', icon: LuLockKeyhole },
  'redact-line': { tone: 'destructive', icon: LuEraser },
  rotate: { tone: 'fix', icon: LuKeyRound },
  'open-tab': { tone: 'neutral', icon: LuSquareArrowOutUpRight },
  'close-tab': { tone: 'destructive', icon: LuX },
  'forget-origin': { tone: 'destructive', icon: LuTrash2 },
  acknowledge: { tone: 'neutral', icon: LuEye },
  resolve: { tone: 'fix', icon: LuCircleCheck },
  reopen: { tone: 'protective', icon: LuShieldOff },
};
