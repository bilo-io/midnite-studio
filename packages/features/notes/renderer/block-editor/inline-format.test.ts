import { describe, expect, it } from 'vitest';

import {
  applyMarkdownLink,
  hasInlineFormat,
  normalizeLinkUrl,
  parseMarkdownLink,
  removeMarkdownLink,
  toggleInlineFormat,
} from './inline-format';
import { computeToolbarPosition } from './selection-toolbar';

describe('inline-format helpers', () => {
  it('wraps and unwraps bold text', () => {
    const wrapped = toggleInlineFormat('hello world', 6, 11, 'bold');
    expect(wrapped.text).toBe('hello **world**');
    expect(wrapped.text.slice(wrapped.start, wrapped.end)).toBe('world');
    expect(hasInlineFormat(wrapped.text, wrapped.start, wrapped.end, 'bold')).toBe(true);

    const unwrapped = toggleInlineFormat(wrapped.text, wrapped.start, wrapped.end, 'bold');
    expect(unwrapped.text).toBe('hello world');
    expect(unwrapped.text.slice(unwrapped.start, unwrapped.end)).toBe('world');
  });

  it('unwraps when markers are inside the selection', () => {
    const unwrapped = toggleInlineFormat('hello **world**', 6, 15, 'bold');
    expect(unwrapped.text).toBe('hello world');
    expect(unwrapped.text.slice(unwrapped.start, unwrapped.end)).toBe('world');
  });

  it('distinguishes italic * from bold **', () => {
    expect(hasInlineFormat('**bold**', 2, 6, 'bold')).toBe(true);
    expect(hasInlineFormat('**bold**', 2, 6, 'italic')).toBe(false);

    const italicOnBold = toggleInlineFormat('**bold**', 2, 6, 'italic');
    expect(italicOnBold.text).toBe('***bold***');
    expect(hasInlineFormat(italicOnBold.text, italicOnBold.start, italicOnBold.end, 'italic')).toBe(true);
    expect(hasInlineFormat(italicOnBold.text, italicOnBold.start, italicOnBold.end, 'bold')).toBe(true);
  });

  it('toggles underline, strikethrough, and inline code', () => {
    const u = toggleInlineFormat('text', 0, 4, 'underline');
    expect(u.text).toBe('<u>text</u>');
    expect(toggleInlineFormat(u.text, u.start, u.end, 'underline').text).toBe('text');

    const s = toggleInlineFormat('text', 0, 4, 'strike');
    expect(s.text).toBe('~~text~~');
    expect(toggleInlineFormat(s.text, s.start, s.end, 'strike').text).toBe('text');

    const c = toggleInlineFormat('text', 0, 4, 'code');
    expect(c.text).toBe('`text`');
    expect(toggleInlineFormat(c.text, c.start, c.end, 'code').text).toBe('text');
  });

  it('normalizes link URLs safely', () => {
    expect(normalizeLinkUrl('example.com')).toBe('https://example.com');
    expect(normalizeLinkUrl('https://midnyte.dev/docs')).toBe('https://midnyte.dev/docs');
    expect(normalizeLinkUrl('mailto:hi@midnyte.dev')).toBe('mailto:hi@midnyte.dev');
    expect(normalizeLinkUrl('/relative/path')).toBe('/relative/path');
    expect(normalizeLinkUrl('#section')).toBe('#section');
    expect(normalizeLinkUrl('   ')).toBe('');
  });

  it('applies, updates, and removes markdown links', () => {
    const linked = applyMarkdownLink('visit docs today', 6, 10, 'example.com');
    expect(linked.text).toBe('visit [docs](https://example.com) today');
    expect(parseMarkdownLink(linked.text, linked.start, linked.end)?.url).toBe('https://example.com');

    const updated = applyMarkdownLink(linked.text, linked.start, linked.end, 'https://other.dev');
    expect(updated.text).toBe('visit [docs](https://other.dev) today');

    const unlinked = removeMarkdownLink(updated.text, updated.start, updated.end);
    expect(unlinked.text).toBe('visit docs today');
    expect(unlinked.text.slice(unlinked.start, unlinked.end)).toBe('docs');
  });
});

describe('computeToolbarPosition', () => {
  const size = { width: 240, height: 36 };
  const viewport = { width: 800, height: 600 };

  it('places the toolbar below the selection when there is space', () => {
    const pos = computeToolbarPosition({ top: 100, bottom: 120, left: 300, right: 400 }, size, viewport);
    expect(pos.placement).toBe('below');
    expect(pos.top).toBe(128);
    expect(pos.left).toBe(230);
  });

  it('flips above the selection near the bottom of the viewport', () => {
    const pos = computeToolbarPosition({ top: 560, bottom: 580, left: 300, right: 400 }, size, viewport);
    expect(pos.placement).toBe('above');
    expect(pos.top).toBe(516);
  });

  it('clamps horizontally inside the viewport edges', () => {
    const leftEdge = computeToolbarPosition({ top: 100, bottom: 120, left: 0, right: 20 }, size, viewport);
    expect(leftEdge.left).toBe(8);

    const rightEdge = computeToolbarPosition({ top: 100, bottom: 120, left: 780, right: 800 }, size, viewport);
    expect(rightEdge.left).toBe(552);
  });
});
