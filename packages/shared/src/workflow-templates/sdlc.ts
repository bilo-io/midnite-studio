import type { WorkflowTemplate } from './types';

/** Where a run keeps the files its steps hand to each other, relative to the repository it runs in. */
const DIR = '.midnite/sdlc';

/** The hand-over files are working notes; a repository that wants them in its history already tracks them. */
const KEEP_OUT = `Leave ${DIR} out of your commits unless the repository already tracks it.`;

/**
 * A whole software lifecycle, after "The AI-native SDLC playbook": every stage is one agent that reads the
 * file the stage before it wrote and writes its own, with a person deciding at the three points the playbook
 * keeps for people (the intent, the spec, the release).
 *
 * - The hand-over is a file, not `{{…}}`: agent prompts are not interpolated, and a file survives the
 *   agent compacting its context.
 * - One loop only, over build/review/test. Nested loops would share iteration numbers, so Review records its
 *   findings and Test is the single verdict on both.
 * - A rejected gate loops back to the stage that wrote the file, which asks what to change.
 */
export const sdlcTemplate: WorkflowTemplate = {
  id: 'ai-native-sdlc',
  title: 'AI-native SDLC',
  blurb:
    'Plan, design, build, review, test, deploy and report. Each step is one agent leading its own subagents; you approve the intent, the spec and the release.',
  source: 'The AI-native SDLC playbook — claude.com/resources/articles/the-ai-native-sdlc-playbook',
  tags: ['sdlc', 'agents', 'gate', 'loop', 'verify'],
  setupChecklist: [
    'Select the repository to work in, then press Run. Plan asks what you want to build in its own terminal.',
    'Every step starts as Claude. Select a step to run it as one of your agents, another CLI or a local model; Review and Test catch more on a different agent from Build.',
    `The steps pass their work on as files in ${DIR}.`,
  ],
  workflow: {
    name: 'AI-native SDLC',
    description: 'Plan, design, build, review, test, deploy, report: one agent per stage, with human gates.',
    nodes: [
      {
        id: 'note-sdlc',
        label: 'Note',
        x: 0,
        y: -160,
        kind: 'note',
        config: {
          text: `The AI-native SDLC playbook: each stage ends in a file the next one reads (${DIR}). Report closes the loop: its follow-ups are the next run's Plan.`,
        },
      },
      { id: 'trigger', label: 'Start', x: 0, y: 0, kind: 'trigger', config: { on: 'manual' } },
      {
        id: 'plan',
        label: 'Plan',
        x: 240,
        y: 0,
        kind: 'agent',
        config: {
          agentId: 'claude',
          prompt: [
            `Turn an idea into an agreed intent. If ${DIR}/intent.md exists, summarise it and ask me whether to revise it or start something new; when starting something new, first move the files already in ${DIR} into a dated folder under ${DIR}/archive.`,
            'Otherwise ask me what I want to build. Then ask about anything still open: the problem, who it is for, what is in and out of scope, constraints, and how we will know it worked. Read the code before asking what it can answer.',
            `Write the result to ${DIR}/intent.md, in one page. Do not design or change any code.`,
          ].join('\n\n'),
        },
      },
      {
        id: 'approve-intent',
        label: 'Approve intent',
        x: 480,
        y: 0,
        kind: 'gate',
        config: {
          title: 'Approve the intent?',
          instructions: `Read ${DIR}/intent.md. Approve to start the design, or reject to go back to Plan.`,
          onTimeout: 'reject',
        },
      },
      {
        id: 'design',
        label: 'Design',
        x: 720,
        y: 0,
        kind: 'agent',
        config: {
          agentId: 'claude',
          prompt: [
            `Read ${DIR}/intent.md and the parts of the codebase it touches. If ${DIR}/spec.md already exists for this intent, it was sent back: ask me what to change, then revise it.`,
            `Write ${DIR}/spec.md: the requirements, the design (interfaces, data, UX), what could go wrong for security and existing users, and how each requirement will be tested. List open concerns first, so they are seen.`,
            `Then write ${DIR}/plan.md: the files to change, the order of work, which tasks can run in parallel, and the proof that each is done. Do not change any code.`,
          ].join('\n\n'),
        },
      },
      {
        id: 'approve-spec',
        label: 'Approve spec',
        x: 960,
        y: 0,
        kind: 'gate',
        config: {
          title: 'Approve the spec and plan?',
          instructions: `Read ${DIR}/spec.md and ${DIR}/plan.md. Approve to start building, or reject to go back to Design.`,
          onTimeout: 'reject',
        },
      },
      {
        id: 'build',
        label: 'Build',
        x: 240,
        y: 220,
        kind: 'agent',
        config: {
          agentId: 'claude',
          prompt: [
            `Carry out ${DIR}/plan.md against ${DIR}/spec.md, on a branch of its own. Follow the repository's own conventions, and write the tests the spec asks for.`,
            `If ${DIR}/review.md or ${DIR}/test.md exists, this is another pass: stay on the same branch, and fix every blocking finding and failure in them first.`,
            `When the work departs from the plan, update the plan to match. ${KEEP_OUT} Do not open a pull request.`,
          ].join('\n\n'),
        },
      },
      {
        id: 'review',
        label: 'Review',
        x: 480,
        y: 220,
        kind: 'agent',
        config: {
          agentId: 'claude',
          prompt: [
            `Review the changes on this branch. Make three separate passes: bugs, security, and whether they do what ${DIR}/spec.md says.`,
            `Check each finding against the code, then write ${DIR}/review.md from scratch, most serious first, marking each finding "blocking" or "minor". Say so when there are none. Do not fix anything.`,
            'You are done when the file is written, whatever it says.',
          ].join('\n\n'),
        },
      },
      {
        id: 'test',
        label: 'Test',
        x: 720,
        y: 220,
        kind: 'verify',
        config: {
          check: 'agent',
          agentId: 'claude',
          prompt: [
            `Prove the change works. Run the repository's own tests, type checks, linter and build, then check each requirement in ${DIR}/spec.md.`,
            `Write ${DIR}/test.md from scratch with the commands you ran and their real output. Do not fix anything or edit a test.`,
            `Report ok only if everything passes and ${DIR}/review.md has no blocking finding. Otherwise report fail.`,
          ].join('\n\n'),
        },
      },
      {
        id: 'approve-release',
        label: 'Approve release',
        x: 240,
        y: 440,
        kind: 'gate',
        config: {
          title: 'Open the pull request?',
          instructions: `The tests pass. Read ${DIR}/review.md and ${DIR}/test.md, then approve to open the pull request.`,
          onTimeout: 'reject',
        },
      },
      {
        id: 'still-failing',
        label: 'Still failing',
        x: 960,
        y: 220,
        kind: 'gate',
        config: {
          title: 'Build could not pass its tests',
          instructions: `Three passes were not enough. Read ${DIR}/review.md and ${DIR}/test.md, then take over by hand. Either answer ends the run.`,
          onTimeout: 'reject',
        },
      },
      {
        id: 'deploy',
        label: 'Deploy',
        x: 480,
        y: 440,
        kind: 'agent',
        config: {
          agentId: 'claude',
          prompt: [
            `Commit any work left on this branch, push it and open a pull request. Base the description on ${DIR}/intent.md, ${DIR}/spec.md and the evidence in ${DIR}/test.md. ${KEEP_OUT}`,
            'Then watch its checks and fix what fails. Stop there: do not merge it, and do not deploy to production.',
          ].join('\n\n'),
        },
      },
      {
        id: 'report',
        label: 'Report',
        x: 720,
        y: 440,
        kind: 'agent',
        config: {
          agentId: 'claude',
          prompt: [
            `Read the files in ${DIR} and the pull request. Write ${DIR}/report.md, in one page: what was built, how it was proven, what changed from the plan, and anything I must do before merging.`,
            'End with follow-ups worth planning next and what to watch once it is live. Show me the report.',
          ].join('\n\n'),
        },
      },
    ],
    edges: [
      { id: 'e-trigger-plan', from: 'trigger', to: 'plan' },
      { id: 'e-plan-intent', from: 'plan', to: 'approve-intent' },
      { id: 'e-intent-design', from: 'approve-intent', to: 'design', fromPort: 'approved', kind: 'conditional' },
      {
        id: 'e-intent-plan',
        from: 'approve-intent',
        to: 'plan',
        fromPort: 'rejected',
        kind: 'loop',
        loop: { maxIterations: 5, budgetMs: 21_600_000 },
      },
      { id: 'e-design-spec', from: 'design', to: 'approve-spec' },
      { id: 'e-spec-build', from: 'approve-spec', to: 'build', fromPort: 'approved', kind: 'conditional' },
      {
        id: 'e-spec-design',
        from: 'approve-spec',
        to: 'design',
        fromPort: 'rejected',
        kind: 'loop',
        loop: { maxIterations: 5, budgetMs: 21_600_000 },
      },
      { id: 'e-build-review', from: 'build', to: 'review' },
      { id: 'e-review-test', from: 'review', to: 'test' },
      {
        id: 'e-test-build',
        from: 'test',
        to: 'build',
        fromPort: 'fail',
        kind: 'loop',
        loop: { maxIterations: 3, budgetMs: 21_600_000 },
      },
      { id: 'e-test-release', from: 'test', to: 'approve-release', fromPort: 'pass', kind: 'conditional' },
      { id: 'e-test-failing', from: 'test', to: 'still-failing', fromPort: 'exhausted' },
      { id: 'e-release-deploy', from: 'approve-release', to: 'deploy', fromPort: 'approved', kind: 'conditional' },
      { id: 'e-deploy-report', from: 'deploy', to: 'report' },
    ],
  },
};
