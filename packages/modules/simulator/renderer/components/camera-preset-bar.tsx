import { LuCamera } from 'react-icons/lu';

export type CameraPresetOption<Id extends string = string> = {
  id: Id;
  label: string;
};

/** Compact translucent overlay chip bar for switching 3D `OrbitControls` camera poses. */
export function CameraPresetBar<Id extends string = string>({
  options,
  activeId,
  onSelect,
  ariaLabel = 'Camera presets',
}: {
  options: readonly CameraPresetOption<Id>[];
  activeId?: Id;
  onSelect(id: Id): void;
  ariaLabel?: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="pointer-events-auto inline-flex items-center gap-0.5 rounded-lg border border-white/15 bg-slate-950/70 p-1 text-[11px] text-slate-200 shadow-lg backdrop-blur-md"
    >
      <LuCamera className="mx-1 size-3 text-slate-400" aria-hidden="true" />
      {options.map((opt) => {
        const active = opt.id === activeId;
        return (
          <button
            key={opt.id}
            type="button"
            aria-pressed={active}
            onClick={() => onSelect(opt.id)}
            className={`rounded-md px-2 py-0.5 font-medium transition-colors ${
              active
                ? 'bg-sky-500/30 text-sky-100 ring-1 ring-sky-400/50'
                : 'text-slate-300 hover:bg-white/10 hover:text-white'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
