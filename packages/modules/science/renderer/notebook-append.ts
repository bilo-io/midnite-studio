import { bridge, noBridge } from '@midnite/studio-frame';
import {
  failure,
  SCIENCE_MAX_CELLS,
  ScienceCellSchema,
  type GitOpResult,
  type ScienceCell,
  type ScienceNotebook,
  type ScienceSimulationCell,
  type ScienceTableCell,
} from '@midnite/studio-shared';

import { newCellId, type NotebookDraft } from './notebook-draft';
import { scienceUiStore } from './science-ui-store';

/**
 * Adding a cell to a notebook from outside its editor (Phase 158 Theme F): Simulator's "Embed in notebook" and
 * "Export run to table", from either host.
 *
 * An open notebook has a live, autosaving draft that never re-reads the file, so a cell written straight to disk
 * would not show and the draft's next save would erase it. The editor therefore registers its draft here, and an
 * append to that notebook goes through the draft; only a notebook with no draft is read and written on disk.
 */

type OpenDraft = { draft: NotebookDraft; closing: Promise<void> | null };

const openDrafts = new Map<string, OpenDraft>();

/**
 * Registers the draft an editor holds; the returned function flushes it and lets go. The entry stays until that
 * last write settles, so an append made meanwhile waits for it instead of racing it.
 */
export function trackOpenDraft(id: string, draft: NotebookDraft): () => void {
  const entry: OpenDraft = { draft, closing: null };
  openDrafts.set(id, entry);
  return () => {
    entry.closing = draft.flush().finally(() => {
      if (openDrafts.get(id) !== entry) return;
      openDrafts.delete(id);
      draft.dispose();
    });
  };
}

type ChangeListener = () => void | Promise<void>;
const listeners = new Set<ChangeListener>();

/** Told when a notebook was created or written from outside the notebooks view, which then refreshes its list. */
export function onNotebooksChanged(listener: ChangeListener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

const notebooksChanged = async (): Promise<void> => {
  await Promise.all([...listeners].map(async (l) => l()));
};

/** A cell as another module describes it; the id is minted here. */
export type NewNotebookCell = Omit<ScienceSimulationCell, 'id'> | Omit<ScienceTableCell, 'id'>;

/** The notebook the cell went to. */
export type NotebookAppendResult = GitOpResult<{ id: string; title: string }>;

const FULL = `That notebook already has ${SCIENCE_MAX_CELLS} cells, the most one can hold.`;
const messageOf = (res: { kind: string; message?: string }): string => res.message ?? 'Could not save the notebook.';

async function appendToId(id: string, cell: ScienceCell): Promise<NotebookAppendResult> {
  const live = openDrafts.get(id);
  if (live !== undefined && live.closing === null) {
    const { notebook } = live.draft.getState();
    if (notebook.cells.length >= SCIENCE_MAX_CELLS) return failure(FULL);
    live.draft.setCells((cells) => [...cells, cell]);
    await live.draft.flush();
    const { error } = live.draft.getState();
    return error === null
      ? { ok: true, value: { id, title: notebook.title } }
      : failure(`Added to “${notebook.title}”, but it is not saved yet: ${error}`);
  }
  await live?.closing;

  const api = bridge()?.science;
  if (!api) return noBridge();
  const read = await api.read({ id });
  if (!read.ok) return failure(messageOf(read));
  const { notebook } = read.value;
  if (notebook.cells.length >= SCIENCE_MAX_CELLS) return failure(FULL);
  const written = await api.write({ notebook: { ...notebook, cells: [...notebook.cells, cell] } });
  if (!written.ok) return failure(messageOf(written));
  // An editor that opened between the read and the write holds the old cells: give it the new one too.
  const opened = openDrafts.get(id);
  if (opened !== undefined && !opened.draft.getState().notebook.cells.some((c) => c.id === cell.id)) {
    opened.draft.setCells((cells) => [...cells, cell]);
  }
  return { ok: true, value: { id, title: notebook.title } };
}

async function append(input: NewNotebookCell): Promise<NotebookAppendResult> {
  const api = bridge()?.science;
  if (!api) return noBridge();
  // Checked before it reaches a draft: one invalid cell would make every later autosave of that notebook fail.
  const parsed = ScienceCellSchema.safeParse({ ...input, id: newCellId() });
  if (!parsed.success) return failure('That cannot be stored as a notebook cell.');
  const cell = parsed.data;

  const ui = scienceUiStore().getState();
  const last = ui.lastNotebookId;
  let result: NotebookAppendResult;
  if (last !== null && openDrafts.get(last)?.closing === null) {
    result = await appendToId(last, cell);
  } else {
    const list = await api.list();
    if (!list.ok) return failure(messageOf(list));
    // Newest first: with no last-opened notebook the most recently edited one is the closest guess.
    const target = list.value.notebooks.find((n) => n.id === last) ?? list.value.notebooks[0];
    if (target !== undefined) {
      result = await appendToId(target.id, cell);
    } else {
      const made = await api.create({ title: 'Simulator notes', discipline: 'general', cells: [cell] });
      result = made.ok
        ? { ok: true, value: { id: made.value.notebook.id, title: made.value.notebook.title } }
        : failure(messageOf(made));
    }
  }
  if (result.ok) {
    await notebooksChanged();
    scienceUiStore().getState().openTab(result.value.id);
  }
  return result;
}

/** Opens a notebook by id, as a link does; an id that no longer reads answers why and changes nothing. */
export async function openNotebook(id: string): Promise<GitOpResult<{ title: string }>> {
  try {
    const read = (await bridge()?.science?.read({ id })) ?? noBridge<{ notebook: ScienceNotebook }>();
    if (!read.ok) return failure(messageOf(read));
    // Listed first: the notebooks view closes an id its list does not know.
    await notebooksChanged();
    scienceUiStore().getState().openTab(id);
    return { ok: true, value: { title: read.value.notebook.title } };
  } catch (e) {
    return failure(e instanceof Error ? e.message : String(e));
  }
}

let queue: Promise<unknown> = Promise.resolve();

/**
 * Appends a cell to the notebook the user last had open, else the most recently edited one, else a new
 * "Simulator notes". Answers with the notebook it went to, or why it did not; never throws. Calls run one at a
 * time, so two quick appends cannot overwrite each other.
 */
export function appendToNotebook(input: NewNotebookCell): Promise<NotebookAppendResult> {
  const run = queue.then(() => append(input)).catch((e: unknown): NotebookAppendResult => failure(e instanceof Error ? e.message : String(e)));
  queue = run;
  return run;
}
