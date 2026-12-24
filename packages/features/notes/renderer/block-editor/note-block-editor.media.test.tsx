import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { checkMediaLink, type MediaUploadResult, type NoteMediaPort } from './media-atoms';
import { NoteBlockEditor } from './note-block-editor';

afterEach(cleanup);

const REF = 'mstudio-file://notes/n1/0123456789abcdef0123456789abcdef';

function port(answer: (file: File) => MediaUploadResult = (f) => ({ ok: true, ref: `${REF}.${f.type.startsWith('video/') ? 'mp4' : 'png'}`, media: f.type.startsWith('video/') ? 'video' : 'image' })): NoteMediaPort & { upload: ReturnType<typeof vi.fn> } {
  return { upload: vi.fn(async (file: File) => answer(file)) };
}

function setup(initial: string, media?: NoteMediaPort) {
  const onChange = vi.fn<(md: string) => void>();
  function Harness() {
    const [value, setValue] = useState(initial);
    return (
      <NoteBlockEditor
        value={value}
        media={media}
        onChange={(md) => {
          onChange(md);
          setValue(md);
        }}
      />
    );
  }
  const utils = render(<Harness />);
  const textareas = () => Array.from(utils.container.querySelectorAll<HTMLTextAreaElement>('textarea[data-block-id]'));
  const types = () => Array.from(utils.container.querySelectorAll<HTMLElement>('[data-block-id]')).map((b) => b.dataset.blockType);
  const last = () => onChange.mock.calls.at(-1)?.[0];
  return { ...utils, onChange, textareas, types, last };
}

function slash(el: HTMLTextAreaElement, query: string) {
  fireEvent.change(el, { target: { value: '/' } });
  fireEvent.change(el, { target: { value: `/${query}` } });
}

const png = () => new File([new Uint8Array([0x89, 0x50])], 'shot.png', { type: 'image/png' });
const mp4 = () => new File([new Uint8Array([0])], 'clip.mp4', { type: 'video/mp4' });
const txt = () => new File(['hi'], 'a.txt', { type: 'text/plain' });

describe('NoteBlockEditor media (unit C)', () => {
  it('renders image and video lines as media atoms', () => {
    const { container, types } = setup(`![A cat](${REF}.png)\n\n![](${REF}.mp4)\n`);
    expect(types()).toEqual(['image', 'video']);
    expect(container.querySelector('img')?.getAttribute('src')).toBe(`${REF}.png`);
    expect(container.querySelector('img')?.getAttribute('alt')).toBe('A cat');
    const video = container.querySelector('video')!;
    expect(video.getAttribute('src')).toBe(`${REF}.mp4`);
    expect(video.hasAttribute('controls')).toBe(true);
  });

  it('never requests a relative, file: or remote-video src', () => {
    const { container } = setup('![a](../../etc/x.png)\n\n![b](file:///etc/y.png)\n\n![c](https://x.test/c.mp4)\n');
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('video')).toBeNull();
    expect(screen.getAllByText(/not shown/)).toHaveLength(3);
  });

  it('uploads a pasted image and replaces the empty paragraph with it', async () => {
    const media = port();
    const { textareas, last, types } = setup('', media);
    fireEvent.paste(textareas()[0]!, { clipboardData: { files: [png()], getData: () => '' } });
    await waitFor(() => expect(last()).toBe(`![](${REF}.png)`));
    expect(media.upload).toHaveBeenCalledTimes(1);
    expect(types()).toEqual(['image']);
  });

  it('inserts a pasted image after a non-empty block and leaves text paste alone', async () => {
    const { textareas, last } = setup('Hello\n', port());
    fireEvent.paste(textareas()[0]!, { clipboardData: { files: [txt()], getData: () => 'plain' } });
    expect(last()).toBeUndefined();
    fireEvent.paste(textareas()[0]!, { clipboardData: { files: [png()], getData: () => '' } });
    await waitFor(() => expect(last()).toBe(`Hello\n\n![](${REF}.png)\n`));
  });

  it('ignores pasted files when there is no media port', () => {
    const { textareas, onChange } = setup('', undefined);
    fireEvent.paste(textareas()[0]!, { clipboardData: { files: [png()], getData: () => '' } });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('drops image and video files after the row they land on, in order', async () => {
    const media = port();
    const { container, last } = setup('One\n\nTwo\n', media);
    const row = container.querySelectorAll('[data-block-line]')[0]!;
    fireEvent.drop(row, { dataTransfer: { files: [png(), txt(), mp4()], types: ['Files'], getData: () => '' } });
    await waitFor(() => expect(last()).toBe(`One\n\n![](${REF}.png)\n\n![](${REF}.mp4)\n\nTwo\n`));
    expect(media.upload).toHaveBeenCalledTimes(2);
  });

  it('shows the error envelope’s message when an upload is refused', async () => {
    const { textareas, onChange } = setup('', port(() => ({ ok: false, message: 'Only PNG… can be added' })));
    fireEvent.paste(textareas()[0]!, { clipboardData: { files: [png()], getData: () => '' } });
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Only PNG… can be added');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('/image inserts a placeholder that uploads a picked file', async () => {
    const media = port();
    const { textareas, last, container } = setup('', media);
    slash(textareas()[0]!, 'image');
    fireEvent.click(screen.getByTestId('slash-item-image'));
    expect(screen.getByTestId('image-placeholder')).toBeTruthy();
    // The placeholder writes nothing to markdown.
    expect(last() ?? '').toBe('');
    const input = screen.getByLabelText('Choose image file') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(input, { target: { files: [png()] } });
    });
    await waitFor(() => expect(last()).toBe(`![](${REF}.png)`));
    expect(container.querySelector('img')).toBeTruthy();
  });

  it('/image accepts an https link; /video refuses a remote one', async () => {
    const { textareas, last } = setup('', port());
    slash(textareas()[0]!, 'video');
    fireEvent.click(screen.getByTestId('slash-item-video'));
    const link = screen.getByLabelText('video link');
    fireEvent.change(link, { target: { value: 'https://example.com/a.mp4' } });
    fireEvent.keyDown(link, { key: 'Enter' });
    expect(screen.getByRole('alert').textContent).toMatch(/upload the file/);
    // Backspace in the link field edits the field, not the block.
    fireEvent.keyDown(link, { key: 'Backspace' });
    expect(screen.getByTestId('video-placeholder')).toBeTruthy();

    slash(textareas()[0]!, 'image');
    fireEvent.click(screen.getByTestId('slash-item-image'));
    const imgLink = screen.getByLabelText('image link');
    fireEvent.change(imgLink, { target: { value: 'https://example.com/cat.png' } });
    fireEvent.click(screen.getAllByText('Embed').at(-1)!);
    await waitFor(() => expect(last()).toContain('![](https://example.com/cat.png)'));
  });

  it('edits the caption as the alt text', () => {
    const { last } = setup(`![](${REF}.png)\n`, port());
    fireEvent.change(screen.getByLabelText('Image caption'), { target: { value: 'A [cat]' } });
    expect(last()).toBe(`![A cat](${REF}.png)\n`);
  });
});

describe('checkMediaLink', () => {
  it('allows https images and note assets of the right kind only', () => {
    expect(checkMediaLink('image', ' https://x.test/a.png ')).toEqual({ ok: true, src: 'https://x.test/a.png' });
    expect(checkMediaLink('image', 'http://x.test/a.png').ok).toBe(false);
    expect(checkMediaLink('image', 'javascript:alert(1)').ok).toBe(false);
    expect(checkMediaLink('image', 'file:///etc/passwd').ok).toBe(false);
    expect(checkMediaLink('image', 'https://x.test/a b.png').ok).toBe(false);
    expect(checkMediaLink('video', `${REF}.mp4`)).toEqual({ ok: true, src: `${REF}.mp4` });
    expect(checkMediaLink('video', `${REF}.png`).ok).toBe(false);
    expect(checkMediaLink('image', `${REF}.png`).ok).toBe(true);
  });
});
