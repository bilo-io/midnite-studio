import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { WorkflowsView } from '@midnite/studio-feature-workflows/renderer/testing';
import { fixtures } from '../../../test-support/fixtures';
import { renderView } from '../../../test-support/render';

/*
  The assembled Workflows view (list + palette + canvas + inspector + run history) under jsdom,
  over the real mock bridge. Vitest twin of the e2e tests this replaced in `e2e/workflows.spec.ts`:
  everything that needs no real pointer, layout or compositor. What stays in e2e is the drag, the
  cycle-rejecting connect, the panel resize, the palette drag-drop, the collapse geometry, the
  "Run Graph" palette chord and the inspector's off-screen check.
*/
beforeAll(() => {
  class StubResizeObserver {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
  vi.stubGlobal('ResizeObserver', StubResizeObserver);
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn().mockReturnValue(false);
  vi.setConfig({ testTimeout: 20000 });
});

afterEach(() => cleanup());

const canvas = () => screen.getByRole('application', { name: 'Graph canvas' });
const nodes = (container: HTMLElement) => container.querySelectorAll('[data-node-id]');

async function open(): Promise<HTMLElement> {
  const { container } = renderView(<WorkflowsView />, { fixtures });
  fireEvent.click(await screen.findByRole('button', { name: 'New graph' }));
  await screen.findByRole('application', { name: 'Graph canvas' });
  return container;
}

/** A palette row is a `<button>` wearing `role="listitem"`. */
const addNode = (label: string) => fireEvent.click(screen.getByRole('listitem', { name: `Add ${label} node` }));

async function select(container: HTMLElement): Promise<void> {
  await waitFor(() => expect(container.querySelector('.react-flow__node')).not.toBeNull());
  fireEvent.click(container.querySelector('.react-flow__node')!);
}

describe('Workflows view, assembled', () => {
  it('creating a workflow selects it and shows the canvas', async () => {
    await open();
    expect(screen.getAllByText('Untitled graph').length).toBeGreaterThan(0);
    expect(canvas()).toBeTruthy();
  });

  it('adds a node from the toolbar', async () => {
    const container = await open();
    addNode('HTTP');
    await waitFor(() => expect(nodes(container)).toHaveLength(1));
    expect(within(canvas()).getByText('HTTP', { exact: true })).toBeTruthy();
  });

  it('selects a node and removes it on Delete', async () => {
    const container = await open();
    addNode('Note');
    await select(container);
    fireEvent.keyDown(canvas(), { key: 'Delete' });
    await waitFor(() => expect(nodes(container)).toHaveLength(0));
  });

  it('Undo restores a deleted node and Redo removes it again', async () => {
    const container = await open();
    addNode('Note');
    await waitFor(() => expect(nodes(container)).toHaveLength(1));
    await select(container);
    fireEvent.keyDown(canvas(), { key: 'Delete' });
    await waitFor(() => expect(nodes(container)).toHaveLength(0));

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(nodes(container)).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
    await waitFor(() => expect(nodes(container)).toHaveLength(0));
  });

  it('selecting a node opens its inspector, and an invalid URL disables Run', async () => {
    const container = await open();
    addNode('HTTP');
    await select(container);
    const url = await screen.findByLabelText('URL');

    const run = screen.getByRole('button', { name: 'Run', exact: true });
    expect((run as HTMLButtonElement).disabled).toBe(true);
    expect(run.getAttribute('title')).toMatch(/has no URL/);

    fireEvent.change(url, { target: { value: 'https://example.com' } });
    await waitFor(() => expect((run as HTMLButtonElement).disabled).toBe(false));
  });

  it('running a workflow, viewing it in history, and returning to editing', async () => {
    const container = await open();
    addNode('HTTP');
    await select(container);
    fireEvent.change(await screen.findByLabelText('URL'), { target: { value: 'https://example.com' } });

    // The mock's `workflow.run()` reads the last SAVED workflow, so wait for the auto-save to land.
    const bridge = (window as unknown as { midniteStudio: { workflow: { list: () => Promise<{ workflows: { nodes: { config: { url?: string } }[] }[] }> } } }).midniteStudio;
    await waitFor(async () => {
      const { workflows } = await bridge.workflow.list();
      expect(workflows[0]?.nodes[0]?.config.url).toBe('https://example.com');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Run', exact: true }));

    fireEvent.click(await screen.findByRole('button', { name: 'Run history' }));
    fireEvent.click(await screen.findByText('Completed'));

    await screen.findByText('Viewing run');
    expect(screen.queryAllByLabelText('URL')).toHaveLength(0);

    fireEvent.click(container.querySelector('.react-flow__node')!);
    await screen.findByText('Succeeded');

    fireEvent.click(screen.getByRole('button', { name: 'Back to editing' }));
    await waitFor(() => expect(screen.queryAllByText('Viewing run')).toHaveLength(0));
  });

  it('the demo API pill starts the server and inserts its URL into the selected http node', async () => {
    const container = await open();

    expect(screen.getByText('Demo API · stopped')).toBeTruthy();
    expect(screen.queryAllByTitle('Insert base URL into the selected node')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'start' }));
    await screen.findByText('Demo API · running on :54321');

    addNode('HTTP');
    await select(container);
    expect(((await screen.findByLabelText('URL')) as HTMLInputElement).value).toBe('');

    fireEvent.click(screen.getByTitle('Insert base URL into the selected node'));
    await waitFor(() =>
      expect((screen.getByLabelText('URL') as HTMLInputElement).value).toBe('http://127.0.0.1:54321'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'stop' }));
    await screen.findByText('Demo API · stopped');
    expect(screen.queryAllByTitle('Insert base URL into the selected node')).toHaveLength(0);
  });
});
