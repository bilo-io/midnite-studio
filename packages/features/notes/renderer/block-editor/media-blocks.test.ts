import { describe, expect, it } from 'vitest';

import { filterSpecs } from './block-specs';
import { parseMarkdown, serializeBlocks } from './markdown';
import { cleanAlt, registerMediaBlocks } from './media-blocks';
import { createBlock } from './model';

registerMediaBlocks();

const REF = 'mstudio-file://notes/n1/0123456789abcdef0123456789abcdef';
const roundTrip = (md: string) => serializeBlocks(parseMarkdown(md));
const types = (md: string) => parseMarkdown(md).blocks.map((b) => b.type);

describe('image/video markdown extension', () => {
  it.each([
    `![](${REF}.png)\n`,
    `![A cat](${REF}.png)\n`,
    `![shot](https://example.com/a.png "The title")\n`,
    `![video](${REF}.mp4)\n`,
    `![](${REF}.webm "")\n`,
    `# Title\n\n![x](${REF}.png)\n\nText after\n`,
    `Text\n![x](${REF}.png)\nmore text\n`,
    `- item\n\n  ![x](${REF}.png)\n`,
    `![a](${REF}.png)\r\n![b](${REF}.mov)\r\n`,
    // Not claimed: stays a paragraph, verbatim.
    `![a](${REF}.png) inline after\n`,
    `![a](${REF}.png)  \n`,
    `![a [b]](x.png)\n`,
    `![a](has space.png)\n`,
    `<video src="x.mp4"></video>\n`,
    `   ![indented](${REF}.png)\n`,
  ])('round-trips %j byte-exact', (md) => {
    expect(roundTrip(md)).toBe(md);
  });

  it('reads an image line as an image block and a video extension as a video block', () => {
    expect(types(`![a](${REF}.png)\n![b](${REF}.mp4)\n![c](https://x.test/c.MOV?t=1)\n`)).toEqual(['image', 'video', 'video']);
    const [img] = parseMarkdown(`![A cat](${REF}.png "t")`).blocks;
    expect(img!.props).toEqual({ alt: 'A cat', src: `${REF}.png`, title: 't' });
  });

  it('interrupts a paragraph and leaves inline images alone', () => {
    expect(types(`Text\n![x](${REF}.png)\n`)).toEqual(['paragraph', 'image']);
    expect(types(`See ![x](${REF}.png) here\n`)).toEqual(['paragraph']);
  });

  it('writes a new block, cleaning alt text that would break the line', () => {
    const doc = parseMarkdown('Hi\n');
    doc.blocks.push(createBlock('image', '', { props: { alt: 'a [b]\nc', src: `${REF}.gif` } }));
    expect(serializeBlocks(doc)).toBe(`Hi\n\n![a b c](${REF}.gif)\n`);
    expect(cleanAlt('x]y')).toBe('xy');
  });

  it('writes nothing for a placeholder with no src', () => {
    const doc = parseMarkdown('Hi\n');
    doc.blocks.push(createBlock('video'));
    expect(serializeBlocks(doc)).toBe('Hi\n');
  });

  it('adds Image and Video to the slash menu once', () => {
    registerMediaBlocks();
    expect(filterSpecs('image').map((s) => s.type)).toEqual(['image']);
    expect(filterSpecs('video').map((s) => s.type)).toEqual(['video']);
    expect(filterSpecs('').filter((s) => s.type === 'image')).toHaveLength(1);
  });
});
