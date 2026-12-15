import { useCallback, useEffect, useMemo, useState } from 'react';
import { LuLayoutGrid, LuMonitor, LuMoon, LuRefreshCw, LuSearch, LuShield, LuSun, LuTable, LuTrash2, LuX } from 'react-icons/lu';

import { resolveAccess, type AccessEntitlements } from '@midnite/studio-shared/access';
import { ANONYMOUS_ENTITLEMENTS } from '@midnite/studio-shared/account';
import type { ChangelogAppId } from '@midnite/studio-shared/release';
import { selectBanner, type RemoteConfig } from '@midnite/studio-shared/remote-config';

import type { LauncherResult, LauncherSelfStatus, ThemeSource } from '../common/bridge';
import { APPS, SECTION_LABELS, appById, type AppId, type LauncherApp } from '../common/catalog';
import { compareVersions } from '../common/version';
import { getBridge } from './bridge';
import { PrivacyDialog } from './components/privacy-dialog';
import { AccountMenu } from './components/account-menu';
import { AccountPrompt } from './components/account-prompt';
import { AuthGate } from './components/auth-gate';
import { AppDetail } from './components/app-detail';
import type { MenuItem } from './components/app-menu';
import { ChangelogList, changelogAppOf, useChangelog } from './components/changelog';
import { AppTable } from './components/app-table';
import { AppTile } from './components/app-tile';
import { ChangelogView } from './components/changelog-view';
import { LauncherMarketingBanner } from './components/marketing-banner';
import { LauncherWordmark } from './components/wordmark';
import {
  FILTER_LABELS,
  FILTERS,
  filterCounts,
  removableApps,
  removalSummary,
  visibleSections,
  type Filter,
  type SortKey,
} from './model';
import { applyTheme, readTheme } from './theme';
import { useAccount } from './use-account';
import { useApps } from './use-apps';
import { useSuiteChangelog } from './use-changelog';
import { useRemoteConfig } from './use-remote-config';

type Layout = 'grid' | 'table';
const STUDIO_APP = appById('studio');

/** The dialog title's app: Studio, the launcher itself, or `Midnyte <catalog name>`. */
function notesTitle(id: ChangelogAppId): string {
  if (id === 'studio') return 'Midnyte Studio';
  if (id === 'launcher') return 'Midnyte Apps';
  return `Midnyte ${appById(id as AppId).name}`;
}

const THEME_OPTIONS: readonly { value: ThemeSource; label: string; Icon: typeof LuSun }[] = [
  { value: 'system', label: 'System theme', Icon: LuMonitor },
  { value: 'light', label: 'Light theme', Icon: LuSun },
  { value: 'dark', label: 'Dark theme', Icon: LuMoon },
];
const LAYOUT_KEY = 'midnite-launcher.layout';

function readLayout(): Layout {
  try {
    return localStorage.getItem(LAYOUT_KEY) === 'table' ? 'table' : 'grid';
  } catch {
    return 'grid';
  }
}

function checkedAgo(checkedAt: number | undefined, now: number): string {
  if (checkedAt === undefined) return 'Checking';
  const s = Math.round((now - checkedAt) / 1000);
  if (s < 30) return 'Checked just now';
  if (s < 3600) return `Checked ${Math.round(s / 60)}m ago`;
  return `Checked ${Math.round(s / 3600)}h ago`;
}

export function App() {
  const apps = useApps();
  const { studio } = apps;
  const bridge = getBridge();
  const account = useAccount(bridge);
  const remoteConfig = useRemoteConfig(bridge);
  const [upgradeGate, setUpgradeGate] = useState<{ app: LauncherApp; minTier: 'pro' | 'team' } | null>(null);
  const [layout, setLayoutState] = useState<Layout>(readLayout);
  const [theme, setThemeState] = useState<ThemeSource>(readTheme);
  const setTheme = (next: ThemeSource) => {
    setThemeState(next);
    applyTheme(next);
  };
  const [viewTab, setViewTab] = useState<'launcher' | 'changelog'>('launcher');
  const [changelogAppFilter, setChangelogAppFilter] = useState<AppId | 'all'>('all');
  const changelogFeed = useSuiteChangelog();
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<SortKey>('suite');
  const [query, setQuery] = useState('');
  const [detail, setDetail] = useState<LauncherApp | null>(null);
  const [notesFor, setNotesFor] = useState<ChangelogAppId | null>(null);
  const changelog = useChangelog(notesFor);
  useEffect(() => {
    if (notesFor === null) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setNotesFor(null);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [notesFor]);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [confirmUninstall, setConfirmUninstall] = useState<LauncherApp | null>(null);
  const [confirmRemoveAll, setConfirmRemoveAll] = useState(false);
  const [removingAll, setRemovingAll] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: 'error' | 'info' } | null>(null);
  const [self, setSelf] = useState<LauncherSelfStatus | null>(null);
  /** The version whose banner was dismissed — a newer one found by Check again shows again. */
  const [selfBannerDismissed, setSelfBannerDismissed] = useState<string | null>(null);
  const [selfUpdating, setSelfUpdating] = useState(false);
  const [remoteConfig, setRemoteConfig] = useState<RemoteConfig | null>(null);
  const [dismissedBanners, setDismissedBanners] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    void bridge.remoteConfig?.get().then((cfg) => {
      if (live) setRemoteConfig(cfg);
    }, () => undefined);
    const offConfig = bridge.remoteConfig?.onChanged((cfg) => {
      if (live) setRemoteConfig(cfg);
    });
    void bridge.banners?.dismissed().then((ids) => {
      if (live) setDismissedBanners(ids);
    }, () => undefined);
    const offBanners = bridge.banners?.onChanged((ids) => {
      if (live) setDismissedBanners(ids);
    });
    return () => {
      live = false;
      offConfig?.();
      offBanners?.();
    };
  }, [bridge]);

  const marketingBanner = useMemo(() => {
    if (remoteConfig === null) return null;
    const entitlements =
      account.state.status === 'signed-in'
        ? { planId: account.state.plan ?? ('free' as const), anonymous: false }
        : { planId: 'free' as const, anonymous: true };
    return selectBanner(remoteConfig.banners, {
      now: new Date(),
      app: 'launcher',
      entitlements,
      dismissedIds: dismissedBanners,
    });
  }, [remoteConfig, account.state, dismissedBanners]);

  const checkSelf = useCallback(
    (manual = false) => {
      void bridge.self.status({ manual }).then(setSelf, () => undefined);
    },
    [bridge],
  );
  useEffect(() => checkSelf(false), [checkSelf]);
  useEffect(
    () =>
      bridge.self.onFailed((message) => {
        setSelfUpdating(false);
        setToast({ message, tone: 'error' });
      }),
    [bridge],
  );

  // A `midnite://` link for an app that cannot open yet lands here: its detail sheet, which is where Install lives.
  useEffect(() => {
    const show = (id: AppId) => setDetail(APPS.find((a) => a.id === id) ?? null);
    void bridge.apps.takePending().then((id) => {
      if (id !== null) show(id);
    });
    return bridge.apps.onShow(show);
  }, [bridge]);

  useEffect(() => {
    if (toast === null) return;
    const timer = setTimeout(() => setToast(null), toast.tone === 'error' ? 8000 : 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const setLayout = (next: Layout) => {
    setLayoutState(next);
    try {
      localStorage.setItem(LAYOUT_KEY, next);
    } catch {
      // per-viewer convenience only
    }
  };

  const { viewOf } = apps;
  const entitlements = useMemo<AccessEntitlements>(
    () =>
      account.state.status === 'signed-in' && account.state.plan !== null
        ? { planId: account.state.plan, status: 'active' }
        : ANONYMOUS_ENTITLEMENTS,
    [account.state],
  );
  const accessOf = useCallback(
    (app: LauncherApp) => resolveAccess(`app:${app.id}`, remoteConfig, entitlements),
    [remoteConfig, entitlements],
  );
  const lockedTierOf = useCallback(
    (app: LauncherApp): 'pro' | 'team' | undefined => {
      const access = accessOf(app);
      return access.state === 'locked' && access.minTier !== 'free' ? access.minTier : undefined;
    },
    [accessOf],
  );
  const isAppVisible = useCallback((app: LauncherApp) => accessOf(app).state !== 'hidden', [accessOf]);
  const stateOf = useCallback((app: LauncherApp) => viewOf(app).state, [viewOf]);
  const counts = useMemo(() => filterCounts(stateOf, isAppVisible), [stateOf, isAppVisible]);
  const sections = useMemo(
    () => visibleSections({ filter, query, sort, stateOf, isVisible: isAppVisible }),
    [filter, query, sort, stateOf, isAppVisible],
  );

  const report = (result: { ok: boolean; message?: string }, success?: string) => {
    if (!result.ok) setToast({ message: result.message ?? 'Something went wrong.', tone: 'error' });
    else if (success) setToast({ message: success, tone: 'info' });
  };

  const handlers = {
    onOpen: (app: LauncherApp, featureId?: string) => {
      const tier = lockedTierOf(app);
      if (tier) {
        setUpgradeGate({ app, minTier: tier });
        return;
      }
      void bridge.apps.open(app.id, featureId).then((r) => report(r));
    },
    onInstall: (app: LauncherApp) => {
      const hosted = app.id === 'studio' || viewOf(app).source === 'studio';
      void apps.install(app).then((r) => report(r, hosted ? 'Midnyte Studio is installed.' : `Midnyte ${app.name} is installed.`));
    },
    onDetails: (app: LauncherApp) => setDetail(app),
  };

  const menuItemsFor = (app: LauncherApp): MenuItem[] => {
    const view = viewOf(app);
    if (view.state === 'coming-soon') {
      return [{ id: 'details', label: 'About this app', onSelect: () => setDetail(app) }];
    }
    const base: MenuItem[] = [
      { id: 'details', label: 'About this app', onSelect: () => setDetail(app) },
      ...(changelogAppOf(app.id) ? [{ id: 'notes', label: 'Release notes', onSelect: () => setNotesFor(changelogAppOf(app.id)) }] : []),
    ];
    if (view.source === 'bundle') {
      // Its own bundle: every action here touches this one app and nothing else.
      const has = view.state === 'installed' || view.state === 'update';
      return [
        ...base,
        ...(has
          ? [
              ...(view.state === 'update'
                ? [{ id: 'update', label: `Update Midnyte ${app.name}`, onSelect: () => handlers.onInstall(app), disabled: view.installing }]
                : []),
              { id: 'uninstall', label: `Move Midnyte ${app.name} to Trash…`, danger: true, onSelect: () => setConfirmUninstall(app) },
            ]
          : view.studioFallback
            ? [{ id: 'open-studio', label: `Open in Midnyte Studio`, onSelect: () => handlers.onOpen(app) }]
            : []),
      ];
    }
    // Hosted by Studio: the Studio install is what these act on, exactly as before.
    const hosted = view.state === 'installed' || view.state === 'update';
    return [
      ...base,
      ...(hosted
        ? [
            { id: 'reveal', label: 'Show Midnyte Studio in Finder', onSelect: () => void bridge.studio.reveal().then((r) => report(r)) },
            ...(view.state === 'update'
              ? [{ id: 'update', label: 'Update Midnyte Studio', onSelect: () => handlers.onInstall(app), disabled: view.installing }]
              : []),
            {
              id: 'uninstall',
              label: 'Move Midnyte Studio to Trash…',
              danger: true,
              onSelect: () => setConfirmUninstall(STUDIO_APP),
            },
          ]
        : [{ id: 'download', label: 'Download page', onSelect: () => void bridge.links.open('download') }]),
    ];
  };

  // The installer quits this app, swaps the bundle and reopens it; nothing to wait for here.
  const updateSelf = () => {
    setSelfUpdating(true);
    void bridge.self.update().then((r) => {
      if (!r.ok) setSelfUpdating(false);
      report(r, 'Updating Midnyte Apps — it will quit and reopen in a moment.');
    });
  };
  const selfBehind = self?.latest != null && compareVersions(self.latest.version, self.current) > 0;
  // install.sh quits this app, which would cut an app install off half-written.
  const anyInstalling = APPS.some((app) => viewOf(app).installing);
  const selfUpdateDisabled = self === null || !self.canUpdate || selfUpdating || anyInstalling;
  const selfUpdateTitle =
    self?.canUpdate === false
      ? 'A dev run cannot update itself'
      : anyInstalling
        ? 'Wait for the install in progress to finish'
        : selfBehind
          ? `Update to Midnyte Apps ${self?.latest?.version}`
          : 'Re-install the latest Midnyte Apps';

  const removable = useMemo(() => removableApps(viewOf), [viewOf]);
  // One at a time, through the same per-app ops as each tile's own Move to Trash, so every guard
  // still applies; a running app refuses and is reported, and the rest still go.
  const removeAll = async (targets: readonly LauncherApp[]) => {
    setRemovingAll(true);
    const results: { app: LauncherApp; result: LauncherResult }[] = [];
    try {
      for (const app of targets) results.push({ app, result: await apps.uninstall(app) });
    } finally {
      setRemovingAll(false);
    }
    setToast(removalSummary(results));
  };

  const studioView = viewOf(STUDIO_APP);
  const showBanner = studioView.state === 'update' && !bannerDismissed && studio.status?.latest;

  if (remoteConfig.flags['auth.required']?.enabled === true && account.state.status !== 'signed-in') {
    return <AuthGate account={account} />;
  }

  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-brand">
          <LauncherWordmark />
        </div>
        <div className="topbar-tabs" role="tablist" aria-label="Views">
          <button
            type="button"
            role="tab"
            aria-selected={viewTab === 'launcher'}
            className={`tab ${viewTab === 'launcher' ? 'tab-active' : ''}`}
            onClick={() => setViewTab('launcher')}
          >
            Launcher
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewTab === 'changelog'}
            className={`tab ${viewTab === 'changelog' ? 'tab-active' : ''}`}
            onClick={() => {
              setChangelogAppFilter('all');
              setViewTab('changelog');
            }}
          >
            Changelog
          </button>
        </div>
        <div className="topbar-right">
          <div className="segmented" role="group" aria-label="Layout">
            <button
              type="button"
              className="tab"
              aria-pressed={layout === 'grid'}
              onClick={() => {
                setLayout('grid');
                if (viewTab !== 'launcher') setViewTab('launcher');
              }}
            >
              <LuLayoutGrid size={13} aria-hidden="true" /> Grid
            </button>
            <button
              type="button"
              className="tab"
              aria-pressed={layout === 'table'}
              onClick={() => {
                setLayout('table');
                if (viewTab !== 'launcher') setViewTab('launcher');
              }}
            >
              <LuTable size={13} aria-hidden="true" /> Table
            </button>
          </div>
          <div className="segmented theme-switch" role="group" aria-label="Theme">
            {THEME_OPTIONS.map(({ value, label, Icon }) => (
              <button
                key={value}
                type="button"
                className="tab"
                aria-label={label}
                title={label}
                aria-pressed={theme === value}
                onClick={() => setTheme(value)}
              >
                <Icon size={14} aria-hidden="true" />
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn btn-icon topbar-refresh"
            aria-label="Check again"
            onClick={() => {
              void apps.refresh();
              void changelogFeed.refresh();
              checkSelf(true);
            }}
            disabled={apps.refreshing || changelogFeed.loading}
          >
            <LuRefreshCw size={15} className={apps.refreshing || changelogFeed.loading ? 'spin' : undefined} />
          </button>
          <button
            type="button"
            className="btn btn-icon topbar-privacy"
            aria-label="Privacy: automatic network calls"
            title="Privacy: automatic network calls"
            onClick={() => setPrivacyOpen(true)}
          >
            <LuShield size={15} />
          </button>
          <button
            type="button"
            className="btn btn-icon topbar-remove-all"
            aria-label="Move all apps to Trash…"
            title={removable.length === 0 ? 'No apps installed' : 'Move all apps to Trash…'}
            onClick={() => setConfirmRemoveAll(true)}
            disabled={removable.length === 0 || removingAll}
          >
            <LuTrash2 size={15} />
          </button>
          <AccountMenu account={account} />
        </div>
      </header>

      <main className="content">
        {selfBehind && self?.latest && selfBannerDismissed !== self.latest.version && (
          <div className="banner" role="status">
            <span className="pill pill-solid">Update</span>
            <span className="banner-text">Midnyte Apps {self.latest.version} is available.</span>
            <div className="banner-actions">
              <button type="button" className="link" onClick={() => setNotesFor('launcher')}>
                What’s new ↗
              </button>
              <button type="button" className="btn btn-primary btn-compact" onClick={updateSelf} disabled={selfUpdateDisabled} title={selfUpdateTitle}>
                {selfUpdating ? 'Updating…' : 'Update launcher'}
              </button>
              <button type="button" className="btn btn-icon" aria-label="Dismiss" onClick={() => setSelfBannerDismissed(self.latest?.version ?? null)}>
                <LuX size={14} />
              </button>
            </div>
          </div>
        )}
        {showBanner && studio.status?.latest && (
          <div className="banner" role="status">
            <span className="pill pill-solid">Update</span>
            <span className="banner-text">Midnyte Studio {studio.status.latest.version} is available.</span>
            <div className="banner-actions">
              <button type="button" className="link" onClick={() => setNotesFor('studio')}>
                What’s new ↗
              </button>
              <button type="button" className="btn btn-primary btn-compact" onClick={() => handlers.onInstall(STUDIO_APP)} disabled={studio.installing}>
                {studio.installing ? 'Updating…' : 'Update'}
              </button>
              <button type="button" className="btn btn-icon" aria-label="Dismiss" onClick={() => setBannerDismissed(true)}>
                <LuX size={14} />
              </button>
            </div>
          </div>
        )}

        {viewTab === 'changelog' ? (
          <ChangelogView
            changelog={changelogFeed}
            initialAppId={changelogAppFilter}
            onOpenExternalLink={(link) => void bridge.links.open(link)}
          />
        ) : (
          <>
            {marketingBanner !== null ? (
              <LauncherMarketingBanner
                banner={marketingBanner}
                onDismiss={(id) => {
                  setDismissedBanners((prev) => (prev.includes(id) ? prev : [...prev, id]));
                  void bridge.banners?.dismiss(id).then(setDismissedBanners, () => undefined);
                }}
                onCtaClick={(href) => {
                  void bridge.banners?.openHref(href).then((r) => report(r));
                }}
              />
            ) : null}
            <div className="toolbar">
              <div className="filters" role="group" aria-label="Filter apps">
                {FILTERS.map((f) => (
                  <button key={f} type="button" className="filter" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                    {FILTER_LABELS[f]} <span className="filter-count">{counts[f]}</span>
                  </button>
                ))}
              </div>
              <div className="toolbar-right">
                <label className="sort">
                  <span className="eyebrow">Sort</span>
                  <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
                    <option value="suite">Suite order</option>
                    <option value="name">Name</option>
                  </select>
                </label>
                <label className="search">
                  <LuSearch size={14} aria-hidden="true" />
                  <input
                    type="search"
                    placeholder="Search apps"
                    aria-label="Search apps"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
              </div>
            </div>

            {sections.length === 0 && <p className="empty">No apps match. Try another filter or search.</p>}

            {sections.map((group, i) => (
              <section key={group.section} className="section" aria-labelledby={`section-${group.section}`}>
                <div className="section-head">
                  <h2 className="eyebrow" id={`section-${group.section}`}>
                    <span className="section-index">{String(i + 1).padStart(2, '0')} /</span> {SECTION_LABELS[group.section]}
                  </h2>
                  <span className="eyebrow">
                    {group.apps.length} {group.apps.length === 1 ? 'app' : 'apps'}
                  </span>
                </div>
                {layout === 'grid' ? (
                  <div className="grid">
                    {group.apps.map((app) => (
                      <AppTile
                        key={app.id}
                        app={app}
                        view={viewOf(app)}
                        lockedTier={lockedTierOf(app)}
                        handlers={handlers}
                        menuItems={menuItemsFor(app)}
                      />
                    ))}
                  </div>
                ) : (
                  <AppTable
                    apps={group.apps}
                    viewOf={viewOf}
                    lockedTierOf={lockedTierOf}
                    handlers={handlers}
                    menuItemsFor={menuItemsFor}
                  />
                )}
              </section>
            ))}
            {account.state.status === 'signed-out' && (
              <AccountPrompt version={bridge.launcherVersion} onCreate={() => void account.signUp()} />
            )}
          </>
        )}
      </main>

      <footer className="statusbar">
        <span className="eyebrow">
          {checkedAgo(studio.status?.checkedAt, Date.now())} · {studio.status?.feedError ?? 'using the midnite-apps feed'}
        </span>
        <span className="statusbar-right">
          <button type="button" className="link eyebrow" onClick={() => void bridge.links.open('website')}>
            Website ↗
          </button>
          <button
            type="button"
            className="link eyebrow"
            onClick={() => {
              setChangelogAppFilter('all');
              setViewTab('changelog');
            }}
          >
            Changelog
          </button>
          <button
            type="button"
            className="link eyebrow"
            onClick={() => void bridge.links.open('issues')}
          >
            Report issue ↗
          </button>
          <span className="eyebrow">
            {APPS.length} apps · macOS {bridge.platform.arch}
          </span>
          <span className="statusbar-version">
            <button type="button" className="link eyebrow statusbar-version-number" title="Midnyte Apps release notes" onClick={() => setNotesFor('launcher')}>
              v{bridge.launcherVersion}
            </button>
            <button
              type="button"
              className="link eyebrow"
              onClick={updateSelf}
              disabled={selfUpdateDisabled}
              title={selfUpdateTitle}
            >
              {selfUpdating ? 'Updating…' : 'Update launcher'}
            </button>
          </span>
        </span>
      </footer>

      {detail && (
        <AppDetail
          app={detail}
          view={viewOf(detail)}
          lockedTier={lockedTierOf(detail)}
          handlers={handlers}
          changelogSummary={changelogFeed.summaryForApp(detail.id)}
          onViewInChangelog={(appId) => {
            setChangelogAppFilter(appId);
            setViewTab('changelog');
            setDetail(null);
          }}
          onRemoveReplaced={(id) => void apps.removeReplaced(id).then((r) => report(r, 'Moved the old app to the Trash.'))}
          onClose={() => setDetail(null)}
        />
      )}

      {notesFor !== null && (
        <div className="sheet-backdrop sheet-backdrop-center" onMouseDown={(e) => e.target === e.currentTarget && setNotesFor(null)}>
          <div className="dialog dialog-changelog" role="dialog" aria-modal="true" aria-labelledby="notes-title">
            <h2 id="notes-title" className="dialog-title">What’s new in {notesTitle(notesFor)}</h2>
            <ChangelogList result={changelog} onFull={() => void bridge.changelog.openFull(notesFor)} />
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={() => setNotesFor(null)} autoFocus>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmUninstall && (
        <div className="sheet-backdrop sheet-backdrop-center">
          <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="uninstall-title">
            <h2 id="uninstall-title" className="dialog-title">
              Move Midnyte {confirmUninstall.name} to the Trash?
            </h2>
            <p className="dialog-body">
              {confirmUninstall.id === 'studio'
                ? `Every app in this launcher runs in Midnyte Studio today, so all ${APPS.length} of them go with it. Your settings, repositories and media stay where they are, and you can put it back from the Trash.`
                : `Only Midnyte ${confirmUninstall.name} is removed — its app and its Dock icon. The other apps and Midnyte Studio stay, your data stays where it is, and you can put it back from the Trash.`}
            </p>
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={() => setConfirmUninstall(null)} autoFocus>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  const target = confirmUninstall;
                  setConfirmUninstall(null);
                  void apps.uninstall(target).then((r) => report(r, `Midnyte ${target.name} moved to the Trash.`));
                }}
              >
                Move to Trash
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmRemoveAll && (
        <div className="sheet-backdrop sheet-backdrop-center">
          <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="remove-all-title">
            <h2 id="remove-all-title" className="dialog-title">
              Move {removable.length === 1 ? 'this app' : `all ${removable.length} apps`} to the Trash?
            </h2>
            <ul className="dialog-list">
              {removable.map((app) => (
                <li key={app.id}>
                  Midnyte {app.name}
                  {app.id === 'studio' && studio.status?.running ? ' — running, will be skipped' : ''}
                </li>
              ))}
            </ul>
            <p className="dialog-body">
              {removable.some((app) => app.id === 'studio')
                ? `Every app in this launcher runs in Midnyte Studio today, so they all go with it. `
                : ''}
              An app that is running is skipped — quit it first. Midnyte Apps stays, your settings, repositories and media stay where
              they are, and you can put any of them back from the Trash.
            </p>
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={() => setConfirmRemoveAll(false)} autoFocus>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  setConfirmRemoveAll(false);
                  void removeAll(removable);
                }}
              >
                Move all to Trash
              </button>
            </div>
          </div>
        </div>
      )}

      {upgradeGate && (
        <div className="sheet-backdrop sheet-backdrop-center" onMouseDown={(e) => e.target === e.currentTarget && setUpgradeGate(null)}>
          <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="upgrade-gate-title">
            <h2 id="upgrade-gate-title" className="dialog-title">
              Midnyte {upgradeGate.app.name} requires {upgradeGate.minTier === 'team' ? 'Team' : 'Pro'}
            </h2>
            <p className="dialog-body">
              Upgrade your Midnyte plan to unlock Midnyte {upgradeGate.app.name}.
            </p>
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={() => setUpgradeGate(null)} autoFocus>
                Not now
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setUpgradeGate(null);
                  void bridge.accountExtras.manage();
                }}
              >
                Upgrade
              </button>
            </div>
          </div>
        </div>
      )}

      {privacyOpen && <PrivacyDialog bridge={bridge} onClose={() => setPrivacyOpen(false)} />}

      {toast && (
        <div className="toast" data-tone={toast.tone} role={toast.tone === 'error' ? 'alert' : 'status'}>
          <span>{toast.message}</span>
          <button type="button" className="btn btn-icon" aria-label="Dismiss" onClick={() => setToast(null)}>
            <LuX size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
