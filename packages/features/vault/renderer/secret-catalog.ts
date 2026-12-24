import { BUILTIN_AGENTS, SECRET_KEYS, agentSecretKey, type SecretKey } from '@midnite/studio-shared';

/** What each stored secret is for: the label the list shows. */
export const SECRET_LABELS = {
  'finance.twelveData': 'Twelve Data API key',
  'ollama.apiKey': 'Ollama cloud API key',
  'media.geminiApiKey': 'Gemini API key',
  'media.openaiApiKey': 'OpenAI API key',
  'media.huggingFaceToken': 'Hugging Face token',
  'media.mapTilerApiKey': 'MapTiler API key',
  'media.tmdbApiKey': 'TMDB API key',
  'media.sketchfabApiToken': 'Sketchfab API token',
} as const satisfies Partial<Record<SecretKey, string>>;

/** The LLM agent keys (`agent.<id>.apiKey`), labelled by the agent they belong to. */
const AGENT_KEYS: { key: SecretKey; label: string }[] = BUILTIN_AGENTS.flatMap((a) => {
  const key = agentSecretKey(a.id);
  return key ? [{ key, label: `${a.label} API key` }] : [];
});
const LLM_KEYS = new Set<SecretKey>(AGENT_KEYS.map((a) => a.key));

export type SecretGroup = { id: 'services' | 'llm'; title: string; keys: readonly SecretKey[] };

/** Every key the vault can hold. The set is fixed (`SECRET_KEYS`): a key exists because a feature reads it. */
export const SECRET_GROUPS: readonly SecretGroup[] = [
  { id: 'services', title: 'Service keys', keys: SECRET_KEYS.filter((k) => !LLM_KEYS.has(k)) },
  { id: 'llm', title: 'LLM keys', keys: AGENT_KEYS.map((a) => a.key) },
];

export function secretLabel(key: SecretKey): string {
  return (
    (SECRET_LABELS as Partial<Record<SecretKey, string>>)[key] ??
    AGENT_KEYS.find((a) => a.key === key)?.label ??
    key
  );
}

/** The groups with only the keys whose label or id contains `query`; empty groups are dropped. */
export function filterSecretGroups(query: string): SecretGroup[] {
  const q = query.trim().toLowerCase();
  return SECRET_GROUPS.map((group) => ({
    ...group,
    keys: q ? group.keys.filter((k) => k.toLowerCase().includes(q) || secretLabel(k).toLowerCase().includes(q)) : group.keys,
  })).filter((group) => group.keys.length > 0);
}
