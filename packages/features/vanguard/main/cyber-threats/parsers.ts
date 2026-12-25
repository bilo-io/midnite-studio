/**
 * Hardened entry-by-entry Zod parsers for the 6 unauthenticated cyber-threat
 * feeds (Ransomware.live v2, GDELT 2.0 DOC, and RSS 2.0 / Atom feeds).
 *
 * One malformed item never drops a feed; GDELT maps victim countries strictly
 * from headline/summary text (never `sourcecountry`).
 */

import {
  CyberIncidentSchema,
  type CyberIncident,
  type CyberIncidentCategory,
  type CyberSourceId,
} from '@midnite/studio-shared';

import { extractCountryFromText, normalizeIso2 } from './country-match';
import { normalizeUtcDate, sanitizeHttpsUrl, sanitizeText } from './sanitize';

export const MAX_FEED_BODY_CHARS = 4_000_000;

export function classifyCyberCategory(
  text: string,
  fallback: CyberIncidentCategory = 'other',
): CyberIncidentCategory {
  const lower = text.toLowerCase();
  if (/\b(ransomware|lockbit|blackcat|alphv|clop|akira|play\s+ransomware|ransomhub|qilin|extortion)\b/.test(lower)) {
    return 'ransomware';
  }
  if (/\b(ddos|denial[- ]of[- ]service|botnet\s+flood)\b/.test(lower)) {
    return 'ddos';
  }
  if (/\b(apt\d*|espionage|state-sponsored|nation-state|lazarus|sandworm|volt\s+typhoon|salt\s+typhoon|cozy\s+bear|fancy\s+bear|kimsuky)\b/.test(lower)) {
    return 'apt';
  }
  if (/\b(data\s+breach|breached|leaked\s+data|stolen\s+data|exposed\s+records|compromised\s+accounts|hacked)\b/.test(lower)) {
    return 'breach';
  }
  if (/\b(cve-\d{4}-\d+|zero-day|0-day|vulnerability|exploit|rce|advisory)\b/.test(lower)) {
    return 'vulnerability';
  }
  return fallback;
}

function stableId(prefix: string, parts: readonly string[]): string {
  // Lightweight FNV-1a 32-bit hash for deterministic compact IDs (non-cryptographic).
  let hash = 0x811c9dc5;
  const joined = parts.join('|');
  for (let i = 0; i < joined.length; i++) {
    hash ^= joined.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${prefix}:${(hash >>> 0).toString(36)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function asStringOrNumber(value: unknown): string | number | undefined {
  return typeof value === 'string' || typeof value === 'number' ? value : undefined;
}

// ── 1. Ransomware.live v2 (/v2/recentvictims) ────────────────────────────────

export function parseRansomwareLive(rawJson: string): CyberIncident[] {
  if (!rawJson || rawJson.length > MAX_FEED_BODY_CHARS) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const out: CyberIncident[] = [];
  for (const item of parsed) {
    if (!isRecord(item)) continue;
    const iso2 = normalizeIso2(asString(item['country']));
    if (!iso2) continue;

    const normDate =
      normalizeUtcDate(asStringOrNumber(item['discovered'])) ??
      normalizeUtcDate(asStringOrNumber(item['published'])) ??
      normalizeUtcDate(asStringOrNumber(item['attackdate']));
    if (!normDate) continue;

    const victimName = sanitizeText(asString(item['post_title']) ?? asString(item['victim']) ?? '', 180);
    const group = sanitizeText(asString(item['group_name']) ?? asString(item['group']) ?? '', 80);
    if (!victimName && !group) continue;

    const title = sanitizeText(
      group && victimName ? `${victimName} (${group})` : victimName || `Ransomware incident (${group})`,
      240,
    );
    const summary = sanitizeText(asString(item['description']) ?? '', 400) || undefined;
    const sector = sanitizeText(asString(item['activity']) ?? '', 80) || undefined;
    const url = sanitizeHttpsUrl(asString(item['permalink']) ?? asString(item['post_url']));

    const candidate = CyberIncidentSchema.safeParse({
      id: stableId('rw', [iso2, normDate.date, group, victimName]),
      title,
      ...(summary ? { summary } : {}),
      countryIso2: iso2,
      date: normDate.date,
      publishedAt: normDate.publishedAt,
      category: 'ransomware',
      ...(group ? { threatGroup: group } : {}),
      ...(sector ? { sector } : {}),
      sourceId: 'ransomware-live',
      sourceName: 'Ransomware.live',
      ...(url ? { url } : {}),
    });
    if (candidate.success) out.push(candidate.data);
  }
  return out;
}

// ── 2. GDELT 2.0 DOC API ─────────────────────────────────────────────────────

export function parseGdeltDoc(rawJson: string): CyberIncident[] {
  if (!rawJson || rawJson.length > MAX_FEED_BODY_CHARS) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return [];
  }
  if (!isRecord(parsed) || !Array.isArray(parsed['articles'])) return [];

  const out: CyberIncident[] = [];
  for (const rawItem of parsed['articles']) {
    if (!isRecord(rawItem)) continue;
    const title = sanitizeText(asString(rawItem['title']) ?? '', 240);
    if (!title) continue;
    const summary = sanitizeText(asString(rawItem['summary']) ?? '', 400) || undefined;

    // Strict target-country attribution: match ONLY headline/summary, NEVER `sourcecountry`.
    const iso2 = extractCountryFromText(summary ? `${title} ${summary}` : title);
    if (!iso2) continue;

    const normDate = normalizeUtcDate(asString(rawItem['seendate']));
    if (!normDate) continue;

    const url = sanitizeHttpsUrl(asString(rawItem['url']));
    const category = classifyCyberCategory(summary ? `${title} ${summary}` : title, 'other');

    const candidate = CyberIncidentSchema.safeParse({
      id: stableId('gdelt', [iso2, normDate.date, url ?? title]),
      title,
      ...(summary ? { summary } : {}),
      countryIso2: iso2,
      date: normDate.date,
      publishedAt: normDate.publishedAt,
      category,
      sourceId: 'gdelt',
      sourceName: 'GDELT',
      ...(url ? { url } : {}),
    });
    if (candidate.success) out.push(candidate.data);
  }
  return out;
}

// ── 3. RSS 2.0 & Atom XML Feeds ──────────────────────────────────────────────

function extractTagContent(block: string, tagName: string): string | undefined {
  const re = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const match = re.exec(block);
  return match?.[1];
}

function extractAtomLink(block: string): string | undefined {
  let fallbackHref: string | undefined;
  for (const match of block.matchAll(/<link\b([^>]*)\/?>/gi)) {
    const attrs = match[1] ?? '';
    const hrefMatch = /\bhref=["']([^"']+)["']/i.exec(attrs);
    if (!hrefMatch?.[1]) continue;
    const relMatch = /\brel=["']([^"']+)["']/i.exec(attrs);
    if (relMatch?.[1]?.toLowerCase() === 'alternate') {
      return hrefMatch[1];
    }
    if (!fallbackHref) fallbackHref = hrefMatch[1];
  }
  return fallbackHref ?? extractTagContent(block, 'link');
}

export function parseRssOrAtom(
  rawXml: string,
  sourceId: Exclude<CyberSourceId, 'ransomware-live' | 'gdelt'>,
  sourceName: string,
): CyberIncident[] {
  if (!rawXml || rawXml.length > MAX_FEED_BODY_CHARS) return [];

  const blocks: { kind: 'rss' | 'atom'; body: string }[] = [];
  for (const m of rawXml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)) {
    if (m[1]) blocks.push({ kind: 'rss', body: m[1] });
  }
  if (blocks.length === 0) {
    for (const m of rawXml.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/gi)) {
      if (m[1]) blocks.push({ kind: 'atom', body: m[1] });
    }
  }

  const out: CyberIncident[] = [];
  for (const block of blocks) {
    const rawTitle = extractTagContent(block.body, 'title');
    const title = sanitizeText(rawTitle ?? '', 240);
    if (!title) continue;

    const rawDesc =
      extractTagContent(block.body, 'description') ??
      extractTagContent(block.body, 'summary') ??
      extractTagContent(block.body, 'content');
    const summary = sanitizeText(rawDesc ?? '', 400) || undefined;

    const rawDate =
      extractTagContent(block.body, 'pubDate') ??
      extractTagContent(block.body, 'published') ??
      extractTagContent(block.body, 'updated') ??
      extractTagContent(block.body, 'dc:date');
    const normDate = normalizeUtcDate(rawDate);
    if (!normDate) continue;

    const rawLink =
      block.kind === 'atom'
        ? extractAtomLink(block.body)
        : extractTagContent(block.body, 'link');
    const url = sanitizeHttpsUrl(rawLink ? sanitizeText(rawLink, 2048) : undefined);

    // Match title first; fall back to summary if title didn't name a country.
    const iso2 =
      extractCountryFromText(title) ??
      (summary ? extractCountryFromText(summary) : null) ??
      (sourceId === 'cisa' ? 'US' : null);
    if (!iso2) continue;

    const category = classifyCyberCategory(
      summary ? `${title} ${summary}` : title,
      sourceId === 'cisa' ? 'vulnerability' : 'other',
    );

    const candidate = CyberIncidentSchema.safeParse({
      id: stableId(sourceId, [iso2, normDate.date, url ?? title]),
      title,
      ...(summary ? { summary } : {}),
      countryIso2: iso2,
      date: normDate.date,
      publishedAt: normDate.publishedAt,
      category,
      sourceId,
      sourceName,
      ...(url ? { url } : {}),
    });
    if (candidate.success) out.push(candidate.data);
  }
  return out;
}
