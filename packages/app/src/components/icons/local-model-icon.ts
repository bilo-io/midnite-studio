export type LocalModelVisual = {
  /** Key in `AGENT_ICONS` (`packages/app/src/components/icons/index.ts`). */
  icon: string;
  /** Brand accent colour for the icon while the row is live. */
  accent: string;
};

const OLLAMA_FALLBACK: LocalModelVisual = { icon: 'SiOllama', accent: 'hsl(var(--foreground))' };

const LOCAL_MODEL_ICON_RULES: readonly { pattern: RegExp; visual: LocalModelVisual }[] = [
  { pattern: /(?:^|\/)(?:qwen|qwq)/i, visual: { icon: 'SiQwen', accent: '#615CED' } },
  { pattern: /(?:^|\/)(?:llama|code-?llama)/i, visual: { icon: 'SiMeta', accent: '#0467DF' } },
  { pattern: /(?:^|\/)deepseek/i, visual: { icon: 'SiDeepseek', accent: '#4D6BFE' } },
  { pattern: /(?:^|\/)gemma/i, visual: { icon: 'SiGooglegemini', accent: '#4285F4' } },
  {
    pattern: /(?:^|\/)(?:mistral|mixtral|codestral|devstral|pixtral|ministral|magistral)/i,
    visual: { icon: 'SiMistralai', accent: '#FA520F' },
  },
  { pattern: /(?:^|\/)(?:gpt-oss|openai)/i, visual: { icon: 'codex', accent: 'hsl(var(--foreground))' } },
  { pattern: /(?:^|\/)(?:nemotron|nvidia)/i, visual: { icon: 'SiNvidia', accent: '#76B900' } },
  { pattern: /(?:^|\/)claude/i, visual: { icon: 'SiAnthropic', accent: '#D97757' } },
];

/**
 * Resolves the SVG icon key and brand colour for a local Ollama model name
 * (e.g. `qwen3:14b` -> `SiQwen`, `llama3.2:latest` -> `SiMeta`).
 * Falls back to `SiOllama` when the model family has no registered brand icon.
 */
export function resolveLocalModelIcon(modelName: string): LocalModelVisual {
  const trimmed = modelName.trim();
  for (const rule of LOCAL_MODEL_ICON_RULES) {
    if (rule.pattern.test(trimmed)) return rule.visual;
  }
  return OLLAMA_FALLBACK;
}
