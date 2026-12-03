import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useRef } from 'react';
import { useStore } from 'zustand';

import {
  issueStatus,
  StatusPill,
  useAddProjectItem,
  useClearProjectItemField,
  useCommentIssue,
  useCreateIssue,
  useCreateProject,
  useDeleteIssue,
  useDeleteProject,
  useEditIssue,
  useEditProject,
  useForgeCapabilities,
  useForgeIssueComments,
  useForgeIssueDetail,
  useForgeIssues,
  useForgeProjectFields,
  useForgeProjectItems,
  useForgeProjects,
  useForgeSubscription,
  useLinkIssues,
  useSetIssueState,
  useSetProjectItemField,
} from '@midnite/studio-feature-forge/renderer';
import {
  tasksViews,
  TasksHostProvider,
  type TasksDismissableOptions,
  type TasksHost,
  type TasksIssueStatusPillProps,
  type TasksModalProps,
  type TasksToastApi,
  type TasksUiState,
} from '@midnite/studio-feature-tasks/renderer';
import { DEFAULT_PROJECT_VIEW, touchCardSkill, touchProjectView } from '@midnite/studio-feature-tasks/renderer/state';
import { bridge, createPersistedStore, DEFAULT_AGENT_SKILLS, FrameModal, useToastStore } from '@midnite/studio-frame';
import { pickForgeRemote, type Remote } from '@midnite/studio-shared';

import { GIT_FORGE_HOST, useGitForgeStore } from './git-forge';

/**
 * Midnite Git's Issues view (Phase 119 Theme C): the tasks feature's view (the forge's issues and boards), over the
 * same mirror picker and forge channels as Pull requests and Checks. Coder's composition, trimmed to this app:
 *
 * - **Remotes** come from main's `remotes.list`, answered from `mirrors.json`: a mirror's origin, plus its copy on
 *   the local forge while that runs, so the issue list shows both forges.
 * - **Forge writes stay off** (`forgeWritesEnabled: false`), as Pull requests' review actions are here.
 * - **Left out**: terminals and the agent roster (no live session, Play, composer or Auto-mate), Plan with AI, the
 *   wand, the app-wide issue modal and Present. Each is a control this app has nothing behind.
 */

type Persisted = Pick<TasksUiState, 'projectsMode' | 'projectViewByProject' | 'blockedByFieldName' | 'cardSkillByTask' | 'columnSkillByProject' | 'projectBoardByRepo'>;

export const gitTasksStore = createPersistedStore<TasksUiState, Persisted>({
  key: 'midnite-git.tasks',
  defaults: { projectsMode: {}, projectViewByProject: {}, blockedByFieldName: 'Blocked by', cardSkillByTask: {}, columnSkillByProject: {}, projectBoardByRepo: {} },
  pick: ({ projectsMode, projectViewByProject, blockedByFieldName, cardSkillByTask, columnSkillByProject, projectBoardByRepo }) => ({
    projectsMode,
    projectViewByProject,
    blockedByFieldName,
    cardSkillByTask,
    columnSkillByProject,
    projectBoardByRepo,
  }),
  state: (set, initial) => ({
    ...initial,
    forgeWritesEnabled: false,
    setProjectBoard: (repoId, projectId) => set((s) => ({ projectBoardByRepo: { ...s.projectBoardByRepo, [repoId]: projectId } })),
    setProjectsMode: (repoId, mode) => set((s) => ({ projectsMode: { ...s.projectsMode, [repoId]: mode } })),
    setProjectView: (projectId, patch) =>
      set((s) => ({
        projectViewByProject: touchProjectView(s.projectViewByProject, projectId, { ...(s.projectViewByProject[projectId] ?? DEFAULT_PROJECT_VIEW), ...patch }),
      })),
    primaryAgent: 'claude',
    agentSkills: DEFAULT_AGENT_SKILLS,
    setCardSkill: (taskKey, skill) =>
      set((s) => {
        if (skill === undefined || skill.trim() === '') {
          const { [taskKey]: _dropped, ...rest } = s.cardSkillByTask;
          return { cardSkillByTask: rest };
        }
        return { cardSkillByTask: touchCardSkill(s.cardSkillByTask, taskKey, skill) };
      }),
  }),
});

const useGitTasksUi = <T,>(selector: (state: TasksUiState) => T): T => useStore(gitTasksStore, selector);

function useRemotes(repoId: string | null) {
  return useQuery<Remote[]>({
    queryKey: ['repos', repoId ?? '', 'remotes'],
    queryFn: async () => (repoId ? ((await bridge()?.remotes?.list({ repoId })) ?? []) : []),
    enabled: repoId !== null,
    staleTime: 60_000,
  });
}

function useForgeCapability(repoId: string | null) {
  const remotes = useRemotes(repoId);
  const kind = pickForgeRemote(remotes.data ?? [])?.forge?.kind ?? null;
  const capabilities = useForgeCapabilities(kind ?? 'unknown');
  return { kind, capability: capabilities.data };
}

function IssueStatusPill({ issue }: TasksIssueStatusPillProps) {
  return <StatusPill status={issueStatus(issue)} />;
}

/** The frame's modal; it has no full-size variant, so `full` is its largest. */
function GitModal({ size, ...props }: TasksModalProps) {
  return <FrameModal {...props} size={size === 'full' ? 'lg' : size} scope="window" />;
}

/** Escape, or a press outside the surface (and its trigger), dismisses it. */
function useDismissable({ open, onDismiss, surfaceRef, trigger }: TasksDismissableOptions): void {
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismiss.current();
    };
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target || surfaceRef.current?.contains(target) || trigger?.current?.contains(target)) return;
      dismiss.current();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open, surfaceRef, trigger]);
}

function useToasts(): TasksToastApi {
  const addToast = useToastStore((s) => s.addToast);
  const removeToast = useToastStore((s) => s.removeToast);
  return {
    show: ({ message, danger, action }) => {
      addToast({ message, status: danger ? 'error' : 'info', ...(action ? { action } : {}) });
      return useToastStore.getState().toasts.at(-1)?.id ?? '';
    },
    dismiss: removeToast,
  };
}

const NO_CASCADE = { active: false, styleFor: () => ({}) };

export const GIT_TASKS_HOST: TasksHost = {
  useUi: useGitTasksUi,
  getUi: () => gitTasksStore.getState(),
  data: {
    useRemotes,
    useForgeCapability,
    useForgeSubscription,
    useForgeIssues,
    useForgeIssueDetail,
    useForgeIssueComments,
    useForgeProjects,
    useForgeProjectFields,
    useForgeProjectItems,
    useSetProjectItemField,
    useClearProjectItemField,
    useAddProjectItem,
    useCommentIssue,
    useSetIssueState,
    useCreateIssue,
    useEditIssue,
    useDeleteIssue,
    useCreateProject,
    useEditProject,
    useDeleteProject,
    useLinkIssues,
  },
  useActiveRepo: () => ({ repoId: useGitForgeStore((s) => s.repoId) }),
  UserAvatar: GIT_FORGE_HOST.UserAvatar,
  ExternalLink: GIT_FORGE_HOST.ExternalLink,
  ForgeRefLink: GIT_FORGE_HOST.ForgeRefLink,
  MultiSelectMenu: GIT_FORGE_HOST.MultiSelectMenu,
  Modal: GitModal,
  IssueStatusPill,
  ActivityBadgeStack: () => null,
  useDismissable,
  useCascadeReveal: () => NO_CASCADE,
  useToasts,
  copyText: async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  },
};

const TasksView = lazy(() => tasksViews.tasks().then((Component) => ({ default: Component })));

/** The Issues view: the tasks feature's view under its host. Loaded lazily by the forge pane. */
export default function GitIssuesView() {
  return (
    <TasksHostProvider host={GIT_TASKS_HOST}>
      <Suspense fallback={null}>
        <TasksView />
      </Suspense>
    </TasksHostProvider>
  );
}
