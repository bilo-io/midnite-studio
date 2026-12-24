import { bridge, FrameModal, useFrameChrome } from '@midnite/studio-frame';
import { useState } from 'react';
import { LuLoaderCircle, LuScanLine, LuSettings, LuShield } from 'react-icons/lu';

import { VanguardSettingsPage } from './settings/vanguard-page';
import { useSensors } from './use-vanguard';

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/**
 * Runs every sensor that is switched on and started, once, now. A disabled sensor is left alone, and the
 * on-demand malware scans (Downloads, a repo, the full disk) stay on the Sensors tab: the full one takes
 * tens of minutes and asks first.
 */
function ScanNowButton() {
  const { sensors, loaded } = useSensors();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const runnable = sensors.sensors.filter((sensor) => sensor.enabled && sensor.state !== 'disabled');
  const idle = loaded && runnable.length === 0;

  const scan = async (): Promise<void> => {
    setBusy(true);
    setMessage(null);
    try {
      const results = await Promise.all(runnable.map((sensor) => bridge()?.vanguard.runSensor({ id: sensor.id })));
      const failed = results.find((result) => result && !result.ok);
      setMessage(failed ? ('message' in failed ? failed.message : 'The scan could not run.') : 'Scan finished.');
    } catch {
      setMessage('The scan could not run.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <span aria-live="polite" className="truncate text-[11px] text-muted-foreground">
        {busy ? '' : message}
      </span>
      <button
        type="button"
        disabled={busy || !loaded || idle}
        aria-busy={busy}
        title={
          idle
            ? 'No sensor is running. Switch one on in Guardian settings.'
            : `Run the ${runnable.length} enabled sensor${runnable.length === 1 ? '' : 's'} now`
        }
        onClick={() => void scan()}
        className={`inline-flex shrink-0 items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
      >
        {busy ? (
          <LuLoaderCircle aria-hidden className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
        ) : (
          <LuScanLine aria-hidden className="h-3.5 w-3.5" />
        )}
        {busy ? 'Scanning…' : 'Scan now'}
      </button>
    </>
  );
}

/**
 * The page's header bar, matching the app's other detachable pages: the mark and title on the left, the
 * controls on the far right. An app with no pop-outs (standalone Guardian) installs a mark that renders
 * nothing, and the shield takes its place.
 */
export function GuardianHeader() {
  const { PageDetachMark } = useFrameChrome();
  const [settingsOpen, setSettingsOpen] = useState(false);
  return (
    <header className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-2">
      <div className="peer flex shrink-0 empty:hidden">
        <PageDetachMark role="vanguard" />
      </div>
      <LuShield aria-hidden className="hidden h-4 w-4 shrink-0 text-muted-foreground peer-empty:block" />
      <h1 className="shrink-0 text-sm font-semibold">Guardian</h1>
      <p className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground">
        What the sensors have seen on this machine, and what to do about it.
      </p>
      <ScanNowButton />
      <button
        type="button"
        aria-label="Guardian settings"
        title="Guardian settings"
        onClick={() => setSettingsOpen(true)}
        className={`shrink-0 rounded-md border border-border p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground ${FOCUS_RING}`}
      >
        <LuSettings aria-hidden className="h-3.5 w-3.5" />
      </button>
      {settingsOpen ? (
        <FrameModal open title="Guardian settings" size="lg" onClose={() => setSettingsOpen(false)}>
          <div className="max-h-[70vh] overflow-y-auto p-4">
            <VanguardSettingsPage />
          </div>
        </FrameModal>
      ) : null}
    </header>
  );
}
