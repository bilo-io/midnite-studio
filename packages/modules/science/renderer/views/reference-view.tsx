import { LuBookOpen } from 'react-icons/lu';

/**
 * Placeholder Reference view shell (Phase 158 Theme A). Theme B populates it with the live math/units/constants
 * reference browser.
 */
export function ReferenceView() {
  return (
    <div className="flex h-full min-w-0 flex-col items-center justify-center gap-3 p-8 text-center" data-testid="reference-view">
      <LuBookOpen size={40} className="text-[#06b6d4]" aria-hidden />
      <h2 className="text-lg font-semibold">Reference</h2>
      <p className="max-w-sm text-sm opacity-70">Math functions, physical constants, and unit conversions live here.</p>
    </div>
  );
}
