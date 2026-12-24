// vitest/jsdom: what the secrets list and detail show, and when a value leaves the page. Values are made up.
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SECRET_KEYS } from '@midnite/studio-shared';

import { filterSecretGroups, SECRET_GROUPS, secretLabel } from './secret-catalog';
import { mount, openSecret, openTab, resetVault } from './test-harness';

const A = 'ollama.apiKey';
const B = 'media.openaiApiKey';
const VALUE = 'fake-value-never-real';
const DRAFT = 'fake-draft-never-real';

/** Everything a person, a screen reader or a store could read back. Input values are not in the markup. */
function everywhere(): string {
  const attributes = [...document.querySelectorAll('*')].flatMap((el) => [...el.attributes].map((a) => a.value));
  const inputs = [...document.querySelectorAll('input')].map((i) => i.value);
  const stored = [localStorage, sessionStorage].map((s) => JSON.stringify({ ...s }));
  return [document.body.textContent, ...attributes, ...inputs, ...stored].join('\n');
}

let logs: { mock: { calls: unknown[][] } }[] = [];
beforeEach(() => {
  logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m));
});
afterEach(() => {
  resetVault();
  const written = JSON.stringify(logs.flatMap((l) => l.mock.calls.map((c) => c.map(String))));
  vi.restoreAllMocks();
  vi.useRealTimers();
  expect(written).not.toContain(VALUE);
  expect(written).not.toContain(DRAFT);
});

async function mountRevealed() {
  const kit = mount(undefined, { stored: [A, B] });
  kit.vaultSecrets.revealOnce.mockResolvedValue({ ok: true, revealed: VALUE });
  await openSecret(A);
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Reveal' })));
  expect(screen.getByRole('region', { name: /^Secret value for/ }).textContent).toBe(VALUE);
  return kit;
}

async function typeDraft() {
  await openSecret(A);
  fireEvent.click(await screen.findByRole('button', { name: /^(Set|Rotate)$/ }));
  fireEvent.change(screen.getByLabelText(/^New value for/), { target: { value: DRAFT } });
}

/** A reveal whose reply the test decides when to deliver. */
function heldReveal(kit: ReturnType<typeof mount>) {
  let deliver!: () => Promise<void>;
  kit.vaultSecrets.revealOnce.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        deliver = () => act(async () => resolve({ ok: true, revealed: VALUE }));
      }),
  );
  return () => deliver();
}

describe('the secrets list', () => {
  it('groups every key the vault can hold exactly once, all labelled', () => {
    const keys = SECRET_GROUPS.flatMap((g) => g.keys);
    expect([...keys].sort()).toEqual([...SECRET_KEYS].sort());
    for (const key of keys) expect(secretLabel(key)).not.toBe(key);
  });

  it('searches the label and the key id', () => {
    expect(filterSecretGroups('sketchfab').flatMap((g) => g.keys)).toEqual(['media.sketchfabApiToken']);
    expect(filterSecretGroups('FINANCE.').flatMap((g) => g.keys)).toEqual(['finance.twelveData']);
    expect(filterSecretGroups('  ')).toHaveLength(2);
    expect(filterSecretGroups('nothing-like-this')).toEqual([]);
  });

  it('narrows the list, says when nothing matches, and leaves the open detail alone', async () => {
    mount();
    await openSecret(A);
    const search = screen.getByLabelText('Search secrets');
    fireEvent.change(search, { target: { value: 'gemini' } });
    expect(screen.queryByTestId(`secret-row-${A}`)).toBeNull();
    expect(screen.getByTestId('secret-row-media.geminiApiKey')).toBeDefined();
    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(screen.getByText('No secret matches.')).toBeDefined();
    expect(screen.getByRole('heading', { level: 3, name: secretLabel(A) })).toBeDefined();
  });

  it('marks the open row, and shows label, key, state and dots for its value', async () => {
    mount();
    await openSecret(A);
    expect(screen.getByTestId(`secret-row-${A}`).getAttribute('aria-current')).toBe('true');
    const detail = within(screen.getByTestId('secret-detail'));
    expect(detail.getByText(A)).toBeDefined();
    await waitFor(() => expect(detail.getByTestId('secret-status').textContent).toBe('Set'));
    expect(detail.getByRole('region').textContent).toMatch(/^•+$/);
  });

  it('offers only Set on an empty key', async () => {
    mount();
    await openSecret(B);
    const detail = within(screen.getByTestId('secret-detail'));
    await waitFor(() => expect(detail.getByTestId('secret-status').textContent).toBe('Not set'));
    expect(detail.getAllByRole('button').map((b) => b.textContent)).toEqual(['Set']);
  });
});

describe('a revealed value leaves the page', () => {
  const leaving: [string, (kit: ReturnType<typeof mount>) => Promise<void>][] = [
    ['on Mask', async () => void fireEvent.click(screen.getByRole('button', { name: 'Mask' }))],
    ['on selecting another secret', () => openSecret(B)],
    ['on selecting another and coming back', async () => { await openSecret(B); await openSecret(A); }],
    ['on switching tab', () => openTab('Audit')],
    ['on switching tab and coming back', async () => { await openTab('Audit'); await openTab('Secrets'); }],
    ['on starting to rotate it', async () => void fireEvent.click(screen.getByRole('button', { name: 'Rotate' }))],
    ['on the window losing focus', async () => act(async () => void window.dispatchEvent(new Event('blur')))],
    ['on unmount', async (kit) => kit.view.unmount()],
  ];
  it.each(leaving)('%s', async (_name, leave) => {
    const kit = await mountRevealed();
    await leave(kit);
    expect(everywhere()).not.toContain(VALUE);
  });

  it('on Lock Vault, before the lock has even answered', async () => {
    const { vaultLock } = await mountRevealed();
    vaultLock.lock.mockReturnValueOnce(new Promise(() => undefined));
    fireEvent.click(screen.getByRole('button', { name: 'Lock Vault' }));
    expect(everywhere()).not.toContain(VALUE);
    expect(screen.getByRole('button', { name: 'Reveal' })).toBeDefined();
  });

  it('when the vault locks by itself', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { vaultLock } = await mountRevealed();
    await vaultLock.lock();
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(screen.getByText('Locked')).toBeDefined();
    expect(everywhere()).not.toContain(VALUE);
  });

  it('after 30 seconds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await mountRevealed();
    await act(async () => vi.advanceTimersByTimeAsync(30_000));
    expect(everywhere()).not.toContain(VALUE);
    expect(screen.getByRole('button', { name: 'Reveal' })).toBeDefined();
  });

  it('and is never stored while it is shown', async () => {
    await mountRevealed();
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).not.toContain(VALUE);
    const attributes = [...document.querySelectorAll('*')].flatMap((el) => [...el.attributes].map((a) => a.value));
    expect(attributes.join('\n')).not.toContain(VALUE);
  });
});

describe('a reveal that answers late', () => {
  const moves: [string, () => Promise<void>][] = [
    ['another secret is selected', () => openSecret(B)],
    ['another was selected and then the same one again', async () => { await openSecret(B); await openSecret(A); }],
    ['another tab is open', () => openTab('Audit')],
    ['the tab was left and reopened', async () => { await openTab('Audit'); await openTab('Secrets'); }],
    ['the vault was locked', async () => act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Lock Vault' })))],
    ['the secret is being rotated', async () => void fireEvent.click(screen.getByRole('button', { name: 'Rotate' }))],
    ['a rotation was opened and cancelled', async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Rotate' }));
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    }],
  ];
  it.each(moves)('shows nothing once %s', async (_name, move) => {
    const kit = mount(undefined, { stored: [A, B] });
    await openSecret(A);
    const deliver = heldReveal(kit);
    fireEvent.click(screen.getByRole('button', { name: 'Reveal' }));
    await move();
    await deliver();
    expect(everywhere()).not.toContain(VALUE);
    expect(screen.queryByRole('button', { name: 'Mask' })).toBeNull();
  });
});

describe('a typed draft leaves the page', () => {
  const leaving: [string, (kit: ReturnType<typeof mount>) => Promise<void>][] = [
    ['on Cancel', async () => void fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))],
    ['on Save', async () => act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Save' })))],
    ['on selecting another secret and coming back', async () => { await openSecret(B); await openSecret(A); }],
    ['on switching tab and coming back', async () => { await openTab('Audit'); await openTab('Secrets'); }],
    ['on locking', async () => act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Lock Vault' })))],
    ['on unmount', async (kit) => kit.view.unmount()],
  ];
  it.each(leaving)('%s', async (_name, leave) => {
    const kit = mount();
    await typeDraft();
    await leave(kit);
    expect(everywhere()).not.toContain(DRAFT);
    expect(document.querySelector('input[type="password"]')).toBeNull();
  });

  it('stays, with the reason, when the save fails', async () => {
    const { secrets } = mount();
    await typeDraft();
    secrets.set.mockRejectedValueOnce(new Error('The vault is locked'));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })));
    expect(screen.getByRole('alert').textContent).toBe('The vault is locked');
    expect((screen.getByLabelText(/^New value for/) as HTMLInputElement).value).toBe(DRAFT);
  });

  it('drops a breach answer about text that has since changed', async () => {
    const { vaultBreach } = mount();
    await typeDraft();
    let answer!: (r: { breached: boolean; count: number; checkedAt: number }) => void;
    vaultBreach.check.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    fireEvent.click(screen.getByRole('button', { name: 'Check breach' }));
    expect(vaultBreach.check).toHaveBeenCalledWith({ password: DRAFT });
    fireEvent.change(screen.getByLabelText(/^New value for/), { target: { value: `${DRAFT}-2` } });
    await act(async () => answer({ breached: true, count: 9, checkedAt: 1 }));
    expect(screen.queryByText(/Breached/)).toBeNull();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Check breach' })));
    expect(screen.getByText('Clean')).toBeDefined();
  });
});

describe('narrow widths', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows the list, then the detail, with focus following both ways', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 360 } as DOMRect);
    mount();
    await screen.findByTestId(`secret-row-${A}`);
    await waitFor(() => expect(screen.queryByTestId('secret-detail')).toBeNull());
    // Only the open tab spells its name, but every tab keeps it for a screen reader.
    expect(screen.getAllByRole('tab').map((t) => t.textContent).filter(Boolean)).toEqual(['Secrets']);
    expect(screen.getByRole('tab', { name: 'Backup' })).toBeDefined();
    await openSecret(A);
    expect(screen.queryByRole('navigation', { name: 'Secrets list' })).toBeNull();
    expect(document.activeElement?.textContent).toBe(secretLabel(A));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Back to secrets' })));
    expect(document.activeElement).toBe(screen.getByTestId(`secret-row-${A}`));
    expect(screen.queryByTestId('secret-detail')).toBeNull();
  });
});
