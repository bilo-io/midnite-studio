// @vitest-environment node
import { describe, expect, it } from 'vitest';

import {
  decodeHtmlEntitiesOnce,
  normalizeUtcDate,
  sanitizeHttpsUrl,
  sanitizeText,
} from './sanitize';

describe('cyber-threats sanitize', () => {
  it('strips HTML/XML tags, script blocks, and control chars and clamps length', () => {
    const dirty =
      '<b>Alert</b><script>alert(1)</script> &amp; <em>Ransomware</em>\u0007\n hit   hospitals';
    expect(sanitizeText(dirty, 240)).toBe('Alert & Ransomware hit hospitals');
    expect(sanitizeText('a'.repeat(50), 10)).toBe('aaaaaaaaa…');
  });

  it('decodes HTML entities only once so double-encoded XSS never resurfaces as tags', () => {
    // `&amp;lt;script&amp;gt;` decodes once to `&lt;script&gt;`, NOT `<script>`
    expect(decodeHtmlEntitiesOnce('&amp;lt;script&amp;gt;')).toBe('&lt;script&gt;');
    expect(sanitizeText('&lt;img src=x onerror=alert(1)&gt; safe', 240)).toBe('safe');
  });

  it('allows strictly https:// URLs and rejects javascript:, data:, http:, and whitespace-smuggled URLs', () => {
    expect(sanitizeHttpsUrl('https://therecord.media/article-1')).toBe(
      'https://therecord.media/article-1',
    );
    expect(sanitizeHttpsUrl('http://example.com/insecure')).toBeUndefined();
    expect(sanitizeHttpsUrl('javascript:alert(1)')).toBeUndefined();
    expect(sanitizeHttpsUrl('data:text/html,<h1>xss</h1>')).toBeUndefined();
    expect(sanitizeHttpsUrl('file:///etc/passwd')).toBeUndefined();
    expect(sanitizeHttpsUrl('https://example.com/bad url')).toBeUndefined();
  });

  it('normalizes ISO, RFC-2822, GDELT, and SQL timestamps into UTC YYYY-MM-DD', () => {
    expect(normalizeUtcDate('20261220T143000Z')).toEqual({
      date: '2026-12-20',
      publishedAt: Date.parse('2026-12-20T14:30:00Z'),
    });
    expect(normalizeUtcDate('2026-12-19 08:15:00.123456')).toEqual({
      date: '2026-12-19',
      publishedAt: Date.parse('2026-12-19T08:15:00Z'),
    });
    expect(normalizeUtcDate('Sun, 20 Dec 2026 12:00:00 GMT')?.date).toBe('2026-12-20');
    expect(normalizeUtcDate('not-a-date')).toBeNull();
  });
});
