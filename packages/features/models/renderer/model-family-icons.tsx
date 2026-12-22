import { useId, type CSSProperties, type ReactNode } from 'react';
import { SiDeepseek, SiMeta, SiNvidia, SiOllama } from 'react-icons/si';

/**
 * Brand marks for the model families Ollama serves, so a row in the Models
 * view says *whose* model it is at a glance instead of wearing Ollama's llama
 * on every line.
 *
 * Gemma, Kimi, Qwen, MiniMax and Mistral are drawn here as local SVGs: Simple
 * Icons (`react-icons/si`) ships none of the first four, and its Mistral is a
 * monochrome silhouette, where the brand's mark is the five-band pixel "M".
 * Meta (Llama), DeepSeek and NVIDIA (Nemotron) do ship there and are reused.
 *
 * Colour is part of each mark, except where the brand's own ink is black
 * (Kimi's K): that part takes `currentColor` so it stays legible on a dark
 * surface. Gradient ids come from `useId`, so two marks on one page never
 * share (and repaint) each other's gradient.
 */
type MarkProps = { className?: string; style?: CSSProperties };

export type ModelFamilyIcon = (props: MarkProps) => ReactNode;

/** Gemma: the four-point star, outlined, in Google's blue gradient. */
export function GemmaIcon({ className, style }: MarkProps) {
  const id = useId();
  return (
    <svg viewBox="0 0 24 24" className={className} style={style} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={id} x1="2" y1="22" x2="22" y2="2" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#2D7BFF" />
          <stop offset="1" stopColor="#AFC9FF" />
        </linearGradient>
      </defs>
      {/* Outer arcs flatter than the inner ones, through the same four tips:
          the band is widest mid-side (~3.3 units) and tapers to a point at each tip. */}
      <path
        fill={`url(#${id})`}
        fillRule="evenodd"
        d="M12 1A18 18 0 0 0 23 12A18 18 0 0 0 12 23A18 18 0 0 0 1 12A18 18 0 0 0 12 1Z M12 1A8.5 8.5 0 0 0 23 12A8.5 8.5 0 0 0 12 23A8.5 8.5 0 0 0 1 12A8.5 8.5 0 0 0 12 1Z"
      />
    </svg>
  );
}

/** Kimi (Moonshot AI): the K, with the blue speech-bubble dot top right. */
export function KimiIcon({ className, style }: MarkProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} style={style} aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M1.2 2.6H6V12h3.6l3.7-9.4h3.6L13.4 12C16.6 12.3 18 14.4 18 17.4v4.4h-4.4v-4.2c0-1.4-.7-2.2-2.1-2.2H6v6.4H1.2z"
      />
      <path fill="#1783FF" d="M20.8 2.3a1.75 1.75 0 1 1 0 3.5H19.05V4.05a1.75 1.75 0 0 1 1.75-1.75z" />
    </svg>
  );
}

/**
 * Qwen: three identical tabbed bars turned 120° about the centre. One path,
 * drawn three times; the round-joined stroke in the fill colour is what
 * softens the hexagonal corners.
 */
export function QwenIcon({ className, style }: MarkProps) {
  const bar = 'M9.6 1.4H12.6L13.6 3.6H20.7L22 5.8L20.7 8H8.4L7.1 5.8Z';
  return (
    <svg viewBox="0 0 24 24" className={className} style={style} aria-hidden="true" focusable="false">
      <g
        transform="translate(12 12) scale(0.9) translate(-12 -12.3)"
        fill="#0B30FF"
        stroke="#0B30FF"
        strokeWidth="1.6"
        strokeLinejoin="round"
      >
        <path d={bar} />
        <path d={bar} transform="rotate(120 12 12.3)" />
        <path d={bar} transform="rotate(240 12 12.3)" />
      </g>
    </svg>
  );
}

/** MiniMax: a single waveform stroke, magenta to orange. */
export function MiniMaxIcon({ className, style }: MarkProps) {
  const id = useId();
  return (
    <svg viewBox="0 0 24 24" className={className} style={style} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={id} x1="2" y1="12" x2="22" y2="12" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#E2167E" />
          <stop offset="1" stopColor="#FE603C" />
        </linearGradient>
      </defs>
      <path
        fill="none"
        stroke={`url(#${id})`}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M3 15V9.5a2.25 2.25 0 0 1 4.5 0V16a2.25 2.25 0 0 0 4.5 0V6a2.25 2.25 0 0 1 4.5 0v8.5a2.25 2.25 0 0 0 4.5 0V10"
      />
    </svg>
  );
}

/** Mistral: the pixel "M" on a 7×7 grid, five bands from yellow to red. */
export function MistralIcon({ className, style }: MarkProps) {
  return (
    <svg
      viewBox="0 0 7 7"
      shapeRendering="crispEdges"
      className={className}
      style={style}
      aria-hidden="true"
      focusable="false"
    >
      <path fill="#FFD800" d="M1 1h1v1H1zM5 1h1v1H5z" />
      <path fill="#FFAF00" d="M1 2h2v1H1zM4 2h2v1H4z" />
      <path fill="#FF8205" d="M1 3h5v1H1z" />
      <path fill="#FA500F" d="M1 4h1v1H1zM3 4h1v1H3zM5 4h1v1H5z" />
      <path fill="#E10500" d="M0 5h3v1H0zM4 5h3v1H4z" />
    </svg>
  );
}

/**
 * Name fragments to marks, first match wins. Matched against the model's base
 * name — lowercased, without its `:tag` or a `namespace/` prefix — so
 * `qwen2.5-coder:7b`, `hf.co/…/Qwen3-GGUF` and `qwq` all land on Qwen.
 */
const FAMILY_MARKS: readonly (readonly [RegExp, ModelFamilyIcon])[] = [
  [/gemma/, GemmaIcon],
  [/kimi|moonshot/, KimiIcon],
  [/qwen|qwq|qvq/, QwenIcon],
  [/minimax/, MiniMaxIcon],
  [/mistral|mixtral|codestral|devstral|magistral|ministral|pixtral|mathstral/, MistralIcon],
  [/deepseek/, SiDeepseek],
  [/nemotron/, SiNvidia],
  [/llama/, SiMeta],
];

/**
 * The mark for a model name, falling back to Ollama's own for a family with
 * none here — an unknown model keeps the glyph it always had.
 */
export function resolveModelFamilyIcon(modelName: string): ModelFamilyIcon {
  const base = (modelName.split(':')[0] ?? '').split('/').pop()?.toLowerCase() ?? '';
  for (const [pattern, mark] of FAMILY_MARKS) {
    if (pattern.test(base)) return mark;
  }
  return SiOllama;
}

/** Renders `resolveModelFamilyIcon(name)`; a `text-*` class tints only the monochrome marks. */
export function ModelFamilyMark({ name, className }: { name: string; className?: string }) {
  const Mark = resolveModelFamilyIcon(name);
  return <Mark className={className} />;
}
