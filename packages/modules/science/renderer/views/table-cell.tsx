import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { LuChevronLeft, LuChevronRight, LuDownload, LuPlus, LuUpload } from 'react-icons/lu';

import { bridge, noBridge } from '@midnite/studio-frame';
import type { ScienceCell, ScienceTableCell, ScienceTableCellValue } from '@midnite/studio-shared';

import { coerceCellValue, computeNumericStats, parseTable, TABLE_MAX_COLUMNS, TABLE_MAX_ROWS, toCsv } from '../table/parse-table';

const PAGE_SIZE = 50;
const VAR_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

type ActiveCell = { row: number; col: number };

function formatStat(n: number): string {
  if (!Number.isFinite(n)) return '—';
  if (Number.isInteger(n)) return String(n);
  return Number(n.toPrecision(4)).toString();
}

function formatCellValue(v: ScienceTableCellValue | undefined): string {
  if (v === null || v === undefined) return '';
  return String(v);
}

/**
 * A data/table cell (Phase 158 Theme C): editable header + `varName` binding, CSV/TSV/JSON import,
 * inline editing with `Tab`/`Enter`/`Escape`, pagination (>50 rows), CSV export, and per-column summary stats.
 */
export function TableCellView({ cell, onChange }: { cell: ScienceTableCell; onChange: (cell: ScienceCell) => void }) {
  const [page, setPage] = useState(0);
  const [active, setActive] = useState<ActiveCell | null>(null);
  const [draftValue, setDraftValue] = useState('');
  const [varDraft, setVarDraft] = useState(cell.varName ?? '');
  const [varError, setVarError] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setVarDraft(cell.varName ?? '');
  }, [cell.varName]);

  useEffect(() => {
    if (active !== null) inputRef.current?.focus();
  }, [active]);

  const totalPages = Math.max(1, Math.ceil(cell.rows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const start = safePage * PAGE_SIZE;
  const end = Math.min(start + PAGE_SIZE, cell.rows.length);
  const visibleRows = cell.rows.slice(start, end);

  const stats = useMemo(
    () => cell.columns.map((_, c) => computeNumericStats(cell.rows.map((r) => r[c] ?? null))),
    [cell.columns, cell.rows],
  );

  const startEdit = (row: number, col: number) => {
    setActive({ row, col });
    setDraftValue(formatCellValue(cell.rows[row]?.[col]));
  };

  const commitCell = (row: number, col: number, raw: string) => {
    const nextValue = coerceCellValue(raw);
    const current = cell.rows[row]?.[col] ?? null;
    if (nextValue === current) return;
    const nextRows = cell.rows.map((r, ri) => {
      if (ri !== row) return r;
      const copy = [...r];
      while (copy.length < cell.columns.length) copy.push(null);
      copy[col] = nextValue;
      return copy;
    });
    onChange({ ...cell, rows: nextRows });
  };

  const handleCellKeyDown = (e: KeyboardEvent<HTMLInputElement>, row: number, col: number) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setActive(null);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      commitCell(row, col, draftValue);
      const nextRow = row + 1;
      if (nextRow < cell.rows.length) {
        setPage(Math.floor(nextRow / PAGE_SIZE));
        startEdit(nextRow, col);
      } else {
        setActive(null);
      }
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      commitCell(row, col, draftValue);
      const delta = e.shiftKey ? -1 : 1;
      let nextCol = col + delta;
      let nextRow = row;
      if (nextCol >= cell.columns.length) {
        nextCol = 0;
        nextRow += 1;
      } else if (nextCol < 0) {
        nextCol = cell.columns.length - 1;
        nextRow -= 1;
      }
      if (nextRow >= 0 && nextRow < cell.rows.length) {
        setPage(Math.floor(nextRow / PAGE_SIZE));
        startEdit(nextRow, nextCol);
      } else {
        setActive(null);
      }
    }
  };

  const commitVarName = () => {
    const trimmed = varDraft.trim();
    if (trimmed === '') {
      setVarError(null);
      if (cell.varName !== undefined) {
        const next = { ...cell };
        delete next.varName;
        onChange(next);
      }
      return;
    }
    if (!VAR_NAME_RE.test(trimmed) || trimmed.length > 40) {
      setVarError('Use letters, digits, or _ (starting with a letter or _).');
      return;
    }
    setVarError(null);
    if (trimmed !== cell.varName) onChange({ ...cell, varName: trimmed });
  };

  const renameColumn = (colIndex: number, raw: string) => {
    const nextName = raw.trim().slice(0, 60);
    if (nextName === '' || nextName === cell.columns[colIndex]) return;
    const nextColumns = cell.columns.map((c, i) => (i === colIndex ? nextName : c));
    onChange({ ...cell, columns: nextColumns });
  };

  const addRow = () => {
    if (cell.rows.length >= TABLE_MAX_ROWS) return;
    const nextRows: ScienceTableCellValue[][] = [...cell.rows, Array.from({ length: cell.columns.length }, () => null)];
    onChange({ ...cell, rows: nextRows });
    setPage(Math.floor((nextRows.length - 1) / PAGE_SIZE));
  };

  const addColumn = () => {
    if (cell.columns.length >= TABLE_MAX_COLUMNS) return;
    const nextCol = `col_${cell.columns.length + 1}`;
    const nextColumns = [...cell.columns, nextCol];
    const nextRows = cell.rows.map((r) => [...r, null]);
    onChange({ ...cell, columns: nextColumns, rows: nextRows });
  };

  const importFile = async () => {
    setImportError(null);
    const res = (await bridge()?.science?.importTable()) ?? noBridge();
    if (!res.ok) {
      setImportError(res.kind === 'error' ? res.message : 'Could not import the file.');
      return;
    }
    if ('cancelled' in res.value) return;
    const parsed = parseTable(res.value.text, res.value.format);
    if (!parsed.ok) {
      setImportError(parsed.message);
      return;
    }
    const baseName = res.value.name.replace(/\.(csv|tsv|json)$/i, '').slice(0, 120) || cell.name;
    setPage(0);
    setActive(null);
    onChange({
      ...cell,
      name: cell.name === 'Table' ? baseName : cell.name,
      columns: parsed.columns,
      rows: parsed.rows,
      sourceFile: res.value.name.slice(0, 260),
    });
  };

  const exportCsv = () => {
    const csv = toCsv(cell.columns, cell.rows);
    if (typeof URL.createObjectURL !== 'function') return;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${cell.name.replace(/[^a-zA-Z0-9._-]+/g, '_') || 'table'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-2 p-1" data-testid="table-cell">
      <header className="flex flex-wrap items-center gap-2 text-sm">
        <input
          aria-label="Table name"
          className="min-w-28 rounded border border-transparent bg-transparent px-1 font-semibold outline-none focus:border-border"
          value={cell.name}
          onChange={(e) => {
            const next = e.target.value.slice(0, 120);
            if (next.trim() !== '') onChange({ ...cell, name: next });
          }}
        />
        <label className="inline-flex items-center gap-1 rounded border border-border px-1.5 py-0.5 text-xs">
          <span className="opacity-60">as</span>
          <input
            aria-label="Table variable name"
            placeholder="varName"
            className="w-20 bg-transparent font-mono outline-none"
            value={varDraft}
            onChange={(e) => {
              setVarDraft(e.target.value);
              if (varError !== null) setVarError(null);
            }}
            onBlur={commitVarName}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
          />
        </label>
        {cell.sourceFile ? <span className="text-xs opacity-60">{cell.sourceFile}</span> : null}
        <span className="flex-1" />
        <button type="button" className="inline-flex items-center gap-1 text-xs underline" onClick={() => void importFile()}>
          <LuUpload aria-hidden /> Import CSV/JSON…
        </button>
        <button type="button" className="inline-flex items-center gap-1 text-xs underline" onClick={addRow} disabled={cell.rows.length >= TABLE_MAX_ROWS}>
          <LuPlus aria-hidden /> Add row
        </button>
        <button type="button" className="inline-flex items-center gap-1 text-xs underline" onClick={addColumn} disabled={cell.columns.length >= TABLE_MAX_COLUMNS}>
          <LuPlus aria-hidden /> Add column
        </button>
        <button type="button" className="inline-flex items-center gap-1 text-xs underline" onClick={exportCsv}>
          <LuDownload aria-hidden /> Export CSV
        </button>
      </header>
      {varError !== null ? (
        <p role="alert" className="text-xs text-red-400">
          {varError}
        </p>
      ) : null}
      {importError !== null ? (
        <p role="alert" className="text-xs text-red-400">
          {importError}
        </p>
      ) : null}
      <div className="overflow-x-auto rounded-md border border-border">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="bg-muted/40">
            <tr>
              <th className="w-10 border-b border-r border-border px-2 py-1 text-right font-normal opacity-50">#</th>
              {cell.columns.map((col, colIndex) => (
                <th key={`${colIndex}-${col}`} className="border-b border-r border-border px-2 py-1 font-medium last:border-r-0">
                  <input
                    aria-label={`Column ${colIndex + 1} name`}
                    className="w-full min-w-16 bg-transparent font-medium outline-none"
                    defaultValue={col}
                    onBlur={(e) => renameColumn(colIndex, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur();
                    }}
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visibleRows.length === 0 ? (
              <tr>
                <td colSpan={cell.columns.length + 1} className="px-2 py-3 text-center opacity-60">
                  No rows yet. Import a CSV/TSV/JSON file or click Add row.
                </td>
              </tr>
            ) : (
              visibleRows.map((row, localIdx) => {
                const rowIndex = start + localIdx;
                return (
                  <tr key={rowIndex} className="border-b border-border last:border-b-0">
                    <td className="border-r border-border px-2 py-1 text-right opacity-50">{rowIndex + 1}</td>
                    {cell.columns.map((_, colIndex) => {
                      const isEditing = active?.row === rowIndex && active?.col === colIndex;
                      const value = row[colIndex] ?? null;
                      return (
                        <td
                          key={colIndex}
                          className="border-r border-border p-0 last:border-r-0"
                          onClick={() => {
                            if (!isEditing) startEdit(rowIndex, colIndex);
                          }}
                        >
                          {isEditing ? (
                            <input
                              ref={inputRef}
                              aria-label={`Row ${rowIndex + 1} Column ${colIndex + 1}`}
                              className="w-full min-w-16 bg-background px-2 py-1 font-mono outline-none ring-1 ring-inset ring-ring"
                              value={draftValue}
                              onChange={(e) => setDraftValue(e.target.value)}
                              onBlur={() => {
                                commitCell(rowIndex, colIndex, draftValue);
                                setActive(null);
                              }}
                              onKeyDown={(e) => handleCellKeyDown(e, rowIndex, colIndex)}
                            />
                          ) : (
                            <button
                              type="button"
                              aria-label={`Row ${rowIndex + 1} Column ${colIndex + 1}`}
                              className={`block w-full min-w-16 px-2 py-1 text-left font-mono ${value === null ? 'opacity-30' : ''}`}
                              onFocus={() => startEdit(rowIndex, colIndex)}
                            >
                              {value === null ? 'null' : String(value)}
                            </button>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
          <tfoot className="bg-muted/20 text-[11px] opacity-80">
            <tr>
              <td className="border-r border-t border-border px-2 py-1 text-right font-medium">stats</td>
              {stats.map((s, colIndex) => (
                <td key={colIndex} className="border-r border-t border-border px-2 py-1 font-mono last:border-r-0" data-testid={`table-stat-${colIndex}`}>
                  {s === null
                    ? '—'
                    : `n=${s.n} mean=${formatStat(s.mean)} median=${formatStat(s.median)} std=${formatStat(s.std)} min=${formatStat(s.min)} max=${formatStat(s.max)}`}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
      {cell.rows.length > PAGE_SIZE ? (
        <div className="flex items-center justify-end gap-2 text-xs" data-testid="table-pagination">
          <span className="opacity-70">
            Showing {start + 1}–{end} of {cell.rows.length} rows
          </span>
          <button
            type="button"
            aria-label="Previous page"
            className="inline-flex items-center rounded border border-border px-1.5 py-0.5 disabled:opacity-40"
            disabled={safePage === 0}
            onClick={() => {
              setActive(null);
              setPage((p) => Math.max(0, p - 1));
            }}
          >
            <LuChevronLeft aria-hidden />
          </button>
          <span className="font-mono">
            {safePage + 1}/{totalPages}
          </span>
          <button
            type="button"
            aria-label="Next page"
            className="inline-flex items-center rounded border border-border px-1.5 py-0.5 disabled:opacity-40"
            disabled={safePage >= totalPages - 1}
            onClick={() => {
              setActive(null);
              setPage((p) => Math.min(totalPages - 1, p + 1));
            }}
          >
            <LuChevronRight aria-hidden />
          </button>
        </div>
      ) : null}
    </div>
  );
}
