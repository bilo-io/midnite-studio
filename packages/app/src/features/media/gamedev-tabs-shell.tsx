import { useRef, useState, type KeyboardEvent } from 'react';

import { MediaKitProvider, type IconComponent, type MediaTabDescriptor } from '@midnite/studio-frame';
import { mediaKit } from '@midnite/studio-feature-media-core/renderer';

import { useGameDevModeStore } from './gamedev-mode-store';
import { StudioMediaTabHosts } from './media-view';

export type GameDevTabItem = {
  id: string;
  label: string;
  Icon: IconComponent;
  descriptor: MediaTabDescriptor;
};

/**
 * Shared tab shell for GameDev's Assets and Environments views: uses the same compact
 * header + underline tab strip as AgentsView, with a 2D / 3D toggle button in the top right.
 */
export function GameDevTabsShell({
  ariaLabel,
  tabs,
}: {
  ariaLabel: string;
  tabs: readonly GameDevTabItem[];
}) {
  const [activeId, setActiveId] = useState<string>(tabs[0]!.id);
  const dimension = useGameDevModeStore((s) => s.dimension);
  const setDimension = useGameDevModeStore((s) => s.setDimension);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const active = tabs.find((t) => t.id === activeId) ?? tabs[0]!;
  const Body = active.descriptor.Component;

  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    let next = index;
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else return;
    event.preventDefault();
    const target = tabs[next]!.id;
    setActiveId(target);
    tabRefs.current[target]?.focus();
  };

  return (
    <StudioMediaTabHosts>
      <MediaKitProvider kit={mediaKit}>
        <div className="flex h-full min-h-0 flex-col">
          <header className="flex shrink-0 items-center gap-2 border-b border-border/60 px-4 pt-2">
            <div role="tablist" aria-label={ariaLabel} className="-mb-px flex items-center gap-1">
              {tabs.map(({ id, label, Icon }, index) => (
                <button
                  key={id}
                  ref={(el) => {
                    tabRefs.current[id] = el;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={active.id === id}
                  tabIndex={active.id === id ? 0 : -1}
                  onClick={() => setActiveId(id)}
                  onKeyDown={(event) => onTabKey(event, index)}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    active.id === id
                      ? 'border-primary text-foreground'
                      : 'border-transparent text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Icon aria-hidden className="h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
            </div>
            <div
              role="group"
              aria-label="Dimension"
              className="ml-auto mb-1.5 inline-flex shrink-0 items-center rounded-md border border-border bg-muted/40 p-0.5 text-[11px] font-medium"
            >
              {(['2d', '3d'] as const).map((dim) => (
                <button
                  key={dim}
                  type="button"
                  aria-pressed={dimension === dim}
                  onClick={() => setDimension(dim)}
                  className={`rounded px-2 py-0.5 uppercase transition-colors ${
                    dimension === dim
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {dim}
                </button>
              ))}
            </div>
          </header>
          <div role="tabpanel" aria-label={active.label} className="min-h-0 flex-1 overflow-hidden">
            <Body />
          </div>
        </div>
      </MediaKitProvider>
    </StudioMediaTabHosts>
  );
}
