import { useMemo, useState } from 'react';
import { LuArrowLeftRight, LuBookOpen, LuCheck, LuCopy, LuPlus, LuSearch } from 'react-icons/lu';

import { bridge, noBridge } from '@midnite/studio-frame';
import type { ScienceNotebook } from '@midnite/studio-shared';

import { math } from '../compute/math';
import { newCellId } from '../notebook-draft';
import {
  PHYSICAL_CONSTANTS,
  UNIT_CATEGORIES,
  type ConstantCategory,
  type UnitCategoryId,
} from '../reference/constants';
import { scienceUiStore } from '../science-ui-store';

const CONSTANT_CATEGORIES: readonly { id: ConstantCategory | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'universal', label: 'Universal' },
  { id: 'thermodynamic', label: 'Thermodynamic' },
  { id: 'electromagnetic', label: 'Electromagnetic' },
  { id: 'atomic', label: 'Atomic' },
  { id: 'gravitation', label: 'Gravitation' },
];

type Props = {
  /** Optional view switcher to return to the active notebook after inserting an expression. */
  onView?: (view: string) => void;
};

/**
 * Searchable physical constants catalog and interactive `math.unit` converter (Phase 158 Theme B).
 */
export function ReferenceView({ onView }: Props) {
  const [query, setQuery] = useState('');
  const [constCategory, setConstCategory] = useState<ConstantCategory | 'all'>('all');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [insertStatus, setInsertStatus] = useState<string | null>(null);

  const [unitCategoryId, setUnitCategoryId] = useState<UnitCategoryId>('length');
  const unitCategory = useMemo(
    () => UNIT_CATEGORIES.find((c) => c.id === unitCategoryId) ?? UNIT_CATEGORIES[0]!,
    [unitCategoryId],
  );
  const [amount, setAmount] = useState('1');
  const [fromUnit, setFromUnit] = useState(unitCategory.defaultFrom);
  const [toUnit, setToUnit] = useState(unitCategory.defaultTo);

  const filteredConstants = useMemo(() => {
    const q = query.trim().toLowerCase();
    return PHYSICAL_CONSTANTS.filter((entry) => {
      if (constCategory !== 'all' && entry.category !== constCategory) return false;
      if (q === '') return true;
      return (
        entry.name.toLowerCase().includes(q) ||
        entry.symbol.toLowerCase().includes(q) ||
        entry.asciiSymbol.toLowerCase().includes(q) ||
        entry.unit.toLowerCase().includes(q) ||
        entry.category.toLowerCase().includes(q)
      );
    });
  }, [query, constCategory]);

  const conversion = useMemo(() => {
    const numeric = Number(amount);
    if (amount.trim() === '' || !Number.isFinite(numeric)) {
      return { ok: false as const, message: 'Enter a finite number' };
    }
    try {
      const converted = math.unit(numeric, fromUnit).to(toUnit);
      return {
        ok: true as const,
        value: math.format(converted, { precision: 10 }),
        expression: `${numeric} ${fromUnit} to ${toUnit}`,
      };
    } catch (e) {
      return { ok: false as const, message: e instanceof Error ? e.message : String(e) };
    }
  }, [amount, fromUnit, toUnit]);

  const copyText = async (key: string, text: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      }
    } catch {
      // Clipboard may be unavailable in headless or restricted environments; keep inline feedback consistent.
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((current) => (current === key ? null : current)), 1500);
  };

  const insertIntoActiveNotebook = async (expression: string) => {
    const activeId = scienceUiStore().getState().lastNotebookId;
    if (!activeId) {
      setInsertStatus('Open a notebook first to insert expressions.');
      return;
    }
    const readRes = (await bridge()?.science?.read({ id: activeId })) ?? noBridge<{ notebook: ScienceNotebook }>();
    if (!readRes.ok) {
      setInsertStatus('Could not read the active notebook.');
      return;
    }
    const nb = readRes.value.notebook;
    const nextNotebook: ScienceNotebook = {
      ...nb,
      cells: [...nb.cells, { kind: 'compute', id: newCellId(), source: expression }],
    };
    const writeRes = (await bridge()?.science?.write({ notebook: nextNotebook })) ?? noBridge();
    if (!writeRes.ok) {
      setInsertStatus('Could not write to the active notebook.');
      return;
    }
    setInsertStatus(`Inserted "${expression}"`);
    onView?.('notebooks');
  };

  const selectUnitCategory = (id: UnitCategoryId) => {
    const next = UNIT_CATEGORIES.find((c) => c.id === id);
    if (!next) return;
    setUnitCategoryId(id);
    setFromUnit(next.defaultFrom);
    setToUnit(next.defaultTo);
  };

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col overflow-auto p-6" data-testid="reference-view">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <LuBookOpen size={24} className="text-[#06b6d4]" aria-hidden />
            <div>
              <h2 className="text-lg font-semibold leading-tight">Reference</h2>
              <p className="text-xs opacity-70">Physical constants (CODATA SI) and interactive unit converter.</p>
            </div>
          </div>
          {insertStatus ? (
            <span role="status" className="rounded-md border border-border bg-muted px-2.5 py-1 text-xs">
              {insertStatus}
            </span>
          ) : null}
        </header>

        <section aria-labelledby="unit-converter-heading" className="rounded-lg border border-border bg-muted/20 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 id="unit-converter-heading" className="text-sm font-semibold">
              Unit Converter
            </h3>
            <div className="flex flex-wrap gap-1" role="tablist" aria-label="Unit categories">
              {UNIT_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={cat.id === unitCategoryId}
                  onClick={() => selectUnitCategory(cat.id)}
                  className={`rounded-full border px-2.5 py-0.5 text-xs transition-colors ${
                    cat.id === unitCategoryId
                      ? 'border-[#06b6d4]/60 bg-muted font-medium'
                      : 'border-border hover:bg-muted/50'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-xs">
              <span className="opacity-70">Value</span>
              <input
                type="text"
                inputMode="decimal"
                aria-label="Unit value"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-28 rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-sm outline-none focus:border-ring"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              <span className="opacity-70">From</span>
              <select
                aria-label="From unit"
                value={fromUnit}
                onChange={(e) => setFromUnit(e.target.value)}
                className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-sm outline-none focus:border-ring"
              >
                {unitCategory.units.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              aria-label="Swap units"
              onClick={() => {
                setFromUnit(toUnit);
                setToUnit(fromUnit);
              }}
              className="inline-flex h-[34px] items-center justify-center rounded-md border border-border px-2.5 hover:bg-muted"
            >
              <LuArrowLeftRight className="h-3.5 w-3.5" aria-hidden />
            </button>
            <label className="flex flex-col gap-1 text-xs">
              <span className="opacity-70">To</span>
              <select
                aria-label="To unit"
                value={toUnit}
                onChange={(e) => setToUnit(e.target.value)}
                className="rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-sm outline-none focus:border-ring"
              >
                {unitCategory.units.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </label>

            <div className="flex min-w-[200px] flex-1 items-center justify-between gap-3 rounded-md border border-border bg-background px-3 py-1.5">
              {conversion.ok ? (
                <>
                  <div className="min-w-0">
                    <div className="truncate font-mono text-sm font-semibold" data-testid="unit-conversion-result">
                      {conversion.value}
                    </div>
                    <div className="truncate font-mono text-[11px] opacity-60">{conversion.expression}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      aria-label="Copy conversion expression"
                      onClick={() => void copyText('unit-expr', conversion.expression)}
                      className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-xs hover:bg-muted"
                    >
                      {copiedKey === 'unit-expr' ? <LuCheck className="h-3 w-3" aria-hidden /> : <LuCopy className="h-3 w-3" aria-hidden />}
                      <span>{copiedKey === 'unit-expr' ? 'Copied' : 'Copy'}</span>
                    </button>
                    <button
                      type="button"
                      aria-label="Insert conversion into notebook"
                      onClick={() => void insertIntoActiveNotebook(conversion.expression)}
                      className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-xs hover:bg-muted"
                    >
                      <LuPlus className="h-3 w-3" aria-hidden />
                      <span>Insert</span>
                    </button>
                  </div>
                </>
              ) : (
                <span role="alert" className="text-xs text-red-400">
                  {conversion.message}
                </span>
              )}
            </div>
          </div>
        </section>

        <section aria-labelledby="constants-heading" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 id="constants-heading" className="text-sm font-semibold">
              Physical Constants ({filteredConstants.length})
            </h3>
            <div className="relative flex w-full max-w-xs items-center">
              <LuSearch className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 opacity-50" aria-hidden />
              <input
                type="search"
                aria-label="Search constants"
                placeholder="Search constants (e.g. Planck, c, J / K)…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-full rounded-md border border-border bg-background py-1.5 pl-8 pr-3 text-xs outline-none focus:border-ring"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-1" role="group" aria-label="Constant category filter">
            {CONSTANT_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                aria-pressed={constCategory === cat.id}
                onClick={() => setConstCategory(cat.id)}
                className={`rounded-full border px-2.5 py-0.5 text-xs transition-colors ${
                  constCategory === cat.id ? 'border-[#06b6d4]/60 bg-muted font-medium' : 'border-border hover:bg-muted/50'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="overflow-hidden rounded-lg border border-border">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-border bg-muted/40 text-[11px] uppercase tracking-wider opacity-70">
                <tr>
                  <th className="px-3 py-2">Symbol</th>
                  <th className="px-3 py-2">Name</th>
                  <th className="px-3 py-2">SI Value</th>
                  <th className="px-3 py-2">Unit</th>
                  <th className="px-3 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {filteredConstants.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-6 text-center opacity-60">
                      No constants match "{query}".
                    </td>
                  </tr>
                ) : (
                  filteredConstants.map((entry) => {
                    const isCopied = copiedKey === entry.id;
                    return (
                      <tr key={entry.id} data-constant-id={entry.id} className="hover:bg-muted/20">
                        <td className="px-3 py-2 font-mono text-sm font-semibold text-[#06b6d4]">{entry.symbol}</td>
                        <td className="px-3 py-2 font-medium">{entry.name}</td>
                        <td className="px-3 py-2 font-mono">{entry.value}</td>
                        <td className="px-3 py-2 font-mono opacity-75">{entry.unit}</td>
                        <td className="px-3 py-2 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              aria-label={`Copy ${entry.name}`}
                              onClick={() => void copyText(entry.id, entry.expression)}
                              className="inline-flex items-center gap-1 rounded border border-border px-2 py-0.5 hover:bg-muted"
                            >
                              {isCopied ? <LuCheck className="h-3 w-3" aria-hidden /> : <LuCopy className="h-3 w-3" aria-hidden />}
                              <span>{isCopied ? 'Copied' : 'Copy'}</span>
                            </button>
                            <button
                              type="button"
                              aria-label={`Insert ${entry.name} into notebook`}
                              onClick={() => void insertIntoActiveNotebook(entry.expression)}
                              className="inline-flex items-center gap-1 rounded border border-border px-2 py-0.5 hover:bg-muted"
                            >
                              <LuPlus className="h-3 w-3" aria-hidden />
                              <span>Insert</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
