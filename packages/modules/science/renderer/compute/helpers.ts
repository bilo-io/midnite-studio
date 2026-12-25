import type { MathJsInstance, MathNode } from 'mathjs';

/** Names of the built-in compute helpers seeded into every notebook scope. */
export const HELPER_NAMES: ReadonlySet<string> = new Set(['diff', 'simp', 'nint', 'nroot']);

export const DEFAULT_NINT_STEPS = 256;
export const MAX_NINT_STEPS = 4096;
export const DEFAULT_NROOT_TOL = 1e-8;
export const MAX_NROOT_ITERATIONS = 100;

type ParseFn = (expr: string) => MathNode;
type AssertAllowedFn = (node: MathNode) => void;
type NumericFn = (x: number) => unknown;

function assertFiniteNumber(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${label} must be a finite number`);
  }
  return value;
}

function assertCallable(fn: unknown, label: string): NumericFn {
  if (typeof fn !== 'function') {
    throw new Error(`${label} must be a function`);
  }
  return fn as NumericFn;
}

function evalFinite(fn: NumericFn, x: number, helper: string): number {
  const value = fn(x);
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${helper}: integrand or function returned a non-finite value at x = ${String(x)}`);
  }
  return value;
}

/**
 * Builds the pure symbolic & numerical helper functions seeded into each fresh compute scope
 * (Phase 158 Theme B). None of these touch JavaScript eval or mutate global mathjs state.
 */
export function createComputeHelpers(
  math: MathJsInstance,
  parse: ParseFn,
  assertAllowed: AssertAllowedFn,
): Record<string, (...args: unknown[]) => unknown> {
  function diff(expr: unknown, variable: unknown): MathNode {
    if (typeof expr !== 'string' && !(typeof expr === 'object' && expr !== null && 'isNode' in expr)) {
      throw new Error('diff: expression must be a string or math node');
    }
    if (typeof variable !== 'string' && !(typeof variable === 'object' && variable !== null && 'isNode' in variable)) {
      throw new Error('diff: variable must be a string or symbol');
    }
    const exprNode = typeof expr === 'string' ? parse(expr) : (expr as MathNode);
    assertAllowed(exprNode);
    const varNode = typeof variable === 'string' ? parse(variable) : (variable as MathNode);
    assertAllowed(varNode);
    return math.derivative(exprNode, varNode);
  }

  function simp(expr: unknown): MathNode {
    if (typeof expr !== 'string' && !(typeof expr === 'object' && expr !== null && 'isNode' in expr)) {
      throw new Error('simp: expression must be a string or math node');
    }
    const exprNode = typeof expr === 'string' ? parse(expr) : (expr as MathNode);
    assertAllowed(exprNode);
    return math.simplify(exprNode);
  }

  function nint(fnArg: unknown, aArg: unknown, bArg: unknown, nArg: unknown = DEFAULT_NINT_STEPS): number {
    const fn = assertCallable(fnArg, 'nint: fn');
    const a = assertFiniteNumber(aArg, 'nint: a');
    const b = assertFiniteNumber(bArg, 'nint: b');
    const rawN = assertFiniteNumber(nArg, 'nint: n');
    if (rawN < 2) {
      throw new Error('nint: n must be at least 2');
    }
    const clamped = Math.min(MAX_NINT_STEPS, Math.round(rawN));
    const n = clamped % 2 === 0 ? clamped : clamped + 1;
    if (a === b) return 0;

    const h = (b - a) / n;
    let sum = evalFinite(fn, a, 'nint') + evalFinite(fn, b, 'nint');
    for (let i = 1; i < n; i += 1) {
      const weight = i % 2 === 0 ? 2 : 4;
      sum += weight * evalFinite(fn, a + i * h, 'nint');
    }
    const result = (h / 3) * sum;
    if (!Number.isFinite(result)) {
      throw new Error('nint: integral did not produce a finite value');
    }
    return result;
  }

  function nroot(fnArg: unknown, x0Arg: unknown, tolArg: unknown = DEFAULT_NROOT_TOL): number {
    const fn = assertCallable(fnArg, 'nroot: fn');
    let x = assertFiniteNumber(x0Arg, 'nroot: x0');
    const tol = assertFiniteNumber(tolArg, 'nroot: tol');
    if (tol <= 0) {
      throw new Error('nroot: tol must be a positive finite number');
    }

    let lo: number | null = null;
    let hi: number | null = null;
    let fLo = 0;

    const updateBracket = (px: number, pfx: number) => {
      if (lo === null) {
        lo = px;
        fLo = pfx;
      } else if (hi === null && Math.sign(pfx) !== Math.sign(fLo)) {
        if (px < lo) {
          hi = lo;
          lo = px;
          fLo = pfx;
        } else {
          hi = px;
        }
      } else if (hi !== null) {
        if (px > lo && px < hi) {
          if (Math.sign(pfx) === Math.sign(fLo)) {
            lo = px;
            fLo = pfx;
          } else {
            hi = px;
          }
        }
      }
    };

    for (let iter = 0; iter < MAX_NROOT_ITERATIONS; iter += 1) {
      const fx = evalFinite(fn, x, 'nroot');
      if (Math.abs(fx) <= tol) {
        return x;
      }
      updateBracket(x, fx);

      const step = Math.max(1e-7, Math.abs(x) * 1e-7);
      let next: number | null = null;
      try {
        const fPlus = evalFinite(fn, x + step, 'nroot');
        const fMinus = evalFinite(fn, x - step, 'nroot');
        const df = (fPlus - fMinus) / (2 * step);
        if (Number.isFinite(df) && Math.abs(df) > 1e-12) {
          const candidate = x - fx / df;
          if (Number.isFinite(candidate)) {
            next = candidate;
          }
        }
      } catch {
        next = null;
      }

      if (lo !== null && hi !== null) {
        if (next === null || next <= lo || next >= hi) {
          next = (lo + hi) / 2;
        }
        if (Math.abs(hi - lo) <= tol) {
          return (lo + hi) / 2;
        }
      } else if (next === null) {
        // Probe symmetrically to establish a sign-change bracket when stuck at a flat spot.
        const delta = Math.max(1, Math.abs(x)) * 0.5 ** (iter % 10);
        const right = x + delta;
        const left = x - delta;
        const fRight = evalFinite(fn, right, 'nroot');
        updateBracket(right, fRight);
        if (hi === null) {
          const fLeft = evalFinite(fn, left, 'nroot');
          updateBracket(left, fLeft);
        }
        if (lo !== null && hi !== null) {
          next = (lo + hi) / 2;
        } else {
          next = Math.abs(fRight) < Math.abs(fx) ? right : left;
        }
      }

      if (Math.abs(next - x) <= tol && Math.abs(evalFinite(fn, next, 'nroot')) <= tol * 10) {
        return next;
      }
      x = next;
    }

    throw new Error(`nroot: did not converge within ${MAX_NROOT_ITERATIONS} iterations`);
  }

  return { diff, simp, nint, nroot };
}
