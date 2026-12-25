import type { ReactNode } from 'react';

import { ApiClientHostProvider } from '@midnite/studio-feature-api-client/renderer';
import { BrowserHostProvider } from '@midnite/studio-feature-browser/renderer';
import { CompanionHostProvider } from '@midnite/studio-feature-companion/renderer';
import { CaptureHostProvider } from '@midnite/studio-feature-capture/renderer';
import { ChatsHostProvider } from '@midnite/studio-feature-chats/renderer';
import { DatabaseHostProvider } from '@midnite/studio-feature-database/renderer';
import { AgentProfilesHostProvider } from '@midnite/studio-feature-agent-profiles/renderer';
import { CouncilsHostProvider } from '@midnite/studio-feature-councils/renderer';
import { FinanceHostProvider } from '@midnite/studio-feature-finance/renderer';
import { ForgeHostProvider } from '@midnite/studio-feature-forge/renderer';
import { MediaHostProvider } from '@midnite/studio-feature-media-core/renderer';
import { ModelsHostProvider } from '@midnite/studio-feature-models/renderer';
import { NotesHostProvider } from '@midnite/studio-feature-notes/renderer';
import { OptimizerHostProvider } from '@midnite/studio-feature-optimizer/renderer';
import { PromptsHostProvider } from '@midnite/studio-feature-prompts/renderer';
import { SessionsHostProvider } from '@midnite/studio-feature-sessions/renderer';
import { SlidesHostProvider } from '@midnite/studio-feature-slides/renderer';
import { TasksHostProvider } from '@midnite/studio-feature-tasks/renderer';
import { TestsHostProvider } from '@midnite/studio-feature-tests/renderer';
import { VanguardHostProvider } from '@midnite/studio-feature-vanguard/renderer';
import { VaultHostProvider } from '@midnite/studio-feature-vault/renderer';
import { WorkflowsHostProvider } from '@midnite/studio-feature-workflows/renderer';
import { FrameChromeProvider, GitHostProvider, KnowledgeHostProvider } from '@midnite/studio-frame';

import { STUDIO_API_CLIENT_HOST } from './api-client-host';
import { STUDIO_BROWSER_HOST } from './browser-host';
import { STUDIO_CAPTURE_HOST } from './capture-host';
import { STUDIO_CHATS_HOST } from './chats-host';
import { STUDIO_COMPANION_HOST } from './companion-host';
import { STUDIO_AGENT_PROFILES_HOST } from './agent-profiles-host';
import { STUDIO_COUNCILS_HOST } from './councils-host';
import { STUDIO_DATABASE_HOST } from './database-host';
import { STUDIO_FINANCE_HOST } from './finance-host';
import { STUDIO_FORGE_HOST } from './forge-host';
import { STUDIO_GIT_HOST } from './git-host';
import { STUDIO_KNOWLEDGE_HOST } from './knowledge-host';
import { STUDIO_MEDIA_HOST } from './media-host';
import { STUDIO_MODELS_HOST } from './models-host';
import { STUDIO_NOTES_HOST } from './notes-host';
import { STUDIO_OPTIMIZER_HOST } from './optimizer-host';
import { STUDIO_PROMPTS_HOST } from './prompts-host';
import { STUDIO_SESSIONS_HOST } from './sessions-host';
import { STUDIO_SLIDES_HOST } from './slides-host';
import { STUDIO_TASKS_HOST } from './tasks-host';
import { STUDIO_TESTS_HOST } from './tests-host';
import { STUDIO_CHROME } from './studio-chrome';
import { STUDIO_VANGUARD_HOST } from './vanguard-host';
import { STUDIO_VAULT_HOST } from './vault-host';
import { STUDIO_WORKFLOWS_HOST } from './workflows-host';

/**
 * Everything Studio installs for the frame and the feature packages it
 * composes — Phase 113 Theme C's composition root.
 *
 * Rendered once per window (`App`, `DetachedRoot`) and by the unit-test
 * wrapper (`test-support/render.tsx`), so a feature renders the same way in
 * the main window, in a popout and under test. Each feature port a feature
 * package declares gets its Studio adapter installed here; a feature rendered
 * without its port throws rather than running unwired.
 *
 * Inside `DialogHost` on purpose: the chrome port's `useDialogs` is the
 * host's own hook.
 */
export function StudioProviders({ children }: { children: ReactNode }) {
  return (
    <FrameChromeProvider chrome={STUDIO_CHROME}>
      <OptimizerHostProvider host={STUDIO_OPTIMIZER_HOST}>
        <NotesHostProvider host={STUDIO_NOTES_HOST}>
          <FinanceHostProvider host={STUDIO_FINANCE_HOST}>
            <MediaHostProvider host={STUDIO_MEDIA_HOST}>
              <ModelsHostProvider host={STUDIO_MODELS_HOST}>
                <CouncilsHostProvider host={STUDIO_COUNCILS_HOST}>
                  <AgentProfilesHostProvider host={STUDIO_AGENT_PROFILES_HOST}>
                  <ChatsHostProvider host={STUDIO_CHATS_HOST}>
                    <SlidesHostProvider host={STUDIO_SLIDES_HOST}>
                      <WorkflowsHostProvider host={STUDIO_WORKFLOWS_HOST}>
                        <KnowledgeHostProvider host={STUDIO_KNOWLEDGE_HOST}>
                          <ForgeHostProvider host={STUDIO_FORGE_HOST}>
                            <TestsHostProvider host={STUDIO_TESTS_HOST}>
                              <ApiClientHostProvider host={STUDIO_API_CLIENT_HOST}>
                                <DatabaseHostProvider host={STUDIO_DATABASE_HOST}>
                                  <GitHostProvider host={STUDIO_GIT_HOST}>
                                    <SessionsHostProvider host={STUDIO_SESSIONS_HOST}>
                                      <TasksHostProvider host={STUDIO_TASKS_HOST}>
                                        <BrowserHostProvider host={STUDIO_BROWSER_HOST}>
                                          <VanguardHostProvider host={STUDIO_VANGUARD_HOST}>
                                            <VaultHostProvider host={STUDIO_VAULT_HOST}>
                                              <CaptureHostProvider host={STUDIO_CAPTURE_HOST}>
                                                <CompanionHostProvider host={STUDIO_COMPANION_HOST}>
                                                  <PromptsHostProvider host={STUDIO_PROMPTS_HOST}>{children}</PromptsHostProvider>
                                                </CompanionHostProvider>
                                              </CaptureHostProvider>
                                            </VaultHostProvider>
                                          </VanguardHostProvider>
                                        </BrowserHostProvider>
                                      </TasksHostProvider>
                                    </SessionsHostProvider>
                                  </GitHostProvider>
                                </DatabaseHostProvider>
                              </ApiClientHostProvider>
                            </TestsHostProvider>
                          </ForgeHostProvider>
                        </KnowledgeHostProvider>
                      </WorkflowsHostProvider>
                    </SlidesHostProvider>
                  </ChatsHostProvider>
                  </AgentProfilesHostProvider>
                </CouncilsHostProvider>
              </ModelsHostProvider>
            </MediaHostProvider>
          </FinanceHostProvider>
        </NotesHostProvider>
      </OptimizerHostProvider>
    </FrameChromeProvider>
  );
}
