import { assetHref } from '../routes';

/**
 * The midnite apps, as the site presents them.
 *
 * **A copy, not an import.** The launcher's own list is
 * `apps/launcher/src/common/catalog.ts`, and the site may not reach across a
 * package boundary for it: the website is off the graph so it can move out of
 * this repo, and a static marketing bundle has no use for the launcher's
 * `StudioTarget`s or `ViewId`s anyway. So this file carries only what a visitor
 * reads (name, colour, pitch, features) and is kept in step by hand. When an
 * app is added to, renamed in, reordered in or promoted out of "coming soon" in
 * the launcher's list, it changes here too, and its logo is copied into
 * `public/img/apps/` from `apps/launcher/src/renderer/assets/app-logos/`.
 *
 * **In the launcher's order, as one list.** The launcher has one section now
 * (Phase 124 Theme F): Coder, Creator, Cleaner, Vault, Monitor and Capture are
 * modules inside a host app rather than apps of their own, so the site has no
 * "utilities" group either. An app's features are its modules' features, in
 * module order, exactly as the launcher flattens them.
 *
 * **Available apps only.** The launcher also lists apps marked `comingSoon`;
 * the site leaves them out until they can be opened, so nothing here promises
 * a product a visitor cannot install.
 *
 * Copy is the launcher's, rewritten where it used a dash as punctuation: the
 * site's house style has none in visitor-facing text (`landing-copy.test.tsx`).
 */

export type SiteAppFeature = { label: string; blurb: string };

export type SiteApp = {
  /** The app's id, and the URL fragment on the Apps page (`/apps/#gamedev`). */
  id: string;
  /** The second half of the wordmark: Midnyte **GameDev**. */
  name: string;
  /** The app's accent, as the launcher draws it. */
  accent: string;
  /**
   * Four stops read off the app's logo, darkest first: the deep shade, the
   * logo's own two tones, and one neighbouring hue so the hero's gradient moves
   * through a spectrum rather than pulsing one colour. The crescent logos are a
   * single hue on a dark tile, so the first three are that hue and the fourth is
   * what keeps the background alive.
   */
  spectrum: readonly [string, string, string, string];
  /** One line under the name. */
  tagline: string;
  /** The tools it stands beside, for orientation, never a claim of parity. */
  like: string;
  /** What the app is for, in two or three sentences. */
  vision: string;
  features: readonly SiteAppFeature[];
  /**
   * `false` for an app Studio does not host (the launcher's `studioHostable:
   * false`): it runs only as its own bundle, so the site does not say "Runs in
   * Studio" about it. Defaults to true.
   */
  inStudio?: boolean;
};

/** Module features, shared where the launcher shares the module (Accountant sits in Money and Startup). */
const ACCOUNTANT: readonly SiteAppFeature[] = [
  { label: 'Accounting', blurb: 'Double entry bookkeeping and ledger tracking' },
  { label: 'Tax Calculation', blurb: 'Automated deductions, estimates and filing prep' },
  { label: 'Financial Reports', blurb: 'Balance sheets, P&L and cash flow' },
];
const CREATOR: readonly SiteAppFeature[] = [
  { label: 'Docs', blurb: 'Markdown documents with threads' },
  { label: 'Images', blurb: 'Prompts, providers and variations' },
  { label: 'Audio', blurb: 'Songs, loops and soundtracks' },
  { label: 'Video', blurb: 'Editorial scripts into cuts' },
];

export const SITE_APPS: readonly SiteApp[] = [
  {
    id: 'studio',
    name: 'Studio',
    accent: '#8b5cf6',
    spectrum: ['#2b3a8f', '#4f7cf7', '#8245ba', '#c056d6'],
    tagline: 'Every midnyte app in one window',
    like: 'The whole suite, for power users',
    vision:
      'The master tool: every app beside it, in one desktop application with one rail. It is what the suite is built from today, and it stays the place for anyone who would rather have all of it at once.',
    features: [
      { label: 'Home', blurb: 'The landing page' },
      { label: 'Git Graph', blurb: 'The commit graph' },
      { label: 'Dashboard', blurb: 'Everything at a glance' },
    ],
  },
  {
    id: 'agents',
    name: 'Agents',
    accent: '#8b5cf6',
    spectrum: ['#2e1f6b', '#6a48b9', '#ac8fed', '#e879f9'],
    tagline: 'Chats, councils, graphs, code and creative tools',
    like: 'Like ChatGPT Desktop, LangGraph Studio and GitKraken',
    vision:
      'One place to talk to every agent CLI you have, put several of them on a question at once, and wire them into graphs that run on their own. Conversations keep their changes reviewable, a council answers with a synthesis rather than five tabs, and the repository loop (sessions, tasks, forge) and the creative studio sit in the same window.',
    features: [
      { label: 'Chats', blurb: 'Agent CLI conversations with reviewable changes' },
      { label: 'Councils', blurb: 'Several agents on one question, one synthesis' },
      { label: 'Graphs', blurb: 'Agent workflows as runnable graphs' },
      { label: 'Models', blurb: 'Local models, run on your own machine' },
      { label: 'Tools (MCP)', blurb: 'MCP servers your agents can call' },
      { label: 'Sessions', blurb: 'Agent sessions across your worktrees' },
      { label: 'Tasks', blurb: 'Boards, issues and what is next' },
      { label: 'Git Forge', blurb: 'Pull requests, checks and reviews' },
      { label: 'API Explorer', blurb: 'Requests, collections and environments' },
      { label: 'DB Explorer', blurb: 'Browse and query your databases' },
      ...CREATOR,
    ],
  },
  {
    id: 'gamedev',
    name: 'GameDev',
    accent: '#10b981',
    spectrum: ['#064e3b', '#128a62', '#54c8a1', '#a3e635'],
    tagline: 'Maps, terrains, models, sprites and games',
    like: 'Like Tiled, Blockbench and World Machine',
    vision:
      'Make a game from real ground up: frame a place on a map, turn it into terrain, build the models and sprites that live on it, and play-test the result, with agents doing the heavy lifting through the midnite MCP tools.',
    features: [
      { label: 'Maps', blurb: 'Real places, measured and captured' },
      { label: 'Terrains', blurb: 'Heightmaps into game-ready landscapes' },
      { label: '3D Models', blurb: 'Spec, render, look, patch' },
      { label: 'Sprites', blurb: 'Sheets, tilesets and parallax' },
      { label: 'Games', blurb: 'Build and play-test' },
      ...CREATOR,
    ],
  },
  {
    id: 'guardian',
    name: 'Guardian',
    accent: '#e11d48',
    spectrum: ['#5f0b20', '#b0173c', '#f0607f', '#a855f7'],
    tagline: 'Antivirus, secrets, cleanup and live monitoring',
    like: 'Like CrowdStrike, 1Password and iStat Menus',
    vision:
      'Defend your machine against rogue agent actions, malicious tool executions and external threats with proactive behavioral defense and runtime isolation, with the keys it guards in an encrypted vault, the caches it can clear, and the machine’s live state in view.',
    features: [
      { label: 'Antivirus', blurb: 'Real-time filesystem and process scanning' },
      { label: 'Agentic Self-Defense', blurb: 'Guardrails and behavioral anomaly detection' },
      { label: 'Network Monitor', blurb: 'Inspect outbound connections and API calls' },
      { label: 'Secrets', blurb: 'API keys and provider tokens' },
      { label: 'Accounts', blurb: 'Forge and database logins' },
      { label: 'Workspace optimizer', blurb: 'Reclaim space from caches and stale trees' },
      { label: 'System health', blurb: 'CPU, memory, processes and open ports' },
      { label: 'Agent sessions', blurb: 'What is running, and for how long' },
      { label: 'Diagnostics', blurb: 'The terminal broker and token spend' },
    ],
  },
  {
    id: 'media',
    name: 'Media',
    accent: '#facc15',
    spectrum: ['#6b4a0c', '#b99816', '#f5d75e', '#fb923c'],
    tagline: 'Your own media server for films, shows, music and photos',
    like: 'Like Plex and Jellyfin',
    vision:
      'Point it at your folders and it becomes a library: films and shows with artwork and watch progress, music, and photos, streamed to every screen in the house. Transcoded on the fly, with nothing leaving your network unless you ask it to.',
    features: [
      { label: 'Movies & Shows', blurb: 'A browsable library with progress' },
      { label: 'Music', blurb: 'Albums, artists and playlists' },
      { label: 'Photos', blurb: 'Albums from your folders' },
      ...CREATOR,
    ],
  },
  {
    id: 'money',
    name: 'Money',
    accent: '#84cc16',
    spectrum: ['#2f4a10', '#659619', '#a0d354', '#34d399'],
    tagline: 'Stocks, investments, crypto, trading and the books',
    like: 'Like Robinhood, Yahoo Finance and QuickBooks',
    vision:
      'Every account you hold in one view (brokerage, crypto and cash) with live prices, allocation and performance over time, and the trades themselves a click away, with an agent to explain what moved and why. Bookkeeping and tax estimates sit beside it.',
    features: [
      { label: 'Stocks', blurb: 'Watchlists, quotes and charts' },
      { label: 'Investments', blurb: 'Portfolio, allocation and returns' },
      { label: 'Crypto', blurb: 'Coins and wallets beside everything else' },
      { label: 'Trading', blurb: 'Place and track orders' },
      ...ACCOUNTANT,
    ],
  },
  {
    id: 'mind',
    name: 'Mind',
    accent: '#0ea5e9',
    spectrum: ['#0b3d5c', '#137dad', '#4fb8e7', '#818cf8'],
    tagline: 'Notes, spaced review, screenshots and clipboard',
    like: 'Like Obsidian, Anki and CleanShot X',
    vision:
      'A second brain that stays on your disk: notes you capture in a keystroke (or a screenshot, a recording, a clipboard history), then turned into flashcards and brought back on a schedule, so what you wrote down is still something you know a month later.',
    features: [
      { label: 'Notes', blurb: 'Quick capture, linked and searchable' },
      { label: 'Review', blurb: 'Notes into flashcards, on a schedule' },
      { label: 'Screenshots', blurb: 'Regions, windows and whole screens' },
      { label: 'Recordings', blurb: 'A screen or a window, as a clip' },
      { label: 'Clipboard', blurb: 'An opt-in history of what you copied' },
    ],
  },
  {
    id: 'browser',
    name: 'Browser',
    accent: '#f59e0b',
    spectrum: ['#6b2a0c', '#b2750f', '#edb049', '#fb7185'],
    tagline: 'A browser that agents can drive',
    like: 'Like Arc, with an agent in the seat',
    vision:
      'A focused browser with per-site isolation and the companion beside it: something an agent can read, steer and test against, not just a window you look through.',
    features: [{ label: 'Browse', blurb: 'Per-site isolation, with the companion beside it' }],
  },
  {
    id: 'science',
    name: 'Science',
    accent: '#06b6d4',
    spectrum: ['#0a4452', '#0e8aa3', '#4cc9e0', '#818cf8'],
    tagline: 'Maths, physics, chemistry, biology, 3D visualization and simulation',
    like: 'Like Wolfram, Jupyter and ChimeraX',
    vision:
      'A unified scientific environment for research, mathematical computing, simulation and 3D visualization of molecular and physical structures, with agent simulations, virtual worlds and cellular automata to follow.',
    features: [
      { label: 'Research', blurb: 'Notebooks with LaTeX, units and matrices' },
      { label: 'Visualization', blurb: 'Function plots and 3D molecules' },
      { label: 'Templates', blurb: 'Starter notebooks per discipline' },
      { label: 'Agent Environments', blurb: 'Multi-agent interactions in 3D sandboxes' },
      { label: 'Virtual Worlds', blurb: 'Solar systems, celestial physics and gravity' },
      { label: 'Emergence', blurb: 'Cellular automata and Conway’s Game of Life' },
    ],
    inStudio: false,
  },
  {
    id: 'startup',
    name: 'Startup',
    accent: '#8b5cf6',
    spectrum: ['#2e1f6b', '#6a48b9', '#ac8fed', '#38bdf8'],
    tagline: 'Roadmap, costs and lightweight ERP',
    like: 'Like Linear, Carta and NetSuite',
    vision:
      'All the foundational tooling for early-stage companies: clear milestone roadmaps, live burn rate and runway modeling, and modular lightweight ERP.',
    features: [
      { label: 'Roadmap', blurb: 'Milestones, dependencies and product timeline' },
      { label: 'Costs & Runway', blurb: 'Live burn tracking and financial modeling' },
      { label: 'ERP', blurb: 'Invoicing, vendor management and contracts' },
      ...ACCOUNTANT,
    ],
  },
  {
    id: 'health',
    name: 'Health',
    accent: '#f43f5e',
    spectrum: ['#6b1228', '#b92f4f', '#f08aa0', '#fb923c'],
    tagline: 'Health metrics, nutrition, meal and workout plans',
    like: 'Like Apple Health, MyFitnessPal and Strava',
    vision:
      'Track your personal wellness with total privacy: log biometrics, record meals and calories, plan progressive workout routines, and analyze long-term trends.',
    features: [
      { label: 'Biometrics', blurb: 'Optional profile, weight and body measurements' },
      { label: 'Nutrition', blurb: 'Meal log, saved foods and a calorie target' },
      { label: 'Workout Plans', blurb: 'Weekly plans with automatic progressive overload' },
      { label: 'Progress', blurb: 'Trend charts and a weekly report' },
    ],
    inStudio: false,
  },
  {
    id: 'git',
    name: 'Git',
    accent: '#f05133',
    spectrum: ['#5c1a0c', '#b23a1d', '#f58466', '#facc15'],
    tagline: 'A local forge on your Mac, with mirrors of your repos',
    like: 'Like Gitea and Forgejo',
    vision:
      'Keep your repositories on a forge that lives on your own Mac: read-only mirrors of your repos, a Forgejo forge in a container, and workflow runs that execute locally, with nothing leaving the machine.',
    features: [
      { label: 'Local forge', blurb: 'A Forgejo forge in a container, on this Mac' },
      { label: 'Mirrors', blurb: 'Read-only copies of your repositories' },
      { label: 'Runners', blurb: 'Run workflows locally with act or a Forgejo runner' },
    ],
  },
];

/**
 * Apps that were folded into another one, and the app that holds them now. Their
 * old `/apps/#<id>` fragments are published links, so they land on the host's
 * slide rather than on the first one. Mirrors the launcher's `LEGACY_APP_HOSTS`,
 * plus `vanguard`, Guardian's old name, and `gamer`, GameDev's.
 */
export const RETIRED_APP_HOSTS: Readonly<Record<string, string>> = {
  gamer: 'gamedev',
  coder: 'agents',
  creator: 'agents',
  vanguard: 'guardian',
  vault: 'guardian',
  cleaner: 'guardian',
  monitor: 'guardian',
  capture: 'mind',
};

/** The launcher's own spectrum: the brand ramp Studio wears, for the landing hero. */
export const LAUNCHER_SPECTRUM: SiteApp['spectrum'] = ['#2b3a8f', '#4f7cf7', '#8245ba', '#c056d6'];

/**
 * The frame every midnite app is built on: present in each of them, never an
 * app of its own. The launcher's `FRAME_PARTS`, in the same order.
 */
export const FRAME_PARTS: readonly SiteAppFeature[] = [
  { label: 'Layout', blurb: 'Title bar with breadcrumbs, nav rail and status bar' },
  { label: 'Terminal', blurb: 'Integrated terminals that survive restarts' },
  { label: 'Companion', blurb: 'The voice and chat assistant docked on the right' },
  { label: 'Loops', blurb: 'Recurring agent runs, on a schedule' },
  { label: 'Browser', blurb: 'An embedded browser panel' },
  { label: 'Explorer', blurb: 'Files, search and the workspace tree' },
  { label: 'Git Graph', blurb: 'The commit graph, for any repo you open' },
  { label: 'Knowledge', blurb: 'The graph linking code, notes and conversations' },
];

/** A base-aware URL for an app's logo, copied from the launcher into `public/img/apps/`. */
export const appLogoHref = (id: string): string => assetHref(`img/apps/${id}.png`);

/**
 * A base-aware URL for an app's screen loop: a 640×480 GIF of three of its
 * screens, in `public/img/apps/shots/`. They are captured from the apps'
 * renderers against the e2e mock bridge (no real data), so every value in
 * them is fixture data. Between 8 and 50 KB each, so the carousel can show all
 * of them without a loading cost worth a placeholder.
 */
export const appShotHref = (id: string): string => assetHref(`img/apps/shots/${id}.gif`);

/**
 * The index of the app a URL fragment names (or, for a retired app's old
 * fragment, the app that holds it now), or `null` for anything else.
 */
export const appIndexFromHash = (hash: string, apps: readonly SiteApp[] = SITE_APPS): number | null => {
  const raw = hash.replace(/^#/, '');
  const id = Object.hasOwn(RETIRED_APP_HOSTS, raw) ? RETIRED_APP_HOSTS[raw]! : raw;
  const index = apps.findIndex((app) => app.id === id);
  return index === -1 ? null : index;
};

/**
 * The app's spectrum as CSS custom properties, for the aurora and the pills to
 * read. One object so every surface that wears an app's colours (the hero
 * slide, the card, the page glow) names the same four variables.
 */
export const spectrumVars = (spectrum: SiteApp['spectrum']): Record<string, string> => ({
  '--app-c1': spectrum[0],
  '--app-c2': spectrum[1],
  '--app-c3': spectrum[2],
  '--app-c4': spectrum[3],
});
