import type { ApiResult } from '../lib/server-api';

/** A failed call, rendered in place (the page still loads). */
export function Failed({ result }: { result: Extract<ApiResult<unknown>, { ok: false }> }) {
  return (
    <p role="alert" className="error">
      {result.message}
    </p>
  );
}

export const when = (iso: string | null) => (iso ? new Date(iso).toISOString().slice(0, 16).replace('T', ' ') : '—');

export const money = (cents: number, currency: string) => `${(cents / 100).toFixed(2)} ${currency.toUpperCase()}`;
