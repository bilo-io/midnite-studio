import { bridge, useFrameChrome } from '@midnite/studio-frame';
import type { SecretKey } from '@midnite/studio-shared';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { LuArrowLeft, LuCheck, LuCopy, LuEye, LuEyeOff, LuPencil, LuRotateCw, LuShieldCheck, LuTrash2 } from 'react-icons/lu';

import { secretLabel } from './secret-catalog';
import { SecretMaskedValue, type SecretMaskedValueHandle } from './secret-masked-value';
import { BUTTON, DANGER_BUTTON, FOCUS_RING, INPUT } from './ui';

const message = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

/**
 * One secret: its label, key, state and masked value, with every action on it.
 *
 * **The caller must key this component by the secret (and by its lock count).** Selecting another secret,
 * switching tab and locking then all unmount it, and that is what clears a typed draft and a revealed
 * value. Every reply is dropped when `alive` is false or a newer action took over (`revealTurn`), so a
 * reveal that resolves late has nowhere to show: not under another secret, and not over an open edit.
 */
export function SecretDetail({
  secretKey,
  isSet,
  onChanged,
  onBack,
}: {
  secretKey: SecretKey;
  /** `null` while the list is still being read. */
  isSet: boolean | null;
  /** Re-read which secrets are set, after a write. */
  onChanged: () => Promise<void>;
  /** Back to the list. Given only where the list and the detail do not fit side by side. */
  onBack?: (() => void) | undefined;
}) {
  const { useDialogs } = useFrameChrome();
  const dialogs = useDialogs();
  const label = secretLabel(secretKey);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [breach, setBreach] = useState<{ breached: boolean; count: number } | null>(null);
  const [checkingBreach, setCheckingBreach] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const alive = useRef(true);
  const revealTurn = useRef(0);
  const breachTurn = useRef(0);
  const masked = useRef<SecretMaskedValueHandle>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const isStacked = onBack !== undefined;

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Stacked, the row that was clicked is gone: put focus on what replaced it.
  useEffect(() => {
    if (isStacked) heading.current?.focus();
    // Only on mount: a resize that stacks the panes must not steal focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!copied) return undefined;
    const timer = setTimeout(() => setCopied(false), 3000);
    return () => clearTimeout(timer);
  }, [copied]);

  const onMask = useCallback(() => setRevealed(false), []);

  /** Hides a shown value and abandons a reveal still in flight. */
  const conceal = () => {
    revealTurn.current += 1;
    if (revealed) masked.current?.mask();
  };

  const stopEditing = () => {
    breachTurn.current += 1;
    setEditing(false);
    setDraft('');
    setBreach(null);
    setCheckingBreach(false);
  };

  const reveal = async () => {
    setError(null);
    if (revealed) return conceal();
    const api = bridge()?.vaultSecrets;
    if (!api) return setError('Vault secrets service not available');
    const turn = (revealTurn.current += 1);
    const isCurrent = () => alive.current && revealTurn.current === turn;
    try {
      const res = await api.revealOnce({ namespace: 'secrets', key: secretKey });
      if (!isCurrent()) return;
      if (res.ok && res.revealed && masked.current) {
        masked.current.reveal(res.revealed);
        setRevealed(true);
      } else {
        setError(res.error ?? 'Reveal failed');
      }
    } catch (e) {
      if (isCurrent()) setError(message(e, 'Reveal failed'));
    }
  };

  const copy = async () => {
    setError(null);
    const api = bridge()?.vaultSecrets;
    if (!api) return setError('Vault secrets service not available');
    try {
      const res = await api.copyOnce({ namespace: 'secrets', key: secretKey, timeoutSeconds: 30 });
      if (!alive.current) return;
      if (res.ok) setCopied(true);
      else setError(res.error ?? 'Copy failed');
    } catch (e) {
      if (alive.current) setError(message(e, 'Copy failed'));
    }
  };

  const checkBreach = async () => {
    if (!draft.trim()) return;
    const turn = (breachTurn.current += 1);
    setCheckingBreach(true);
    try {
      const res = await bridge()?.vaultBreach?.check({ password: draft });
      if (res && alive.current && breachTurn.current === turn) setBreach({ breached: res.breached, count: res.count });
    } catch {
      // The check is advice; saving still works without it.
    } finally {
      if (alive.current && breachTurn.current === turn) setCheckingBreach(false);
    }
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft.trim() || saving) return;
    setError(null);
    setSaving(true);
    try {
      await bridge()?.secrets.set({ key: secretKey, value: draft });
      if (alive.current) stopEditing();
      await onChanged();
    } catch (e) {
      if (alive.current) setError(message(e, 'Save failed'));
    } finally {
      if (alive.current) setSaving(false);
    }
  };

  const remove = () =>
    dialogs.confirm({
      title: `Remove ${label}?`,
      body: 'Anything that uses it stops working until you set it again.',
      confirmLabel: 'Remove',
      danger: true,
      blastRadiusKind: 'credentials',
      blastRadius: { count: 1, sample: [] },
      onConfirm: () => {
        conceal();
        // An empty value clears the entry (the `secretsSet` contract).
        void bridge()
          ?.secrets.set({ key: secretKey, value: '' })
          .then(onChanged)
          .catch((e: unknown) => {
            if (alive.current) setError(message(e, 'Remove failed'));
          });
      },
    });

  return (
    <article aria-labelledby="vault-secret-title" data-testid="secret-detail" className="flex max-w-2xl flex-col gap-4 p-4">
      <header className="flex items-start gap-2">
        {onBack ? (
          <button type="button" onClick={onBack} aria-label="Back to secrets" title="Back to secrets" className={BUTTON}>
            <LuArrowLeft aria-hidden className="size-3.5" />
          </button>
        ) : null}
        <div className="min-w-0 flex-1">
          <h3 id="vault-secret-title" ref={heading} tabIndex={-1} className="text-sm font-semibold focus:outline-none">
            {label}
          </h3>
          <p className="break-all font-mono text-[11px] text-muted-foreground">{secretKey}</p>
        </div>
        <span
          data-testid="secret-status"
          className={`shrink-0 rounded px-2 py-0.5 text-xs font-medium ${
            isSet ? 'bg-emerald-500/10 text-emerald-500' : 'bg-muted text-muted-foreground'
          }`}
        >
          {isSet === null ? '…' : isSet ? 'Set' : 'Not set'}
        </span>
      </header>

      {isSet && !editing ? (
        <div className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
          <span className="text-[11px] font-medium text-muted-foreground">Value</span>
          <SecretMaskedValue
            ref={masked}
            onMask={onMask}
            className="block min-h-8 break-all rounded-md bg-muted/60 px-2.5 py-1.5 text-xs"
            ariaLabel={`Secret value for ${label}`}
          />
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void reveal()} className={BUTTON}>
              {revealed ? <LuEyeOff aria-hidden className="size-3" /> : <LuEye aria-hidden className="size-3" />}
              {revealed ? 'Mask' : 'Reveal'}
            </button>
            <button type="button" onClick={() => void copy()} className={BUTTON}>
              {copied ? <LuCheck aria-hidden className="size-3" /> : <LuCopy aria-hidden className="size-3" />}
              {copied ? 'Copied (clears in 30s)' : 'Copy'}
            </button>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Reveal and copy need a recent unlock. A revealed value is masked again after 30 seconds or when the window loses focus.
          </p>
        </div>
      ) : null}

      {isSet === false && !editing ? (
        <p className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
          Nothing is stored for this key yet.
        </p>
      ) : null}

      {editing ? (
        <form onSubmit={(e) => void save(e)} className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
          <label htmlFor="vault-secret-draft" className="text-[11px] font-medium text-muted-foreground">
            {isSet ? 'New value (replaces the stored one)' : 'Value'}
          </label>
          <input
            id="vault-secret-draft"
            type="password"
            autoComplete="off"
            autoFocus
            aria-label={`New value for ${label}`}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              // A result, or a check still running, was about the previous text.
              breachTurn.current += 1;
              setBreach(null);
              setCheckingBreach(false);
            }}
            className={`${INPUT} w-full`}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={!draft.trim() || saving}
              className={`rounded-md bg-primary px-3 py-1 text-xs font-medium text-primary-foreground disabled:opacity-50 ${FOCUS_RING}`}
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
            <button type="button" onClick={stopEditing} className={BUTTON}>
              Cancel
            </button>
            <button type="button" onClick={() => void checkBreach()} disabled={!draft.trim() || checkingBreach} className={BUTTON}>
              <LuShieldCheck aria-hidden className="size-3" />
              {checkingBreach ? 'Checking…' : 'Check breach'}
            </button>
            {breach ? (
              <span
                role="status"
                className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                  breach.breached ? 'bg-rose-500/10 text-rose-500' : 'bg-emerald-500/10 text-emerald-500'
                }`}
              >
                {breach.breached ? `Breached in ${breach.count.toLocaleString()} leaks` : 'Clean'}
              </span>
            ) : null}
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={isSet === null}
            onClick={() => {
              conceal();
              setError(null);
              setEditing(true);
            }}
            className={BUTTON}
          >
            {isSet ? <LuRotateCw aria-hidden className="size-3" /> : <LuPencil aria-hidden className="size-3" />}
            {isSet ? 'Rotate' : 'Set'}
          </button>
          {isSet ? (
            <button type="button" onClick={remove} className={DANGER_BUTTON}>
              <LuTrash2 aria-hidden className="size-3" />
              Remove
            </button>
          ) : null}
        </div>
      )}

      {error ? (
        <p role="alert" className="rounded-md bg-rose-500/10 p-2 text-xs text-rose-500">
          {error}
        </p>
      ) : null}
    </article>
  );
}
