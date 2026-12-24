import { bridge, ExplorerSearch, ResizeHandle, useResizable } from '@midnite/studio-frame';
import { SECRET_KEYS, type SecretKey } from '@midnite/studio-shared';
import { useCallback, useEffect, useRef, useState } from 'react';

import { filterSecretGroups, SECRET_GROUPS, secretLabel } from './secret-catalog';
import { SecretDetail } from './secret-detail';
import { FOCUS_RING, useElementWidth } from './ui';

/** Below this the list and the detail take turns instead of sitting side by side. */
const STACK_BELOW = 560;
const LIST = { initial: 264, min: 200, max: 420 };

/**
 * Every app secret as a list and, beside it, the selected one. The list knows only `secrets.has` (a
 * boolean per key); a value is written one way, and read back only through the re-authenticated reveal
 * and copy in {@link SecretDetail}. The selection is a key id, so the page may hold it across tabs.
 */
export function SecretsSection({
  selected,
  onSelect,
  lockCount,
}: {
  selected: SecretKey | null;
  onSelect: (key: SecretKey | null) => void;
  /** Goes up each time the vault locks. Part of the detail's key, so locking clears what it held. */
  lockCount: number;
}) {
  const [isSet, setIsSet] = useState<Partial<Record<SecretKey, boolean>> | null>(null);
  const [query, setQuery] = useState('');
  const [listWidth, setListWidth] = useState(LIST.initial);
  const root = useRef<HTMLElement>(null);
  const returnTo = useRef<SecretKey | null>(null);
  const stacked = useElementWidth(root) < STACK_BELOW;
  const resizable = useResizable({ size: listWidth, onSize: setListWidth, axis: 'x', ...LIST });

  const refresh = useCallback(async () => {
    const secrets = bridge()?.secrets;
    if (!secrets) return setIsSet({});
    const rows = await Promise.all(
      SECRET_KEYS.map(async (key) => [key, (await secrets.has({ key })).hasKey] as const),
    );
    setIsSet(Object.fromEntries(rows));
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Side by side there is always a detail to show; stacked, the list comes first.
  const shown = selected ?? (stacked ? null : (SECRET_GROUPS[0]?.keys[0] ?? null));
  const groups = filterSecretGroups(query);
  const setCount = isSet ? SECRET_KEYS.filter((k) => isSet[k]).length : null;

  return (
    <section ref={root} aria-labelledby="vault-secrets" className="flex h-full min-h-0">
      <h2 id="vault-secrets" className="sr-only">
        Secrets
      </h2>
      {stacked && shown ? null : (
        <nav
          aria-label="Secrets list"
          className={`flex min-h-0 flex-col ${stacked ? 'min-w-0 flex-1' : 'shrink-0'}`}
          style={stacked ? undefined : { width: resizable.current }}
        >
          <div className="flex shrink-0 flex-col gap-1.5 border-b border-border p-2">
            <div className="flex shrink-0">
              <ExplorerSearch
                value={query}
                onChange={setQuery}
                placeholder="Search secrets"
                ariaLabel="Search secrets"
                clearLabel="Clear search"
              />
            </div>
            <p data-testid="secrets-count" className="px-1 text-[11px] tabular-nums text-muted-foreground">
              {setCount === null ? '…' : `${setCount} of ${SECRET_KEYS.length} set`}
            </p>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-2 pt-0">
            {groups.length === 0 ? <p className="p-2 text-xs text-muted-foreground">No secret matches.</p> : null}
            {groups.map((group) => (
              <section key={group.id} aria-labelledby={`vault-group-${group.id}`} className="mb-2">
                <h3
                  id={`vault-group-${group.id}`}
                  className="sticky top-0 z-10 bg-background px-1.5 pb-1 pt-2 text-[11px] font-medium text-muted-foreground"
                >
                  {group.title}
                </h3>
                <ul>
                  {group.keys.map((key) => {
                    const state = isSet === null ? '…' : isSet[key] ? 'Set' : 'Not set';
                    return (
                      <li key={key}>
                        <button
                          type="button"
                          data-testid={`secret-row-${key}`}
                          aria-current={shown === key ? 'true' : undefined}
                          onClick={() => onSelect(key)}
                          ref={(el) => {
                            // Coming back from a stacked detail, focus returns to the row it was opened from.
                            if (el && returnTo.current === key) {
                              returnTo.current = null;
                              el.focus();
                            }
                          }}
                          className={`flex w-full items-center gap-2 rounded-md px-1.5 py-1.5 text-left ${FOCUS_RING} ${
                            shown === key ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/60'
                          }`}
                        >
                          <span
                            aria-hidden
                            className={`size-1.5 shrink-0 rounded-full ${isSet?.[key] ? 'bg-emerald-500' : 'border border-muted-foreground/60'}`}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-xs">{secretLabel(key)}</span>
                            <span className="block truncate font-mono text-[10px] text-muted-foreground">{key}</span>
                          </span>
                          <span className="shrink-0 text-[10px] text-muted-foreground">{state}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        </nav>
      )}
      {stacked ? null : <ResizeHandle resizable={resizable} axis="x" label="Resize secrets list" />}
      {shown ? (
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">
          <SecretDetail
            key={`${shown}:${lockCount}`}
            secretKey={shown}
            isSet={isSet === null ? null : (isSet[shown] ?? false)}
            onChanged={refresh}
            onBack={
              stacked
                ? () => {
                    returnTo.current = shown;
                    onSelect(null);
                  }
                : undefined
            }
          />
        </div>
      ) : null}
    </section>
  );
}
