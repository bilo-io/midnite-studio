import { useEffect, useState, type MouseEvent as ReactMouseEvent } from 'react';

import type { RepoDescriptor } from '@midnite/studio-shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  LuArrowLeft,
  LuArrowRight,
  LuChevronRight,
  LuFolderGit2,
  LuGitBranch,
  LuPlus,
  LuRotateCw,
  LuSettings,
  LuZap,
} from 'react-icons/lu';

import { bridge } from '../../bridge';
import { useOptionalFrameChrome } from '../../chrome/chrome-port';
import type { FrameMenuEntry, IconComponent } from '../../chrome/types';
import { useSuiteRepoStore } from './suite-repo-store';
import './suite-breadcrumbs.css';

const PAGE_LABEL_REVEAL_MS = 3000;

export type SuiteTitleBarNavProps = {
  canGoBack: boolean;
  canGoForward: boolean;
  onGoBack: () => void;
  onGoForward: () => void;
  activeViewKey: string;
  activeViewLabel: string;
  activeViewIcon: IconComponent;
  settingsOpen?: boolean;
  onCloseSettings?: () => void;
  /**
   * Whether the title bar lists repositories and shows the repo/branch crumbs. An app that must never
   * reach the repository bridge (Browser, which an agent can drive) turns it off, and no list query runs.
   */
  repoPicker?: boolean;
};

function TitleBarActionButton({
  icon: Icon,
  label,
  disabled,
  onClick,
}: {
  icon: IconComponent;
  label: string;
  disabled?: boolean;
  onClick?: (event: ReactMouseEvent<HTMLButtonElement>) => void;
}) {
  const chrome = useOptionalFrameChrome();
  if (chrome?.IconButton) {
    const IconButton = chrome.IconButton;
    return <IconButton icon={Icon} label={label} size="sm" disabled={disabled} onClick={onClick} />;
  }
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
    >
      <Icon aria-hidden className="h-3.5 w-3.5" />
    </button>
  );
}

function usePageLabelReveal(pageKey: string): boolean {
  const [revealed, setRevealed] = useState(true);
  useEffect(() => {
    setRevealed(true);
    const timer = window.setTimeout(() => setRevealed(false), PAGE_LABEL_REVEAL_MS);
    return () => window.clearTimeout(timer);
  }, [pageKey]);
  return revealed;
}

/**
 * Custom titlebar left cluster for every Midnite App: back/forward history, reload, divider,
 * repo switcher pill, branch crumb, and auto-folding active view crumb.
 */
export function SuiteTitleBarNav({
  canGoBack,
  canGoForward,
  onGoBack,
  onGoForward,
  activeViewKey,
  activeViewLabel,
  activeViewIcon: ActiveViewIcon,
  settingsOpen = false,
  onCloseSettings,
  repoPicker = true,
}: SuiteTitleBarNavProps) {
  const chrome = useOptionalFrameChrome();
  const dialogs = chrome?.useDialogs();
  const queryClient = useQueryClient();
  const selectedRepoId = useSuiteRepoStore((s) => s.selectedRepoId);
  const setSelectedRepoId = useSuiteRepoStore((s) => s.setSelectedRepoId);

  const { data: repos = [] } = useQuery<RepoDescriptor[]>({
    queryKey: ['suite-repos'],
    queryFn: async () => {
      const b = bridge();
      if (b?.repos?.list) return b.repos.list();
      if (b?.suiteRepos?.list) return b.suiteRepos.list();
      return [];
    },
    staleTime: 30_000,
    enabled: repoPicker,
  });

  const selectedRepo = repos.find((r) => r.id === selectedRepoId) ?? repos[0] ?? null;
  const pageKey = settingsOpen ? 'settings' : activeViewKey;
  const revealed = usePageLabelReveal(pageKey);

  const reload = (hard = false) => {
    const win = bridge()?.window;
    if (win?.reload) win.reload(hard);
    else window.location.reload();
  };

  const openReloadMenu = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!dialogs?.openMenu) return;
    event.preventDefault();
    const items: FrameMenuEntry[] = [
      { label: 'Reload', icon: LuRotateCw, onSelect: () => reload(false) },
      { label: 'Hard Reload', icon: LuZap, onSelect: () => reload(true), danger: true },
    ];
    dialogs.openMenu(event, items);
  };

  const openRepoSwitcher = (event: ReactMouseEvent<HTMLButtonElement>) => {
    if (!dialogs?.openMenu) return;
    const b = bridge();
    const others = repos.filter((r) => r.id !== selectedRepo?.id);
    const items: FrameMenuEntry[] = others.map((other) => ({
      label: other.name,
      icon: LuFolderGit2,
      onSelect: () => setSelectedRepoId(other.id),
    }));
    if (b?.repos?.pickDirectory && b.repos.open) {
      if (items.length > 0) items.push({ type: 'separator' });
      items.push({
        label: 'Add a repository…',
        icon: LuPlus,
        onSelect: () => {
          void (async () => {
            const path = await b.repos.pickDirectory();
            if (!path) return;
            const res = await b.repos.open({ path });
            if (res.ok) {
              setSelectedRepoId(res.repo.id);
              await queryClient.invalidateQueries({ queryKey: ['suite-repos'] });
            }
          })();
        },
      });
    }
    if (items.length === 0) return;
    dialogs.openMenu(event, items);
  };

  const canOpenRepoMenu = Boolean(repoPicker && dialogs && (repos.length > 1 || (bridge()?.repos?.pickDirectory && bridge()?.repos?.open)));

  return (
    <div className="flex min-w-0 items-center" data-testid="suite-titlebar-nav">
      <div className="flex shrink-0 items-center">
        <TitleBarActionButton icon={LuArrowLeft} label="Back" disabled={!canGoBack} onClick={onGoBack} />
        <TitleBarActionButton icon={LuArrowRight} label="Forward" disabled={!canGoForward} onClick={onGoForward} />
      </div>
      <div className="shrink-0" onContextMenu={openReloadMenu}>
        <TitleBarActionButton icon={LuRotateCw} label="Reload window" onClick={() => reload(false)} />
      </div>
      <div aria-hidden className="mx-1 h-4 w-px shrink-0 bg-border" />
      <nav aria-label="Location" className="flex min-w-0 items-center text-xs">
        {selectedRepo ? (
          <span className="flex min-w-0 items-center">
            {canOpenRepoMenu ? (
              <button
                type="button"
                onClick={openRepoSwitcher}
                className="breadcrumb-repo-pill breadcrumb-crumb flex min-w-0 cursor-pointer items-center rounded-full px-2 py-0.5 text-foreground transition-all"
              >
                <LuFolderGit2 aria-hidden className="h-3 w-3 shrink-0" />
                <span className="ml-1 max-w-[9rem] truncate">{selectedRepo.name}</span>
              </button>
            ) : (
              <span className="breadcrumb-repo-pill breadcrumb-crumb flex min-w-0 items-center rounded-full px-2 py-0.5 text-foreground transition-all">
                <LuFolderGit2 aria-hidden className="h-3 w-3 shrink-0" />
                <span className="ml-1 max-w-[9rem] truncate">{selectedRepo.name}</span>
              </span>
            )}
          </span>
        ) : repoPicker && bridge()?.repos?.pickDirectory && dialogs ? (
          <span className="flex min-w-0 items-center">
            <button
              type="button"
              onClick={openRepoSwitcher}
              className="breadcrumb-repo-pill breadcrumb-crumb flex min-w-0 cursor-pointer items-center rounded-full px-2 py-0.5 text-foreground transition-all"
            >
              <LuFolderGit2 aria-hidden className="h-3 w-3 shrink-0" />
              <span className="ml-1 max-w-[9rem] truncate">Add repository…</span>
            </button>
          </span>
        ) : null}

        {selectedRepo?.headRef ? (
          <span className="flex min-w-0 items-center">
            <LuChevronRight aria-hidden className="h-2.5 w-2.5 shrink-0 text-muted-foreground/60" />
            <span className="breadcrumb-crumb flex min-w-0 items-center px-1 py-0.5 font-bold text-primary">
              <LuGitBranch aria-hidden className="h-3 w-3 shrink-0 text-primary" />
              <span className="ml-1 max-w-[9rem] truncate font-bold text-primary">{selectedRepo.headRef}</span>
            </span>
          </span>
        ) : null}

        <span className="flex min-w-0 items-center">
          {selectedRepo ? (
            <LuChevronRight aria-hidden className="h-2.5 w-2.5 shrink-0 text-muted-foreground/60" />
          ) : null}
          {settingsOpen ? (
            <button
              type="button"
              onClick={onCloseSettings}
              className="breadcrumb-crumb flex min-w-0 items-center rounded px-1 py-0.5 font-medium text-foreground transition-colors hover:bg-accent"
            >
              <LuSettings aria-hidden className="h-3 w-3 shrink-0" />
              <span className="breadcrumb-page-label" data-revealed={revealed}>
                Settings
              </span>
            </button>
          ) : (
            <span aria-current="page" className="breadcrumb-crumb flex min-w-0 items-center px-1 py-0.5 font-medium text-foreground">
              <ActiveViewIcon aria-hidden className="h-3 w-3 shrink-0" />
              <span className="breadcrumb-page-label" data-revealed={revealed}>
                {activeViewLabel}
              </span>
            </span>
          )}
        </span>
      </nav>
    </div>
  );
}
