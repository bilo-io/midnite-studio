/** Pure ordinary least-squares curve fitting engine for plot cells (Phase 158 Theme D). */

export type DataPoint = readonly [x: number, y: number];

export type FitSuccess = {
  ok: true;
  kind: 'linear' | 'poly';
  degree: number;
  /** Polynomial coefficients in ascending power order: `c[0] + c[1]*x + c[2]*x^2 + ...`. */
  coefficients: number[];
  rSquared: number;
  equation: string;
  predict(x: number): number;
};

export type FitFailure = { ok: false; message: string };
export type FitResult = FitSuccess | FitFailure;

const SUPERSCRIPTS: Record<number, string> = { 2: '²', 3: '³', 4: '⁴', 5: '⁵' };

function finitePoints(points: readonly DataPoint[]): DataPoint[] {
  const out: DataPoint[] = [];
  for (const p of points) {
    if (Number.isFinite(p[0]) && Number.isFinite(p[1])) out.push(p);
  }
  return out;
}

function countDistinctX(points: readonly DataPoint[]): number {
  const seen = new Set<number>();
  for (const p of points) seen.add(p[0]);
  return seen.size;
}

function evalPoly(coefficients: readonly number[], x: number): number {
  let acc = 0;
  for (let i = coefficients.length - 1; i >= 0; i -= 1) {
    acc = acc * x + coefficients[i]!;
  }
  return acc;
}

function computeRSquared(points: readonly DataPoint[], predict: (x: number) => number): number {
  const n = points.length;
  let sumY = 0;
  for (const p of points) sumY += p[1];
  const meanY = sumY / n;
  let ssRes = 0;
  let ssTot = 0;
  for (const p of points) {
    const err = p[1] - predict(p[0]);
    ssRes += err * err;
    const dev = p[1] - meanY;
    ssTot += dev * dev;
  }
  if (ssTot === 0) return ssRes < 1e-12 ? 1 : 0;
  const r2 = 1 - ssRes / ssTot;
  if (!Number.isFinite(r2)) return 0;
  return Math.max(0, Math.min(1, r2));
}

function formatCoeff(value: number): string {
  const abs = Math.abs(value);
  if (abs === 0) return '0';
  if (abs >= 1e5 || (abs > 0 && abs < 1e-3)) return abs.toExponential(2);
  return Number(abs.toPrecision(4)).toString();
}

/** Formats coefficients `[c0, c1, ...]` as a readable descending-power equation string. */
export function formatEquation(coefficients: readonly number[]): string {
  const terms: string[] = [];
  for (let deg = coefficients.length - 1; deg >= 0; deg -= 1) {
    const c = coefficients[deg]!;
    if (Math.abs(c) < 1e-12) continue;
    const neg = c < 0;
    const abs = Math.abs(c);
    const num = deg === 0 || Math.abs(abs - 1) > 1e-12 ? formatCoeff(c) : '';
    const xPart = deg === 0 ? '' : deg === 1 ? 'x' : `x${SUPERSCRIPTS[deg] ?? `^${deg}`}`;
    const body = `${num}${xPart}`;
    if (terms.length === 0) {
      terms.push(neg ? `-${body}` : body);
    } else {
      terms.push(neg ? `- ${body}` : `+ ${body}`);
    }
  }
  return terms.length === 0 ? 'y = 0' : `y = ${terms.join(' ')}`;
}

/**
 * Solves `A x = b` via Gaussian elimination with partial pivoting.
 * Returns `null` if the matrix is singular or ill-conditioned.
 */
function solveLinearSystem(matrix: number[][], rhs: number[]): number[] | null {
  const n = rhs.length;
  const a = matrix.map((row) => row.slice());
  const b = rhs.slice();

  let maxEntry = 0;
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j < n; j += 1) {
      const v = Math.abs(a[i]![j]!);
      if (v > maxEntry) maxEntry = v;
    }
  }
  if (maxEntry === 0) return null;
  const tol = 1e-12 * maxEntry;

  for (let col = 0; col < n; col += 1) {
    let pivotRow = col;
    let pivotVal = Math.abs(a[col]![col]!);
    for (let row = col + 1; row < n; row += 1) {
      const candidate = Math.abs(a[row]![col]!);
      if (candidate > pivotVal) {
        pivotVal = candidate;
        pivotRow = row;
      }
    }
    if (pivotVal <= tol || !Number.isFinite(pivotVal)) return null;
    if (pivotRow !== col) {
      const tmpRow = a[col]!;
      a[col] = a[pivotRow]!;
      a[pivotRow] = tmpRow;
      const tmpB = b[col]!;
      b[col] = b[pivotRow]!;
      b[pivotRow] = tmpB;
    }
    const diag = a[col]![col]!;
    for (let row = col + 1; row < n; row += 1) {
      const factor = a[row]![col]! / diag;
      if (factor === 0) continue;
      for (let j = col; j < n; j += 1) {
        a[row]![j] = a[row]![j]! - factor * a[col]![j]!;
      }
      b[row] = b[row]! - factor * b[col]!;
    }
  }

  const sol = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i -= 1) {
    let sum = b[i]!;
    for (let j = i + 1; j < n; j += 1) {
      sum -= a[i]![j]! * sol[j]!;
    }
    const val = sum / a[i]![i]!;
    if (!Number.isFinite(val)) return null;
    sol[i] = val;
  }
  return sol;
}

/** Binomial coefficient C(n, k) for small n (<= 5). */
function binomial(n: number, k: number): number {
  if (k === 0 || k === n) return 1;
  let res = 1;
  for (let i = 1; i <= k; i += 1) {
    res = (res * (n - i + 1)) / i;
  }
  return res;
}

/** Fits `y = c0 + c1*x` via ordinary least squares. */
export function fitLinear(points: readonly DataPoint[]): FitResult {
  const pts = finitePoints(points);
  if (pts.length < 2) {
    return { ok: false, message: 'Need at least 2 finite points for a linear fit' };
  }
  const n = pts.length;
  let sumX = 0;
  let sumY = 0;
  for (const p of pts) {
    sumX += p[0];
    sumY += p[1];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;
  let sxx = 0;
  let sxy = 0;
  for (const p of pts) {
    const dx = p[0] - meanX;
    sxx += dx * dx;
    sxy += dx * (p[1] - meanY);
  }
  if (sxx === 0 || !Number.isFinite(sxx)) {
    return { ok: false, message: 'All x values are identical — linear fit is undefined' };
  }
  const slope = sxy / sxx;
  const intercept = meanY - slope * meanX;
  if (!Number.isFinite(slope) || !Number.isFinite(intercept)) {
    return { ok: false, message: 'Numerical overflow while computing linear fit' };
  }
  const coefficients = [intercept, slope];
  const predict = (x: number) => intercept + slope * x;
  const rSquared = computeRSquared(pts, predict);
  return {
    ok: true,
    kind: 'linear',
    degree: 1,
    coefficients,
    rSquared,
    equation: formatEquation(coefficients),
    predict,
  };
}

/** Fits a polynomial of degree 1–5 via centered/scaled OLS normal equations. */
export function fitPolynomial(points: readonly DataPoint[], degree: number): FitResult {
  if (!Number.isInteger(degree) || degree < 1 || degree > 5) {
    return { ok: false, message: 'Polynomial degree must be an integer between 1 and 5' };
  }
  if (degree === 1) {
    const linear = fitLinear(points);
    return linear.ok ? { ...linear, kind: 'poly', degree: 1 } : linear;
  }
  const pts = finitePoints(points);
  if (pts.length < degree + 1) {
    return { ok: false, message: `Need at least ${degree + 1} finite points for a degree-${degree} fit` };
  }
  if (countDistinctX(pts) < degree + 1) {
    return { ok: false, message: `Need at least ${degree + 1} distinct x values for a degree-${degree} fit` };
  }

  // Center and scale x to keep Vandermonde normal equations well-conditioned.
  let minX = pts[0]![0];
  let maxX = pts[0]![0];
  for (const p of pts) {
    if (p[0] < minX) minX = p[0];
    if (p[0] > maxX) maxX = p[0];
  }
  const center = (minX + maxX) / 2;
  const scale = (maxX - minX) / 2;
  if (!(scale > 0) || !Number.isFinite(scale)) {
    return { ok: false, message: 'Dataset x-span is degenerate — polynomial fit is undefined' };
  }

  const m = degree + 1;
  const powSums = new Array<number>(2 * degree + 1).fill(0);
  const rhs = new Array<number>(m).fill(0);
  for (const [x, y] of pts) {
    const u = (x - center) / scale;
    let p = 1;
    for (let k = 0; k <= 2 * degree; k += 1) {
      powSums[k] = powSums[k]! + p;
      if (k < m) rhs[k] = rhs[k]! + p * y;
      p *= u;
    }
  }

  const normal: number[][] = Array.from({ length: m }, (_, i) =>
    Array.from({ length: m }, (_, j) => powSums[i + j]!),
  );

  const scaledCoeffs = solveLinearSystem(normal, rhs);
  if (scaledCoeffs === null) {
    return { ok: false, message: 'Singular matrix — cannot fit polynomial to this dataset' };
  }

  // Expand sum_k a_k * ((x - center) / scale)^k into coefficients of x^j.
  const coefficients = new Array<number>(m).fill(0);
  for (let k = 0; k < m; k += 1) {
    const ak = scaledCoeffs[k]! / scale ** k;
    for (let j = 0; j <= k; j += 1) {
      coefficients[j] = coefficients[j]! + ak * binomial(k, j) * (-center) ** (k - j);
    }
  }
  if (coefficients.some((c) => !Number.isFinite(c))) {
    return { ok: false, message: 'Numerical overflow while computing polynomial fit' };
  }

  const predict = (x: number) => evalPoly(coefficients, x);
  const rSquared = computeRSquared(pts, predict);
  return {
    ok: true,
    kind: 'poly',
    degree,
    coefficients,
    rSquared,
    equation: formatEquation(coefficients),
    predict,
  };
}

/** Extracts `(xs[i], ys[i])` pairs for one series where both values are finite. */
export function seriesPoints(xs: readonly number[], ys: readonly number[]): DataPoint[] {
  const out: DataPoint[] = [];
  const len = Math.min(xs.length, ys.length);
  for (let i = 0; i < len; i += 1) {
    const x = xs[i]!;
    const y = ys[i]!;
    if (Number.isFinite(x) && Number.isFinite(y)) out.push([x, y]);
  }
  return out;
}
