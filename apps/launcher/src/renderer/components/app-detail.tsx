import { useEffect, useRef } from 'react';
import type { IconType } from 'react-icons';
import { LuArrowUpRight, LuHistory, LuLock, LuX } from 'react-icons/lu';

import { FRAME_PARTS, MODULE_FEATURE_PREFIX, type AppFeature, type LauncherApp, type LegacyBundleAppId } from '../../common/catalog';
import type { ChangelogItem } from '../../common/changelog';
import { joinNames, replacesLine, swapOffer } from '../../common/migration';
import { getBridge } from '../bridge';
import { MODULE_GLYPHS } from '../app-glyphs';
import { appNumber } from '../model';
import type { AppView } from '../use-apps';
import { ChangelogList, changelogAppOf, useChangelog } from './changelog';
import { AppIcon } from './app-icon';
import { PrimaryAction, type ActionHandlers } from './primary-action';
import { StatusPill } from './status-pill';
import { AppWordmark } from './wordmark';

type FeatureGroup = {
  id: string;
  /** The module's name, or `null` for an app with no modules (Startup, Health). */
  heading: string | null;
  moduleId: string | null;
  glyph: IconType | null;
  tagline: string | null;
  vision: string | null;
  soon: boolean;
  features: readonly AppFeature[];
};

/** One group per module — an app with no modules gets a single ungrouped list. */
export function featureGroups(app: LauncherApp): FeatureGroup[] {
  if (app.modules.length === 0) {
    return [{ id: 'features', heading: null, moduleId: null, glyph: null, tagline: null, vision: null, soon: false, features: app.features }];
  }
  return app.modules.map((m) => ({
    id: m.id,
    heading: m.name,
    moduleId: m.id,
    glyph: MODULE_GLYPHS[m.id],
    // A host's own module reads as the app; an absorbed one carries its old tagline and vision.
    tagline: m.vision === undefined ? null : m.tagline,
    vision: m.vision ?? null,
    soon: m.comingSoon === true,
    features: m.features,
  }));
}

/**
 * The full sheet for one app: the vision, its features grouped by module (each feature, and each
 * module, opens Studio straight onto it), and the shared frame it is built on.
 */
export function AppDetail({
  app,
  view,
  lockedTier,
  handlers,
  changelogSummary,
  onViewInChangelog,
  onRemoveReplaced,
  onClose,
}: {
  app: LauncherApp;
  view: AppView;
  lockedTier?: 'pro' | 'team';
  handlers: ActionHandlers;
  changelogSummary?: {
    latestVersion: string | null;
    latestItems: ChangelogItem[];
    totalItems: number;
  };
  onViewInChangelog?: (appId: LauncherApp['id']) => void;
  /** Moves a retired app's old bundle to the Trash (offered once this host is installed). */
  onRemoveReplaced?: (id: LegacyBundleAppId) => void;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const changelogApp = view.state === 'coming-soon' ? null : changelogAppOf(app.id);
  const changelog = useChangelog(changelogApp);
  const groups = featureGroups(app);
  const canOpen = view.state === 'installed' || view.state === 'update';
  const offer = swapOffer(view.replaces, canOpen && view.source === 'bundle');
  const homeFeature = app.features.find((f) => JSON.stringify(f.target) === JSON.stringify(app.home));

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={`Midnyte ${app.name}`}
        style={{ ['--accent' as string]: app.accent }}
      >
        <header className="sheet-head">
          <span className="chip-number" data-brand={app.gradient === 'brand' || undefined}>{appNumber(app)}</span>
          <button ref={closeRef} type="button" className="btn btn-icon" aria-label="Close" onClick={onClose}>
            <LuX size={16} />
          </button>
        </header>

        <div className="sheet-hero">
          <AppIcon app={app} size={72} />
          <div>
            <h2 className="sheet-title">
              <AppWordmark app={app} />
            </h2>
            <p className="tile-tagline">{app.tagline}</p>
            <p className="tile-like">{app.like}</p>
          </div>
        </div>

        <div className="sheet-actions">
          <StatusPill state={view.state} installing={view.installing} />
          {lockedTier && (
            <span className="chip-tier" data-tier={lockedTier} aria-label={`${lockedTier === 'team' ? 'Team' : 'Pro'} plan required`}>
              <LuLock size={11} aria-hidden="true" />
              {lockedTier === 'team' ? 'Team' : 'Pro'}
            </span>
          )}
          <PrimaryAction app={app} view={view} handlers={handlers} />
        </div>

        {offer !== null && (
          <section className="sheet-section sheet-swap" aria-label="Replaces an installed app">
            <h3 className="eyebrow">{replacesLine(view.replaces)}</h3>
            <p className="sheet-note">
              {offer === 'install-host'
                ? `Midnyte ${app.name} now carries what ${joinNames(view.replaces)} did. Install it to move over; your old app keeps working until then.`
                : `Midnyte ${app.name} has everything ${joinNames(view.replaces)} had. Your data is already here; the old app can go.`}
            </p>
            {offer === 'remove-old' &&
              view.replaces.map((r) => (
                <button key={r.id} type="button" className="btn" onClick={() => onRemoveReplaced?.(r.id)}>
                  Move Midnyte {r.name} to Trash
                </button>
              ))}
          </section>
        )}

        <section className="sheet-section">
          <h3 className="eyebrow">Vision</h3>
          <p className="sheet-vision">{app.vision}</p>
        </section>

        {changelogApp !== null && (
          <section className="sheet-section" aria-label="What’s new">
            <h3 className="eyebrow">What’s new</h3>
            <ChangelogList result={changelog} onFull={() => void getBridge().changelog.openFull(changelogApp)} />
          </section>
        )}

        {groups.map((group) => (
          <section key={group.id} className="sheet-section" aria-label={group.heading ? `${group.heading} module` : 'Features'}>
            <div className="module-head">
              <h3 className="eyebrow">
                {group.glyph && <group.glyph size={13} aria-hidden="true" />}
                {group.heading ?? 'Features'}
                {group.soon && <span className="module-soon">Coming soon</span>}
              </h3>
              {group.moduleId && !app.comingSoon && !group.soon && (
                <button
                  type="button"
                  className="link"
                  disabled={!canOpen}
                  onClick={() => handlers.onOpen(app, `${MODULE_FEATURE_PREFIX}${group.moduleId}`)}
                  aria-label={`Open ${group.heading} module`}
                >
                  Open module <LuArrowUpRight size={12} aria-hidden="true" />
                </button>
              )}
            </div>
            {group.tagline && <p className="module-tagline">{group.tagline}</p>}
            {group.vision && <p className="sheet-vision">{group.vision}</p>}
            <ul className="feature-list">
              {group.features.map((f) => (
                <li key={f.id} className="feature-row">
                  <span>
                    <span className="feature-label">{f.label}</span>
                    <span className="feature-blurb">{f.blurb}</span>
                  </span>
                  {!app.comingSoon && !group.soon && (
                    <button
                      type="button"
                      className="link"
                      disabled={!canOpen}
                      onClick={() => handlers.onOpen(app, f.id)}
                      aria-label={`Open ${f.label}`}
                    >
                      Open <LuArrowUpRight size={12} aria-hidden="true" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}

        {changelogSummary && changelogSummary.totalItems > 0 && (
          <section className="sheet-section sheet-changelog" aria-label="Recent updates">
            <div className="module-head">
              <h3 className="eyebrow">
                <LuHistory size={13} aria-hidden="true" />
                {app.id === 'studio' ? 'Suite Changelog' : "What's New"}
                {changelogSummary.latestVersion && (
                  <span className="changelog-version-tag">v{changelogSummary.latestVersion}</span>
                )}
              </h3>
              {onViewInChangelog && (
                <button
                  type="button"
                  className="link"
                  onClick={() => onViewInChangelog(app.id)}
                  aria-label={`View ${app.name} in changelog`}
                >
                  View in Changelog ({changelogSummary.totalItems}) <LuArrowUpRight size={12} aria-hidden="true" />
                </button>
              )}
            </div>
            <ul className="changelog-sheet-list">
              {changelogSummary.latestItems.map((item) => (
                <li key={item.id} className="changelog-sheet-item">
                  <span className={`changelog-pill pill-${item.category.toLowerCase()}`}>
                    {item.category}
                  </span>
                  <div className="changelog-sheet-item-body">
                    <span className="changelog-sheet-item-title">{item.title}</span>
                    {item.body && <span className="changelog-sheet-item-text">{item.body}</span>}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="sheet-section">
          <h3 className="eyebrow">Built on the Midnyte frame</h3>
          <ul className="shell-list">
            {FRAME_PARTS.map((part) => (
              <li key={part.label} title={part.blurb}>
                {part.label}
              </li>
            ))}
          </ul>
        </section>

        {app.id !== 'studio' && view.source === 'studio' && !app.comingSoon && (
          <p className="sheet-note">
            Midnyte {app.name} runs inside Midnyte Studio for now. Open lands on
            {homeFeature ? ` ${homeFeature.label}` : ' its home'} in Studio; once Midnyte {app.name} ships on its
            own, this tile installs it directly.
          </p>
        )}
      </aside>
    </div>
  );
}
