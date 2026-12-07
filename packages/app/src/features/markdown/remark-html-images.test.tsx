import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { MarkdownPreview } from '../files/preview/markdown-preview';

/**
 * Raw-HTML `<img>` tags in a README render as images through the preview's jailed `img`
 * override, while any other HTML stays escaped text.
 */

afterEach(cleanup);

const SCOPE = { scope: 'repo', repoId: 'r1' } as const;

function preview(content: string) {
  return render(<MarkdownPreview scope={SCOPE} currentRelPath="README.md" content={content} />);
}

const url = (relPath: string) => `mstudio-file://repo/r1/${relPath}?as=image`;

describe('remarkHtmlImages', () => {
  it('renders <img> tags inside GFM table cells, with their width', () => {
    const { container } = preview(
      [
        '| Sign in | Book |',
        '|:---:|:---:|',
        '| <img src="docs/images/flow-login.gif" width="200" alt="Signing in"> | <img src=\'docs/images/flow-book.gif\' width=200 alt="Booking &amp; cancelling"> |',
      ].join('\n'),
    );
    const login = screen.getByRole('img', { name: 'Signing in' });
    expect(login.getAttribute('src')).toBe(url('docs/images/flow-login.gif'));
    expect(login.getAttribute('width')).toBe('200');
    const book = screen.getByRole('img', { name: 'Booking & cancelling' });
    expect(book.getAttribute('src')).toBe(url('docs/images/flow-book.gif'));
    expect(container.textContent).not.toContain('<img');
  });

  it('unwraps a centred block of images and drops the layout wrappers', () => {
    const { container } = preview(
      ['<p align="center">', '  <a href="https://example.com"><img src="logo.png" alt="Logo" height="64" /></a>', '</p>'].join('\n'),
    );
    const logo = screen.getByRole('img', { name: 'Logo' });
    expect(logo.getAttribute('src')).toBe(url('logo.png'));
    expect(logo.getAttribute('height')).toBe('64');
    expect(container.textContent?.trim()).toBe('');
  });

  it('carries only src, alt, title and a plain size — never other attributes', () => {
    preview('<img src="a.gif" alt="A" width="100;color:red" style="x" onerror="alert(1)">');
    const img = screen.getByRole('img', { name: 'A' });
    expect(img.getAttribute('width')).toBeNull();
    expect(img.getAttribute('style')).toBeNull();
    expect(img.getAttribute('onerror')).toBeNull();
  });

  it('leaves other HTML as escaped text', () => {
    const { container } = preview('<div><script>alert(1)</script><img src="a.png" alt="A"></div>');
    expect(container.querySelector('script')).toBeNull();
    expect(container.textContent).toContain('<script>');
    expect(screen.queryByRole('img', { name: 'A' })).toBeNull();
  });

  it('routes remote and blocked srcs through the same checks as ![]()', () => {
    preview('<img src="http://example.com/x.gif" alt="X">');
    expect(screen.getByRole('img', { name: /Remote image blocked/ })).toBeTruthy();
  });
});
