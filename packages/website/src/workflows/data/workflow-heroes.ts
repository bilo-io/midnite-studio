import { assetsUrl } from './assets';

/**
 * The hero of each agentic-workflow page: the episode's video and two short paragraphs beside it,
 * about as tall as the video and the two lines above and below it. Every sentence comes from the
 * workflow's own data in `agentic-workflows.ts`
 * (summary, captions, takeaways) or from the episode's narration. Nothing is added to it.
 *
 * Videos load from bilo-assets at the pinned `ASSETS_COMMIT`, as `videos/workflows/<slug>.mp4`
 * (540p, h264, no more than 15 MB each). The poster is the same path with `.jpg`.
 */
export interface WorkflowHero {
  /** Exactly two short paragraphs. */
  description: [string, string];
  /** The owner's two short lines, shown above and below the video. */
  taglines?: [string, string];
}

export const workflowVideoUrl = (slug: string) => assetsUrl(`videos/workflows/${slug}.mp4`);
export const workflowPosterUrl = (slug: string) => assetsUrl(`videos/workflows/${slug}.jpg`);

export const workflowHeroes: Record<string, WorkflowHero> = {
  'prompt-engineering': {
    taglines: ['Structure Prompts Correctly', 'Get Way Better Results'],
    description: [
      'Anthropic’s guide to prompting Claude starts before any technique: a clear definition of success, a way to test against it, and a first draft to improve. Whatever you change, you test again.',
      'Then the techniques, each closing a gap in what Claude knows: brief it like a brilliant new employee, explain why a rule matters, show a few examples, and keep instructions and data apart with XML tags.',
    ],
  },
  'context-engineering': {
    description: [
      'Prompt engineering writes the instructions. Context engineering curates everything that enters the model’s context window while an agent works. Context is a finite resource; as the window fills, recall falls.',
      'So find the smallest set of high-signal tokens: a prompt at the right altitude, data loaded just in time, and compaction, notes or sub-agents once a task outgrows one window.',
    ],
  },
  'skill-engineering': {
    taglines: ['Prompt Skills, Not Agents', 'Upgrade Skills Every Session'],
    description: [
      'Most work with a coding agent repeats, yet most people still write a fresh prompt every time. Skill engineering packages that work as skills: instructions, scripts and references Claude picks up when a request matches.',
      'A skill loads in layers, so only what the task needs reaches the context. Run it, check the result, and write every fix back in. Keep skills small, so fixes compound.',
    ],
  },
  'loop-engineering': {
    taglines: ['Why always prompt your agent', 'With a loop it prompts you'],
    description: [
      'Most people still drive agents by hand, and the person is the loop. Prompting gives an agent an instruction; a loop gives it a job, and iterates until the result passes.',
      'A maker agent does the work and a separate checker verifies it: a pass ships, a fail goes back as feedback. Start closed, with a clear goal, a stop condition and a hand-off to a person.',
    ],
  },
  'graph-engineering': {
    taglines: ['The Chain, The Diamond', 'Route The Controlled Cycle'],
    description: [
      'Most agent systems are a straight line, each step waiting on the last even when it never needed its output. Graph engineering makes the work an explicit map: sequence is not dependency.',
      'Most graphs combine four shapes: the chain, the diamond, the router and the controlled cycle. Failure stays local. Start with one loop, and draw a graph only when the dependencies force you to.',
    ],
  },
  'harness-engineering': {
    taglines: ['Don’t Swap The Model', 'Engineer The Harness'],
    description: [
      'When an agent fails, the reflex is to rewrite the prompt, swap the model or paste in more context. None of that changes what it can do, see or prove. The harness does: everything that stays when you switch models.',
      'Each failure blamed on the model is a missing part: a contract, a map, narrow tools, state in files, sensors, exits and walls. Turn instructions into checks, and add a part only when a failure pays for it.',
    ],
  },
  'ai-native-sdlc': {
    taglines: ['Software Dev Lifecycle', 'Supercharged with Agents'],
    description: [
      'Code generation got fast, but the process around it still moves at human speed. Anthropic’s playbook rebuilds the lifecycle as a loop, with Claude in all six stages and people owning the judgment calls.',
      'Every stage commits an artifact the next one reads, from intent.md to the incident record that feeds back in. Adopt it play by play; a good first one is CLAUDE.md.',
    ],
  },
  'agent-orchestration': {
    taglines: ['Why only delegate', 'Just Orchestrate'],
    description: [
      'These are my own skills for running several Claude Code agents at once. /midnite-agents asks whether the work is a fleet, many agents on separate tasks, or a swarm, one agent per stage of one problem.',
      'Both run on /midnite-orchestrate: a shared board, a subagent cap that follows the machine’s load, and a sitrep every interval until every unit is done.',
    ],
  },
  'workflow-automation': {
    description: [
      'This one is my own offering. Not every part of a process is worth automating, so I analyse your workflow as it runs today and weigh each part on its own.',
      'Each part worth streamlining gets a custom solution, and I combine them into one automation workflow. If you have a process to streamline, get in touch and tell me about it.',
    ],
  },
};
