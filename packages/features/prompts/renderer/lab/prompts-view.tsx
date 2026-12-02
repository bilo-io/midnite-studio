import { useCallback, useEffect, useMemo, useState } from 'react';
import { LuBraces, LuCopy, LuFileDown, LuGitCompareArrows, LuMessageSquarePlus, LuPanelRight, LuPlus, LuSquareTerminal } from 'react-icons/lu';

import { EmptyState, EmptyStateButton, useFrameChrome, useToastStore } from '@midnite/studio-frame';
import { checkPromptTemplateVariables, PROMPT_LIMITS, type PageWindowRole, type PromptRunBookmark, type PromptTemplateEntry, type PromptTemplateScope } from '@midnite/studio-shared';

import { DEFAULT_CONTEXT_BUDGET } from '../context-collector';
import { ComparePanel } from './compare/compare-panel';
import type { ComparisonTarget } from './compare/run';
import { ContextDrawer } from './context-drawer';
import {
  blankTemplate,
  combinedPrompt,
  declareMissing,
  draftFromEntry,
  draftKey,
  duplicateTemplate,
  markdownFileName,
  slugify,
  toMarkdown,
  uniqueId,
  validateDraft,
  type PromptDraft,
} from './draft';
import { usePromptsHost } from './host';
import { useLabStore, type VariableSet } from './lab-store';
import { useDeletePrompt, usePromptLibrary, useSavePrompt } from './library';
import { PreviewPane } from './preview-pane';
import { TemplateEditor } from './template-editor';
import { TemplateExplorer } from './template-explorer';
import { TemplateHeader } from './template-header';
import { useAssembledPrompt } from './use-assembled';
import { VariablesPanel } from './variables-panel';

/**
 * The Prompt Lab (Phase 110 Theme D): the `prompts` rail view.
 *
 * Three columns — the template explorer, the split editor (metadata header over the system prompt and user
 * template), and the variables panel over the live preview — plus a context drawer that slides over the
 * preview with what every dynamic token resolved to and the prompt against each model's window.
 *
 * Templates are Theme A's (`prompts.*` channels); the preview is Theme B's assembly pipeline and Theme C's
 * tokenizer. The Lab only reads the repository (through the bridge's context ports) and writes templates;
 * sending a prompt anywhere is a host hand-off that types it and waits for the person.
 */

const EMPTY_VALUES: Record<string, string> = {};
const EMPTY_SETS: VariableSet[] = [];
/** What the preview assembles while nothing is open: one stable object, so its effect does not re-run each render. */
const NO_TEMPLATE = blankTemplate('none');
const NO_TARGETS: ComparisonTarget[] = [];
const noTargets = (): ComparisonTarget[] => NO_TARGETS;

/** The chrome's detach mark, like every Agents rail page: the Lab can open in a window of its own. */
function PageDetachMark({ role }: { role: PageWindowRole }) {
  const { PageDetachMark: Impl } = useFrameChrome();
  return <Impl role={role} />;
}

/** The column heading over the explorer, carrying the detach mark. */
function LabTitle() {
  return (
    <div className="flex items-center gap-2 px-3 pt-2 text-sm font-medium">
      <PageDetachMark role="prompts" />
      <span>Prompt Lab</span>
    </div>
  );
}

let localIds = 0;
/** A key for a draft never saved, so its test values survive edits to its id. */
const newLocalId = (): string => `draft-${(localIds += 1)}`;

export function PromptsView() {
  const host = usePromptsHost();
  const { repoId, worktreePath, name: repoName } = host.useActiveRepo();
  const library = usePromptLibrary(repoId);
  const save = useSavePrompt(repoId);
  const remove = useDeletePrompt(repoId);
  const chrome = useFrameChrome();
  const dialogs = chrome.useDialogs();
  const toast = useToastStore((s) => s.addToast);

  const entries = useMemo(() => library.data?.templates ?? [], [library.data]);
  const [draft, setDraft] = useState<PromptDraft | null>(null);
  const [savedJson, setSavedJson] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [budget, setBudget] = useState(DEFAULT_CONTEXT_BUDGET);
  const [compareOpen, setCompareOpen] = useState(false);
  // A hook either way, so the call order never changes with the host.
  const compareTargets = (host.comparison?.useTargets ?? noTargets)();

  // A draft from another repository's `.midnite/prompts/` does not follow the selection: it is dropped.
  const [draftRepo, setDraftRepo] = useState(repoId);
  if (draftRepo !== repoId) {
    setDraftRepo(repoId);
    if (draft?.scope === 'repo') {
      setDraft(null);
      setSavedJson(null);
    }
  }

  const key = draft ? draftKey(draft.scope, repoId, draft.savedId ?? `new:${draft.localId}`) : null;
  const values = useLabStore((s) => (key ? s.values[key] : undefined)) ?? EMPTY_VALUES;
  const sets = useLabStore((s) => (key ? s.sets[key] : undefined)) ?? EMPTY_SETS;
  const lab = useLabStore.getState;

  const open = useCallback((entry: PromptTemplateEntry) => {
    setDraft(draftFromEntry(entry));
    setSavedJson(JSON.stringify(entry.template));
    setError(null);
  }, []);

  // Open the first template once the library arrives and nothing is open.
  useEffect(() => {
    if (draft === null && entries[0]) open(entries[0]);
  }, [draft, entries, open]);

  const takenIds = useCallback(
    (scope: PromptTemplateScope) => new Set(entries.filter((e) => e.scope === scope).map((e) => e.template.id)),
    [entries],
  );

  const newTemplate = (scope: PromptTemplateScope): void => {
    if (draft && (savedJson === null || JSON.stringify(draft.template) !== savedJson)) {
      dialogs.confirm({
        title: 'Discard unsaved changes?',
        body: `"${draft.template.title}" has changes that are not saved.`,
        confirmLabel: 'Discard',
        danger: true,
        blastRadius: null,
        onConfirm: () => startNew(scope),
      });
      return;
    }
    startNew(scope);
  };

  const startNew = (scope: PromptTemplateScope): void => {
    const id = uniqueId('untitled-prompt', takenIds(scope));
    setDraft({ scope, savedId: null, localId: newLocalId(), template: blankTemplate(id) });
    setSavedJson(null);
    setError(null);
  };

  const template = draft?.template ?? null;
  const dirty = draft !== null && (savedJson === null || JSON.stringify(draft.template) !== savedJson);
  const check = useMemo(() => (template ? checkPromptTemplateVariables(template) : { undeclared: [], unused: [] }), [template]);

  const preview = useAssembledPrompt(
    template ?? NO_TEMPLATE,
    values,
    { repoId, ...(worktreePath ? { worktreePath } : {}) },
    host.createTokenizer,
    budget,
  );

  if (!draft || !template) {
    return (
      <div className="flex h-full min-h-0" data-testid="prompts-view">
        <div className="flex w-60 shrink-0 flex-col border-r border-border">
          <LabTitle />
          <TemplateExplorer
            entries={entries}
            problems={library.data?.problems ?? []}
            repoId={repoId}
            repoName={repoName ?? null}
            selectedKey={null}
            onSelect={open}
            onNew={newTemplate}
            loading={library.isPending}
          />
        </div>
        <div className="grid flex-1 place-items-center">
          <EmptyState
            icon={LuBraces}
            title={library.isPending ? 'Loading templates…' : 'No prompt template open'}
            body="Write a system prompt and a user template with {{variables}}, fill them in, and preview exactly what a model will read — repository context included."
            action={library.isPending ? undefined : <EmptyStateButton icon={LuPlus} label="New template" onClick={() => newTemplate('user')} />}
          />
        </div>
      </div>
    );
  }

  const update = (next: typeof template): void => setDraft({ ...draft, template: next });

  const onSave = async (): Promise<void> => {
    const fixed = { ...template, id: template.id || slugify(template.title) };
    const valid = validateDraft(fixed);
    if (!valid.ok) {
      setError(valid.message);
      return;
    }
    const renamedFrom = draft.savedId !== null && draft.savedId !== valid.template.id ? draft.savedId : null;
    if ((draft.savedId === null || renamedFrom) && takenIds(draft.scope).has(valid.template.id)) {
      setError(`A template "${valid.template.id}" already exists there. Choose another id.`);
      return;
    }
    setError(null);
    const res = await save.mutateAsync({ scope: draft.scope, template: valid.template });
    if (!res.ok) {
      setError(res.message);
      return;
    }
    // A rename writes the new file first, then removes the old one: a failure leaves two copies, never none.
    if (renamedFrom) {
      const gone = await remove.mutateAsync({ scope: draft.scope, id: renamedFrom });
      if (!gone.ok) setError(`Saved as "${valid.template.id}", but the old "${renamedFrom}" could not be removed: ${gone.message}`);
    }
    if (key) lab().rekey(key, draftKey(draft.scope, repoId, res.value.template.id));
    setDraft({ scope: draft.scope, savedId: res.value.template.id, localId: draft.localId, template: res.value.template });
    setSavedJson(JSON.stringify(res.value.template));
    toast({ message: `Saved "${res.value.template.title}"`, status: 'success' });
  };

  const onDuplicate = (): void => {
    const id = uniqueId(`${template.id}-copy`, takenIds(draft.scope));
    setDraft({ scope: draft.scope, savedId: null, localId: newLocalId(), template: duplicateTemplate(template, id) });
    setSavedJson(null);
    setError(null);
  };

  const onDelete = (): void => {
    const savedId = draft.savedId;
    if (!savedId) return;
    dialogs.confirm({
      title: `Delete "${template.title}"?`,
      body:
        draft.scope === 'repo'
          ? `Removes .midnite/prompts/${savedId}.json from this repository's working tree. Git still has any committed copy.`
          : `Removes ${savedId}.json from your library. This cannot be undone here.`,
      confirmLabel: 'Delete template',
      danger: true,
      blastRadius: null,
      onConfirm: () => {
        void remove.mutateAsync({ scope: draft.scope, id: savedId }).then((res) => {
          if (!res.ok) {
            setError(res.message);
            return;
          }
          setDraft(null);
          setSavedJson(null);
        });
      },
    });
  };

  const assembledText = preview.assembled ? combinedPrompt(preview.assembled) : '';
  const ready = preview.assembled !== null && !preview.pending;

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(assembledText);
      toast({ message: 'Assembled prompt copied', status: 'success' });
    } catch (e) {
      toast({ message: `Could not copy: ${e instanceof Error ? e.message : String(e)}`, status: 'error' });
    }
  };

  const exportMarkdown = (): void => {
    const md = toMarkdown(template, preview.assembled ?? undefined);
    const url = URL.createObjectURL(new Blob([md], { type: 'text/markdown' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = markdownFileName(template);
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const addBookmark = (bookmark: PromptRunBookmark): void => {
    // Newest last; the oldest drop off past the cap. Saved with the template, like every other edit.
    update({ ...template, history: [...(template.history ?? []), bookmark].slice(-PROMPT_LIMITS.history) });
    toast({ message: `Bookmarked ${bookmark.label}'s output — save the template to keep it`, status: 'success' });
  };
  const removeBookmark = (id: string): void => {
    const next = (template.history ?? []).filter((h) => h.id !== id);
    const { history: _h, ...rest } = template;
    update(next.length > 0 ? { ...rest, history: next } : rest);
  };

  const ACTION = 'inline-flex items-center gap-1.5 rounded-md border border-border px-2 py-1 text-xs hover:bg-accent disabled:opacity-50';

  return (
    <div className="flex h-full min-h-0" data-testid="prompts-view">
      <div className="flex w-60 shrink-0 flex-col border-r border-border">
          <LabTitle />
        <TemplateExplorer
          entries={entries}
          problems={library.data?.problems ?? []}
          repoId={repoId}
          repoName={repoName ?? null}
          selectedKey={draft.savedId ? draftKey(draft.scope, repoId, draft.savedId) : null}
          onSelect={(entry) => {
            if (dirty) {
              dialogs.confirm({
                title: 'Discard unsaved changes?',
                body: `"${template.title}" has changes that are not saved.`,
                confirmLabel: 'Discard',
                danger: true,
                blastRadius: null,
                onConfirm: () => open(entry),
              });
              return;
            }
            open(entry);
          }}
          onNew={newTemplate}
          loading={library.isPending}
        />
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <TemplateHeader
          resetKey={`${draft.scope}:${draft.localId}`}
          template={template}
          scope={draft.scope}
          saved={draft.savedId !== null}
          dirty={dirty}
          saving={save.isPending}
          canSaveToRepo={repoId !== null}
          onChange={update}
          onScopeChange={(scope) => {
            // Test values follow an unsaved draft to its new scope.
            if (key) lab().rekey(key, draftKey(scope, repoId, `new:${draft.localId}`));
            setDraft({ ...draft, scope });
          }}
          onSave={() => void onSave()}
          onDuplicate={onDuplicate}
          onDelete={onDelete}
          error={error}
        />
        <div className="relative grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-2">
          <div className="flex min-h-0 flex-col gap-3 overflow-auto border-border p-3 lg:border-r" aria-label="Template editor" role="group">
            <TemplateEditor
              label="System prompt"
              value={template.systemPrompt}
              onChange={(systemPrompt) => update({ ...template, systemPrompt })}
              variables={template.variables}
              placeholder="You are a careful reviewer…"
              minRows={5}
              testId="prompt-lab-system"
            />
            <TemplateEditor
              label="User template"
              value={template.userTemplate}
              onChange={(userTemplate) => update({ ...template, userTemplate })}
              variables={template.variables}
              placeholder={'Review this change:\n\n{{repo.diff:staged}}\n\nFocus on {{focus}}.'}
              minRows={10}
              testId="prompt-lab-user"
            />
            {check.unused.length > 0 ? (
              <p className="text-[11px] text-muted-foreground">
                Declared but unused: {check.unused.map((n) => <code key={n} className="mx-0.5 font-mono">{n}</code>)}
              </p>
            ) : null}
          </div>

          <div className="relative flex min-h-0 flex-col gap-3 overflow-hidden p-3">
            <div className="flex flex-wrap items-center gap-1.5" role="toolbar" aria-label="Prompt actions">
              <button type="button" className={ACTION} disabled={!ready} onClick={() => void copy()}>
                <LuCopy aria-hidden /> Copy assembled prompt
              </button>
              {host.openInChat ? (
                <button type="button" className={ACTION} disabled={!ready} onClick={() => host.openInChat?.({ title: template.title, text: assembledText })}>
                  <LuMessageSquarePlus aria-hidden /> Open in Chat
                </button>
              ) : null}
              {host.sendToAgent ? (
                <button
                  type="button"
                  className={ACTION}
                  disabled={!ready || repoId === null}
                  title={repoId === null ? 'Select a repository: the agent opens in its checkout' : 'Typed at the prompt, not sent — your Return sends it'}
                  onClick={() => {
                    if (repoId) host.sendToAgent?.({ title: template.title, text: assembledText, repoId, ...(worktreePath ? { worktreePath } : {}) });
                  }}
                >
                  <LuSquareTerminal aria-hidden /> Send to terminal agent
                </button>
              ) : null}
              <button type="button" className={ACTION} onClick={exportMarkdown}>
                <LuFileDown aria-hidden /> Export as Markdown
              </button>
              {host.comparison ? (
                <button type="button" className={ACTION} aria-pressed={compareOpen} onClick={() => setCompareOpen((o) => !o)}>
                  <LuGitCompareArrows aria-hidden /> Compare models
                </button>
              ) : null}
              <button
                type="button"
                className={`${ACTION} ml-auto`}
                aria-pressed={drawerOpen}
                onClick={() => setDrawerOpen((o) => !o)}
              >
                <LuPanelRight aria-hidden /> Context
              </button>
            </div>
            <div className="max-h-[50%] shrink-0 overflow-auto">
              <VariablesPanel
                key={key ?? 'none'}
                variables={template.variables}
                undeclared={check.undeclared}
                values={values}
                onVariablesChange={(variables) => update({ ...template, variables })}
                onValueChange={(name, value) => key && lab().setValue(key, name, value)}
                onValueClear={(name) => key && lab().clearValue(key, name)}
                onDeclareMissing={() => update(declareMissing(template))}
                sets={sets}
                onApplySet={(set) => key && lab().replaceValues(key, set.values)}
                onSaveSet={(name) => key && lab().saveSet(key, name)}
                onDeleteSet={(name) => key && lab().deleteSet(key, name)}
              />
            </div>
            <PreviewPane preview={preview} />
            {drawerOpen ? (
              <ContextDrawer
                assembled={preview.assembled}
                counts={preview.counts}
                budget={budget}
                onBudgetChange={setBudget}
                repoName={repoId ? (repoName ?? repoId) : null}
                targetModels={template.targetModels}
                onClose={() => setDrawerOpen(false)}
              />
            ) : null}
          </div>
          {compareOpen && host.comparison ? (
            <ComparePanel
              // Another template is another run: switching unmounts the panel, which cancels what is running.
              key={`${draft.scope}:${draft.localId}`}
              prompt={assembledText}
              promptReady={ready && assembledText.trim() !== ''}
              targets={compareTargets}
              runner={host.comparison.runner}
              DiffView={host.DiffView}
              history={template.history ?? []}
              onBookmark={addBookmark}
              onRemoveBookmark={removeBookmark}
              confirm={(body, onConfirm) =>
                dialogs.confirm({ title: 'Send to hosted models?', body, confirmLabel: 'Send', danger: false, blastRadius: null, onConfirm })
              }
              onClose={() => setCompareOpen(false)}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
