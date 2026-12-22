import { createContext, useContext, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { LuImage, LuImageOff, LuLink, LuUpload, LuVideo } from 'react-icons/lu';

import { NOTE_IMAGE_ACCEPT, NOTE_VIDEO_ACCEPT, isVideoSrc, parseNoteAssetUrl } from '@midnite/studio-shared';

import type { NoteMediaPort } from '../note-media';
import { ATOM_RENDERERS, type AtomBlockProps } from './atom-blocks';
import { isWritableSrc } from './media-blocks';

/**
 * The image and video atom renderers (Notes unit C), and the upload port the
 * editor's host hands them.
 *
 * The editor never talks to main itself: the notes view passes a
 * {@link NoteMediaPort} that saves a file as a note asset (`notes.saveAsset`) and
 * answers the `mstudio-file://notes/…` ref. Without one (a host that stores no
 * assets) the upload controls are disabled and paste/drop of files is ignored.
 */

export type { MediaUploadResult, NoteMediaPort } from '../note-media';
export { mediaFiles } from '../note-media';

export const NoteMediaContext = createContext<NoteMediaPort | null>(null);

/**
 * Where a link typed into a placeholder may point. An `https:` image loads under
 * the app's `img-src`; a remote video cannot (`media-src` allows only the app's
 * own schemes), so a video link must be a note asset. Either may be a note asset
 * ref pasted from another note.
 */
export function checkMediaLink(kind: 'image' | 'video', raw: string): { ok: true; src: string } | { ok: false; message: string } {
  const src = raw.trim();
  if (!src) return { ok: false, message: 'Paste a link first' };
  if (!isWritableSrc(src)) return { ok: false, message: 'A link cannot contain spaces, brackets or parentheses' };
  const asset = parseNoteAssetUrl(src);
  if (asset) {
    return asset.media === kind ? { ok: true, src } : { ok: false, message: `That link is a ${asset.media}, not a ${kind}` };
  }
  if (kind === 'video') return { ok: false, message: 'Remote videos cannot play in notes — upload the file instead' };
  if (!/^https:\/\//i.test(src)) return { ok: false, message: 'Only https:// image links can be shown' };
  if (isVideoSrc(src)) return { ok: false, message: 'That link is a video — use /video and upload it' };
  return { ok: true, src };
}

/**
 * Whether the editor may load `src`: a note asset of this kind, or (images only) an
 * `https:` URL. A note body can hold any src — typed in the code view, or synced —
 * and a relative or `file:` one would resolve against the app's own origin, so
 * anything else is shown as text, never requested.
 */
export function canShowSrc(kind: 'image' | 'video', src: string): boolean {
  const asset = parseNoteAssetUrl(src);
  if (asset) return asset.media === kind;
  return kind === 'image' && /^https:\/\//i.test(src);
}

function NotShown({ kind, src }: { kind: 'image' | 'video'; src: string }) {
  return (
    <div className="flex max-w-full items-center gap-2 rounded border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
      <LuImageOff className="h-4 w-4 shrink-0" aria-hidden />
      <span className="truncate">
        {kind === 'image' ? 'Image' : 'Video'} not shown: <code>{src}</code>
      </span>
    </div>
  );
}

/** Keys typed into an atom's own inputs stay there — the atom's Backspace/Enter handling is for the block. */
const keepKeys = (e: KeyboardEvent<HTMLElement>) => e.stopPropagation();

function Caption({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <input
      aria-label={label}
      value={value}
      placeholder="Add a caption"
      onChange={(e) => onChange(e.target.value.replace(/[[\]\n]/g, ''))}
      onKeyDown={keepKeys}
      className="mt-1 w-full border-0 bg-transparent text-center text-xs text-muted-foreground outline-none placeholder:text-muted-foreground/40"
    />
  );
}

function Frame({ children }: { children: ReactNode }) {
  return <figure className="my-1 flex flex-col items-center">{children}</figure>;
}

function ImageAtom({ block, onProps }: AtomBlockProps) {
  const src = block.props?.['src'] ?? '';
  const alt = block.props?.['alt'] ?? '';
  const [failed, setFailed] = useState<string | null>(null);
  if (!src) return <MediaPlaceholder kind="image" onProps={onProps} />;
  return (
    <Frame>
      {!canShowSrc('image', src) ? (
        <NotShown kind="image" src={src} />
      ) : failed === src ? (
        <div className="flex items-center gap-2 rounded border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
          <LuImageOff className="h-4 w-4" aria-hidden />
          <span>{alt || 'Image'} could not be loaded</span>
        </div>
      ) : (
        <img
          src={src}
          alt={alt}
          title={block.props?.['title']}
          draggable={false}
          // A remote host learns nothing about the app's own URL.
          referrerPolicy="no-referrer"
          className="max-h-[480px] max-w-full rounded"
          onError={() => setFailed(src)}
        />
      )}
      <Caption value={alt} onChange={(v) => onProps({ alt: v })} label="Image caption" />
    </Frame>
  );
}

function VideoAtom({ block, onProps }: AtomBlockProps) {
  const src = block.props?.['src'] ?? '';
  const alt = block.props?.['alt'] ?? '';
  if (!src) return <MediaPlaceholder kind="video" onProps={onProps} />;
  return (
    <Frame>
      {canShowSrc('video', src) ? (
        <video src={src} controls preload="metadata" aria-label={alt || 'Video'} className="max-h-[480px] max-w-full rounded" />
      ) : (
        <NotShown kind="video" src={src} />
      )}
      <Caption value={alt} onChange={(v) => onProps({ alt: v })} label="Video caption" />
    </Frame>
  );
}

/** An image/video block with nothing chosen yet: upload a file or paste a link. Writes nothing to markdown. */
function MediaPlaceholder({ kind, onProps }: { kind: 'image' | 'video'; onProps: AtomBlockProps['onProps'] }) {
  const port = useContext(NoteMediaContext);
  const input = useRef<HTMLInputElement>(null);
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const Icon = kind === 'image' ? LuImage : LuVideo;

  const upload = async (file: File | undefined) => {
    if (!file || !port) return;
    setBusy(true);
    setError(null);
    const r = await port.upload(file);
    setBusy(false);
    if (!r.ok) return setError(r.message);
    if (r.media !== kind) return setError(`That file is a ${r.media}, not a ${kind}`);
    onProps({ src: r.ref, alt: '' });
  };

  const embed = () => {
    const r = checkMediaLink(kind, link);
    if (!r.ok) return setError(r.message);
    onProps({ src: r.src, alt: '' });
  };

  return (
    <div data-testid={`${kind}-placeholder`} className="flex flex-col gap-2 rounded-md border border-dashed border-border bg-muted/30 px-3 py-3 text-xs">
      <div className="flex items-center gap-2 text-muted-foreground">
        <Icon className="h-4 w-4" aria-hidden />
        <span>{kind === 'image' ? 'Add an image' : 'Add a video'} — upload a file, drop or paste one, or embed a link</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={!port || busy}
          title={port ? undefined : 'This app cannot store files in notes'}
          onClick={() => input.current?.click()}
          className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 text-foreground hover:bg-accent disabled:opacity-50"
        >
          <LuUpload className="h-3.5 w-3.5" aria-hidden />
          {busy ? 'Uploading…' : `Upload ${kind}`}
        </button>
        <input
          ref={input}
          type="file"
          hidden
          aria-label={`Choose ${kind} file`}
          accept={kind === 'image' ? NOTE_IMAGE_ACCEPT : NOTE_VIDEO_ACCEPT}
          onChange={(e) => {
            void upload(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <div className="flex min-w-[12rem] flex-1 items-center gap-1 rounded border border-border bg-background px-2 py-1">
          <LuLink className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <input
            aria-label={`${kind} link`}
            value={link}
            placeholder={kind === 'image' ? 'https://… image link' : 'Video link from another note'}
            onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') {
                e.preventDefault();
                embed();
              }
            }}
            className="min-w-0 flex-1 border-0 bg-transparent text-foreground outline-none placeholder:text-muted-foreground/50"
          />
          <button type="button" onClick={embed} className="text-primary hover:underline">
            Embed
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/** Put the image/video renderers on `ATOM_RENDERERS`, once. Called at the editor's module scope (see `media-blocks.ts`). */
export function registerMediaAtoms(): void {
  ATOM_RENDERERS.image ??= ImageAtom;
  ATOM_RENDERERS.video ??= VideoAtom;
}
