/**
 * Strict untrusted-input sanitization for external threat-intel feeds.
 *
 * Strips HTML/XML tags & control characters, decodes entities in a single pass
 * (preventing double-decoding XSS smuggling), enforces `https://`-only URLs,
 * and normalizes dates to UTC `YYYY-MM-DD`.
 */

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/** Single-pass HTML/XML entity decoder (never runs recursively). */
export function decodeHtmlEntitiesOnce(input: string): string {
  return input.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (full, body: string) => {
    if (body.startsWith('#x') || body.startsWith('#X')) {
      const code = Number.parseInt(body.slice(2), 16);
      if (Number.isFinite(code) && code >= 0x20 && code <= 0x10ffff) {
        return String.fromCodePoint(code);
      }
      return '';
    }
    if (body.startsWith('#')) {
      const code = Number.parseInt(body.slice(1), 10);
      if (Number.isFinite(code) && code >= 0x20 && code <= 0x10ffff) {
        return String.fromCodePoint(code);
      }
      return '';
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? full;
  });
}

/** Strips script/style blocks, HTML/XML tags, and control characters, then caps length. */
export function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  const withoutBlocks = raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, '$1')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]*>/g, ' ');
  const decoded = decodeHtmlEntitiesOnce(withoutBlocks);
  const strippedAgain = decoded
    .replace(/<[^>]*>/g, ' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (strippedAgain.length <= maxLen) return strippedAgain;
  return `${strippedAgain.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}

/** Accepts strictly well-formed `https://` URLs with no control characters or whitespace. */
export function sanitizeHttpsUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return undefined;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0020\u007f]/.test(trimmed)) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return undefined;
    return parsed.href;
  } catch {
    return undefined;
  }
}

export type NormalizedUtcDate = {
  date: string;
  publishedAt: number;
};

/** Parses ISO-8601, RSS RFC-2822, GDELT `YYYYMMDDTHHMMSSZ`, or SQL timestamps into UTC `YYYY-MM-DD`. */
export function normalizeUtcDate(raw: unknown): NormalizedUtcDate | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    const ms = raw < 1e12 ? raw * 1000 : raw;
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return null;
    return { date: d.toISOString().slice(0, 10), publishedAt: Math.floor(d.getTime()) };
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // GDELT compact timestamp: 20261220T143000Z
  const gdeltMatch = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/i.exec(trimmed);
  if (gdeltMatch) {
    const iso = `${gdeltMatch[1]}-${gdeltMatch[2]}-${gdeltMatch[3]}T${gdeltMatch[4]}:${gdeltMatch[5]}:${gdeltMatch[6]}Z`;
    const ms = Date.parse(iso);
    if (!Number.isNaN(ms)) return { date: iso.slice(0, 10), publishedAt: ms };
  }

  // SQL-style timestamp without timezone: 2026-12-20 14:30:00(.123456) -> treat as UTC
  const sqlMatch = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.\d+)?$/.exec(trimmed);
  if (sqlMatch) {
    const iso = `${sqlMatch[1]}T${sqlMatch[2]}Z`;
    const ms = Date.parse(iso);
    if (!Number.isNaN(ms)) return { date: sqlMatch[1]!, publishedAt: ms };
  }

  // Date-only YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const ms = Date.parse(`${trimmed}T00:00:00Z`);
    if (!Number.isNaN(ms)) return { date: trimmed, publishedAt: ms };
  }

  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed) || parsed < 0) return null;
  return {
    date: new Date(parsed).toISOString().slice(0, 10),
    publishedAt: parsed,
  };
}
