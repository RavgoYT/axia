// ── Number parsing ──────────────────────────────────────────────────────────
export function num(v) {
  const n = parseFloat(v);
  return isFinite(n) ? n : null;
}

export function fmt(v, digits = 4) {
  if (v === null || v === undefined || !isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a !== 0 && (a < 1e-4 || a >= 1e6)) return v.toExponential(3);
  return parseFloat(v.toFixed(digits)).toString();
}

// ── Rounding to the uncertainty ──
// The lab rule: the uncertainty gets one significant figure (two when it
// starts with a 1, since rounding 0.14 to 0.1 throws away 40% of it), and
// the value is rounded to the same decimal place. "2213.5286 ± 185.7006"
// becomes "2210 ± 190". Very big or small numbers share one power of ten:
// "(1.23 ± 0.05)×10⁻⁶".
const SUP = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
const sup = (n) => String(n).split('').map(c => SUP[c] ?? c).join('');

function roundToErr(v, err) {
  if (!isFinite(v) || !isFinite(err) || err <= 0) return null;
  const e = Math.floor(Math.log10(err));
  const lead = Math.floor(err / 10 ** e + 1e-9);
  let place = e - (lead === 1 ? 1 : 0);          // power of ten of the last kept digit
  let er = Math.round(err / 10 ** place) * 10 ** place;
  // rounding can carry into a new leading 1 (0.96 → 1.0): keep two figures then
  if (lead !== 1 && er >= 10 ** (e + 1) * (1 - 1e-12)) {
    place = e;
    er = Math.round(err / 10 ** place) * 10 ** place;
  }
  return { v: Math.round(v / 10 ** place) * 10 ** place, err: er, place };
}

function fixedAt(x, place) {
  const s = x.toFixed(Math.max(0, -place));
  return /^-0(\.0*)?$/.test(s) ? s.slice(1) : s;   // no "-0"
}

/** "value ± err", both rounded to the uncertainty. Falls back to fmt when there's no error. */
export function fmtPM(v, err) {
  const r = roundToErr(v, err);
  if (!r) return err === null || err === undefined ? fmt(v) : `${fmt(v)} ± ${fmt(err)}`;
  const big = Math.max(Math.abs(r.v), r.err);
  const exp = big > 0 ? Math.floor(Math.log10(big)) : 0;
  if (exp >= 6 || exp <= -4) {
    const k = 10 ** exp, place = r.place - exp;
    return `(${fixedAt(r.v / k, place)} ± ${fixedAt(r.err / k, place)})×10${sup(exp)}`;
  }
  return `${fixedAt(r.v, r.place)} ± ${fixedAt(r.err, r.place)}`;
}

/** Just the value, rounded the same way (for equations). */
export function fmtVal(v, err) {
  const r = roundToErr(v, err);
  if (!r) return fmt(v);
  const exp = Math.abs(r.v) > 0 ? Math.floor(Math.log10(Math.abs(r.v))) : 0;
  if (exp >= 6 || exp <= -4) return fixedAt(r.v / 10 ** exp, r.place - exp) + '×10' + sup(exp);
  return fixedAt(r.v, r.place);
}

export function formatImportValue(v) {
  if (!v && v !== 0) return '';
  const n = parseFloat(v);
  if (isNaN(n)) return String(v);
  if (n === 0) return '0';
  const a = Math.abs(n);
  if (a < 1e-4 || a >= 1e5) return n.toExponential(4);
  return n.toString();
}

// ── Tick formatter ───────────────────────────────────────────────────────────
export function tickFormatter(value) {
  if (value === 0) return '0';
  const abs = Math.abs(value);
  if (abs < 1e-3 || abs >= 1e5) return value.toExponential(2);
  return parseFloat(value.toPrecision(6)).toString();
}

// Units that read as a PREFIX by convention (currencies: "$40", not "40 $").
// Everything else suffixes with a thin space: "12 mo", "3 kg", "80 °C".
const PREFIX_UNITS = new Set(['$', 'US$', 'C$', 'A$', 'NZ$', 'HK$', '€', '£', '¥', '₹', '₩', '₽', '₪', '฿', 'R$']);

/**
 * makeTickFormatter — a Chart.js ticks.callback that optionally bakes the
 * axis unit into every tick label. This is what turns "40 / 80 / 120" into
 * "$40 / $80 / $120" or "40 mo / 80 mo" so a reader never has to hunt the
 * axis title for the unit.
 * @param {string} unit    the axis unit text ('' disables)
 * @param {boolean} enabled the per-axis "unit on ticks" toggle
 */
export function makeTickFormatter(unit, enabled) {
  const u = String(unit || '').trim();
  if (!enabled || !u) return tickFormatter;
  const prefix = PREFIX_UNITS.has(u);
  return (value) => {
    const base = tickFormatter(value);
    return prefix ? `${u}${base}` : `${base}\u2009${u}`;
  };
}

// ── Color helpers ────────────────────────────────────────────────────────────
export function hexToRgba(hex, alpha) {
  hex = hex.replace('#', '');
  if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
  const r = parseInt(hex.slice(0,2), 16);
  const g = parseInt(hex.slice(2,4), 16);
  const b = parseInt(hex.slice(4,6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

// contrastOn — pick a dark or light ink for legible drawing ON TOP of a given
// fill color, via WCAG relative luminance. Used for error-bar whiskers on
// bars: each bar in a group can be a different shade, so the ink has to be
// computed per bar rather than once for the whole dataset.
function relLuminance(hex) {
  const h = String(hex || '').replace('#', '');
  const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
  if (full.length !== 6) return 1; // unknown input — assume light, pick dark ink
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const [r, g, b] = [0, 2, 4].map(i => lin(parseInt(full.slice(i, i + 2), 16) / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrastOn(hex, fallback) {
  if (!hex || typeof hex !== 'string' || hex[0] !== '#') return fallback || '#40403e';
  return relLuminance(hex) > 0.45 ? 'rgba(0,0,0,0.62)' : 'rgba(255,255,255,0.88)';
}

// ── Linear fit (WLS / OLS) ───────────────────────────────────────────────────
export function linFit(rows) {
  const pts = rows
    .map(r => ({ x: num(r.x), y: num(r.y), xerr: num(r.xerr), yerr: num(r.yerr), label: r.label || '' }))
    .filter(p => p.x !== null && p.y !== null);
  const n = pts.length;
  if (n < 2) return { pts, n, valid: false };

  const weights = pts.map(p =>
    (p.yerr !== null && p.yerr > 0) ? 1 / (p.yerr * p.yerr) : 1
  );
  const weighted = pts.some((p) => p.yerr !== null && p.yerr > 0);

  const S   = weights.reduce((a, w)    => a + w, 0);
  const Sx  = weights.reduce((a, w, i) => a + w * pts[i].x, 0);
  const Sy  = weights.reduce((a, w, i) => a + w * pts[i].y, 0);
  const Sxx = weights.reduce((a, w, i) => a + w * pts[i].x * pts[i].x, 0);
  const Sxy = weights.reduce((a, w, i) => a + w * pts[i].x * pts[i].y, 0);

  const denom = S * Sxx - Sx * Sx;
  if (denom === 0) return { pts, n, valid: false };

  const slope     = (S * Sxy - Sx * Sy)   / denom;
  const intercept = (Sxx * Sy - Sx * Sxy) / denom;

  let ssRes = 0, ssTot = 0;
  const meanY = pts.reduce((a, p) => a + p.y, 0) / n;
  pts.forEach(p => {
    ssRes += (p.y - (slope * p.x + intercept)) ** 2;
    ssTot += (p.y - meanY) ** 2;
  });
  const r2 = ssTot === 0 ? 1 : 1 - ssRes / ssTot;

  let slopeErr = null, interceptErr = null;
  if (weighted) {
    slopeErr     = Math.sqrt(S   / denom);
    interceptErr = Math.sqrt(Sxx / denom);
  } else if (n > 2) {
    const se2    = ssRes / (n - 2);
    slopeErr     = Math.sqrt(se2 * S   / denom);
    interceptErr = Math.sqrt(se2 * Sxx / denom);
  }

  return { pts, n, valid: true, slope, intercept, r2, slopeErr, interceptErr, weighted };
}

// ── Small matrix helpers (for polynomial normal equations) ──────────────────
// Solve A·x = b via Gaussian elimination with partial pivoting.
// A is a square matrix (array of arrays), b is a vector. Returns null if singular.
function solveLinearSystem(A, b) {
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(M[row][col]) > Math.abs(M[pivot][col])) pivot = row;
    }
    if (Math.abs(M[pivot][col]) < 1e-12) return null;
    if (pivot !== col) [M[col], M[pivot]] = [M[pivot], M[col]];

    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = M[row][col] / M[col][col];
      for (let c = col; c <= n; c++) M[row][c] -= factor * M[col][c];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

// Invert a square matrix via Gauss-Jordan. Returns null if singular.
function invertMatrix(A) {
  const n = A.length;
  const M = A.map((row, i) => [
    ...row,
    ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
  ]);

  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(M[row][col]) > Math.abs(M[pivot][col])) pivot = row;
    }
    if (Math.abs(M[pivot][col]) < 1e-12) return null;
    if (pivot !== col) [M[col], M[pivot]] = [M[pivot], M[col]];

    const pivotVal = M[col][col];
    for (let c = 0; c < 2 * n; c++) M[col][c] /= pivotVal;

    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = M[row][col];
      for (let c = 0; c < 2 * n; c++) M[row][c] -= factor * M[col][c];
    }
  }
  return M.map(row => row.slice(n));
}

// ── Polynomial fit (degree >= 1) via weighted least squares ────────────────
// Model: y = c0 + c1*x + c2*x^2 + ... + cDeg*x^deg
// Returns params ordered [c0, c1, ..., cDeg] (constant term first).
export function polyFit(rows, degree) {
  const pts = rows
    .map(r => ({ x: num(r.x), y: num(r.y), xerr: num(r.xerr), yerr: num(r.yerr), label: r.label || '' }))
    .filter(p => p.x !== null && p.y !== null);
  const n = pts.length;
  const p = degree + 1;
  if (n < p + 1) return { pts, n, valid: false };

  const weights = pts.map(pt => (pt.yerr !== null && pt.yerr > 0) ? 1 / (pt.yerr * pt.yerr) : 1);
  const weighted = pts.some(pt => pt.yerr !== null && pt.yerr > 0);

  // Normal equations: (X^T W X) c = X^T W y
  const XtWX = Array.from({ length: p }, () => new Array(p).fill(0));
  const XtWy = new Array(p).fill(0);
  for (let i = 0; i < n; i++) {
    const w = weights[i];
    const x = pts[i].x, y = pts[i].y;
    const powers = new Array(2 * degree + 1);
    powers[0] = 1;
    for (let k = 1; k < powers.length; k++) powers[k] = powers[k - 1] * x;
    for (let a = 0; a < p; a++) {
      XtWy[a] += w * powers[a] * y;
      for (let b = 0; b < p; b++) {
        XtWX[a][b] += w * powers[a + b];
      }
    }
  }

  const params = solveLinearSystem(XtWX, XtWy);
  if (!params) return { pts, n, valid: false };

  const predict = (x) => params.reduce((acc, c, i) => acc + c * Math.pow(x, i), 0);

  let ssRes = 0, ssTot = 0, chi2 = 0;
  const meanY = pts.reduce((a, pt) => a + pt.y, 0) / n;
  let anyErr = false;
  pts.forEach((pt, i) => {
    const resid = pt.y - predict(pt.x);
    ssRes += resid * resid;
    ssTot += (pt.y - meanY) ** 2;
    if (pt.yerr !== null && pt.yerr > 0) {
      chi2 += (resid / pt.yerr) ** 2;
      anyErr = true;
    }
  });
  const r2 = ssTot === 0 ? 1 : 1 - ssRes / ssTot;
  const dof = n - p;
  const redChi2 = (anyErr && dof > 0) ? chi2 / dof : null;

  // Parameter uncertainties from covariance matrix (XtWX)^-1, scaled by
  // the residual variance for unweighted fits.
  let paramErrs = new Array(p).fill(null);
  const cov = invertMatrix(XtWX);
  if (cov) {
    let scale = 1;
    if (!weighted && dof > 0) scale = ssRes / dof;
    paramErrs = cov.map((row, i) => Math.sqrt(Math.max(0, row[i] * scale)));
  }

  return {
    pts, n, valid: true, params, paramErrs, r2,
    chi2: anyErr ? chi2 : null, redChi2, weighted, predict, degree,
  };
}

// ── Power law fit: y = a * x^b  (linearized via ln y = ln a + b ln x) ──────
export function powerFit(rows) {
  const pts = rows
    .map(r => ({ x: num(r.x), y: num(r.y), xerr: num(r.xerr), yerr: num(r.yerr), label: r.label || '' }))
    .filter(p => p.x !== null && p.y !== null && p.x > 0 && p.y > 0);
  const n = pts.length;
  if (n < 2) return { pts, n, valid: false, requiresPositive: true };

  // Fit ln(y) = ln(a) + b*ln(x), unweighted (errors don't transform simply)
  const lnRows = pts.map(p => ({ x: Math.log(p.x), y: Math.log(p.y), xerr: '', yerr: '' }));
  const lin = linFit(lnRows);
  if (!lin.valid) return { pts, n, valid: false, requiresPositive: true };

  const b = lin.slope;
  const a = Math.exp(lin.intercept);
  const aErr = lin.interceptErr !== null ? a * lin.interceptErr : null;
  const bErr = lin.slopeErr;

  const predict = (x) => a * Math.pow(x, b);

  let ssRes = 0, ssTot = 0, chi2 = 0, anyErr = false;
  const meanY = pts.reduce((acc, p) => acc + p.y, 0) / n;
  pts.forEach(p => {
    const resid = p.y - predict(p.x);
    ssRes += resid * resid;
    ssTot += (p.y - meanY) ** 2;
    if (p.yerr !== null && p.yerr > 0) { chi2 += (resid / p.yerr) ** 2; anyErr = true; }
  });
  const r2 = ssTot === 0 ? 1 : 1 - ssRes / ssTot;
  const dof = n - 2;
  const redChi2 = (anyErr && dof > 0) ? chi2 / dof : null;

  return {
    pts, n, valid: true,
    params: [a, b], paramErrs: [aErr, bErr],
    r2, chi2: anyErr ? chi2 : null, redChi2,
    weighted: false, predict, requiresPositive: true,
  };
}

// ── Exponential fit: y = a * e^(b*x)  (linearized via ln y = ln a + b x) ───
export function expFit(rows) {
  const pts = rows
    .map(r => ({ x: num(r.x), y: num(r.y), xerr: num(r.xerr), yerr: num(r.yerr), label: r.label || '' }))
    .filter(p => p.x !== null && p.y !== null && p.y > 0);
  const n = pts.length;
  if (n < 2) return { pts, n, valid: false, requiresPositiveY: true };

  const lnRows = pts.map(p => ({ x: p.x, y: Math.log(p.y), xerr: '', yerr: '' }));
  const lin = linFit(lnRows);
  if (!lin.valid) return { pts, n, valid: false, requiresPositiveY: true };

  const b = lin.slope;
  const a = Math.exp(lin.intercept);
  const aErr = lin.interceptErr !== null ? a * lin.interceptErr : null;
  const bErr = lin.slopeErr;

  const predict = (x) => a * Math.exp(b * x);

  let ssRes = 0, ssTot = 0, chi2 = 0, anyErr = false;
  const meanY = pts.reduce((acc, p) => acc + p.y, 0) / n;
  pts.forEach(p => {
    const resid = p.y - predict(p.x);
    ssRes += resid * resid;
    ssTot += (p.y - meanY) ** 2;
    if (p.yerr !== null && p.yerr > 0) { chi2 += (resid / p.yerr) ** 2; anyErr = true; }
  });
  const r2 = ssTot === 0 ? 1 : 1 - ssRes / ssTot;
  const dof = n - 2;
  const redChi2 = (anyErr && dof > 0) ? chi2 / dof : null;

  return {
    pts, n, valid: true,
    params: [a, b], paramErrs: [aErr, bErr],
    r2, chi2: anyErr ? chi2 : null, redChi2,
    weighted: false, predict, requiresPositiveY: true,
  };
}

// ── Fit type registry ───────────────────────────────────────────────────────
export const FIT_TYPES = [
  { value: 'none',        label: 'None' },
  { value: 'linear',      label: 'Linear' },
  { value: 'quadratic',   label: 'Quadratic' },
  { value: 'cubic',       label: 'Cubic' },
  { value: 'power',       label: 'Power (y = a·xᵇ)' },
  { value: 'exponential', label: 'Exponential (y = a·eᵇˣ)' },
  { value: 'inverse',     label: 'Inverse (y = a/x + b)' },
];

// ── Unified fit dispatcher ──────────────────────────────────────────────────
// Returns a normalized result regardless of fit type:
//   { pts, n, valid, type, params, paramErrs, paramNames, r2, chi2, redChi2,
//     weighted, predict, equation(xLabel, yLabel) }
export function computeFit(rows, fitType) {
  const type = fitType || 'linear';

  if (type === 'none') {
    const pts = rows
      .map(r => ({ x: num(r.x), y: num(r.y), xerr: num(r.xerr), yerr: num(r.yerr), label: r.label || '' }))
      .filter(p => p.x !== null && p.y !== null);
    return { pts, n: pts.length, valid: false, type };
  }

  if (type === 'linear') {
    const fit = linFit(rows);
    return {
      ...fit, type,
      params: fit.valid ? [fit.intercept, fit.slope] : null,
      paramErrs: fit.valid ? [fit.interceptErr, fit.slopeErr] : null,
      paramNames: ['intercept', 'slope'],
      chi2: null, redChi2: null,
      predict: fit.valid ? (x => fit.slope * x + fit.intercept) : null,
      equation: (xL, yL) => fit.valid
        ? `${yL || 'y'} = (${fmtVal(fit.slope, fit.slopeErr)})·${xL || 'x'} + (${fmtVal(fit.intercept, fit.interceptErr)})`
        : '',
    };
  }

  if (type === 'quadratic' || type === 'cubic') {
    const degree = type === 'quadratic' ? 2 : 3;
    const fit = polyFit(rows, degree);
    const names = ['intercept', 'x¹ coeff', 'x² coeff', 'x³ coeff'].slice(0, degree + 1);
    return {
      ...fit, type,
      paramNames: names,
      slope: fit.valid ? fit.params[1] : null,
      intercept: fit.valid ? fit.params[0] : null,
      slopeErr: fit.valid ? fit.paramErrs[1] : null,
      interceptErr: fit.valid ? fit.paramErrs[0] : null,
      equation: (xL, yL) => {
        if (!fit.valid) return '';
        const x = xL || 'x';
        const terms = fit.params.map((c, i) => {
          const cs = fmtVal(c, fit.paramErrs?.[i]);
          if (i === 0) return `(${cs})`;
          if (i === 1) return `(${cs})·${x}`;
          return `(${cs})·${x}^${i}`;
        });
        return `${yL || 'y'} = ${terms.reverse().join(' + ')}`;
      },
    };
  }

  if (type === 'power') {
    const fit = powerFit(rows);
    return {
      ...fit, type,
      paramNames: ['a', 'b'],
      equation: (xL, yL) => fit.valid
        ? `${yL || 'y'} = (${fmtVal(fit.params[0], fit.paramErrs?.[0])})·${xL || 'x'}^(${fmtVal(fit.params[1], fit.paramErrs?.[1])})`
        : '',
    };
  }

  if (type === 'exponential') {
    const fit = expFit(rows);
    return {
      ...fit, type,
      paramNames: ['a', 'b'],
      equation: (xL, yL) => fit.valid
        ? `${yL || 'y'} = (${fmtVal(fit.params[0], fit.paramErrs?.[0])})·e^((${fmtVal(fit.params[1], fit.paramErrs?.[1])})·${xL || 'x'})`
        : '',
    };
  }

  if (type === 'inverse') {
    // y = a/x + b is a straight line in u = 1/x, so this is the linear fit
    // (same y-error weighting, same parameter errors) run on 1/x: a is the
    // slope and b the intercept there. x = 0 has no 1/x, so any point at
    // x = 0 makes the fit invalid rather than being silently dropped.
    const pts = rows
      .map(r => ({ x: num(r.x), y: num(r.y), xerr: num(r.xerr), yerr: num(r.yerr), label: r.label || '' }))
      .filter(p => p.x !== null && p.y !== null);
    const n = pts.length;
    if (pts.some(p => p.x === 0)) return { pts, n, valid: false, type, requiresNonZeroX: true };
    const fit = linFit(rows
      .filter(r => num(r.x) !== null && num(r.y) !== null)
      .map(r => ({ ...r, x: 1 / num(r.x), xerr: '' })));
    if (!fit.valid) return { pts, n, valid: false, type };

    // Lots of 1/x laws have no offset (rate = T/N, I = V/R, P = k/V). When b
    // comes out as zero within twice its own uncertainty, the data can't tell
    // b from 0, so the simpler y = a/x is the honest fit and is used instead
    // (the card says so). Needs at least 3 points for b to have an error.
    const bErr = fit.interceptErr;
    if (n >= 3 && bErr !== null && isFinite(bErr) && bErr > 0 && Math.abs(fit.intercept) < 2 * bErr) {
      const P = pts.map(p => ({ u: 1 / p.x, y: p.y, w: p.yerr !== null && p.yerr > 0 ? 1 / (p.yerr * p.yerr) : 1 }));
      const Suu = P.reduce((s, p) => s + p.w * p.u * p.u, 0);
      const a0 = P.reduce((s, p) => s + p.w * p.u * p.y, 0) / Suu;
      const ssRes = P.reduce((s, p) => s + (p.y - a0 * p.u) ** 2, 0);
      const meanY = P.reduce((s, p) => s + p.y, 0) / n;
      const ssTot = P.reduce((s, p) => s + (p.y - meanY) ** 2, 0);
      const aErr = fit.weighted ? Math.sqrt(1 / Suu) : Math.sqrt(ssRes / (n - 1) / Suu);
      return {
        pts, n, valid: true, type,
        params: [a0], paramErrs: [aErr], paramNames: ['a'],
        r2: ssTot === 0 ? 1 : 1 - ssRes / ssTot,
        chi2: null, redChi2: null, weighted: fit.weighted,
        predict: (x) => a0 / x,
        requiresPositive: pts.every(p => p.x > 0) || undefined,
        requiresNegative: pts.every(p => p.x < 0) || undefined,
        breakAt: 0,
        note: `b came out as ${fmtPM(fit.intercept, bErr)}, zero within its error, so this is y = a/x`,
        equation: (xL, yL) => `${yL || 'y'} = (${fmtVal(a0, aErr)}) / ${xL || 'x'}`,
      };
    }

    const a = fit.slope, b = fit.intercept;
    return {
      pts, n, valid: true, type,
      params: [a, b],
      paramErrs: [fit.slopeErr, fit.interceptErr],
      paramNames: ['a', 'b'],
      r2: fit.r2,               // same residuals either way, so r² carries over
      chi2: null, redChi2: null,
      weighted: fit.weighted,
      predict: (x) => a / x + b,
      // the curve has a pole at x = 0: keep it on the data's side, and
      // break the line there if the data spans both sides
      requiresPositive: pts.every(p => p.x > 0) || undefined,
      requiresNegative: pts.every(p => p.x < 0) || undefined,
      breakAt: 0,
      equation: (xL, yL) => `${yL || 'y'} = (${fmtVal(a, fit.slopeErr)}) / ${xL || 'x'} + (${fmtVal(b, fit.interceptErr)})`,
    };
  }

  // Fallback
  return { pts: [], n: 0, valid: false, type };
}

// ── Descriptive statistics ───────────────────────────────────────────────────
function describeColumn(values) {
  const n = values.length;
  if (n === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mean = values.reduce((a, v) => a + v, 0) / n;
  const mid = Math.floor(n / 2);
  const median = n % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  const variance = n > 1 ? values.reduce((a, v) => a + (v - mean) ** 2, 0) / (n - 1) : 0;
  const std = Math.sqrt(variance);
  const sem = n > 0 ? std / Math.sqrt(n) : null;
  return {
    n, mean, median, std, sem,
    min: sorted[0], max: sorted[n - 1],
  };
}

// Returns { n, x: {...}, y: {...} } or null if no valid points.
export function describeSeries(rows) {
  const pts = rows
    .map(r => ({ x: num(r.x), y: num(r.y), label: r.label || '' }))
    .filter(p => p.x !== null && p.y !== null);
  if (pts.length === 0) return null;
  return {
    n: pts.length,
    x: describeColumn(pts.map(p => p.x)),
    y: describeColumn(pts.map(p => p.y)),
  };
}

// ── Parse pasted / CSV text ──────────────────────────────────────────────────
// ── XY import (files AND paste share this) ──────────────────────────────────
// Understands three shapes, in priority order:
//   1. HEADER ROW — column names are matched case/space/punctuation-
//      insensitively against the aliases below, so "X, X-err, Y, Y-err,
//      Label" or "time, value, name" both map correctly, in ANY column
//      order. This is the contract the import dialog documents.
//   2. POSITIONAL — no header: a leading run of numbers maps by count
//      (2 → x,y · 3 → x,y,±y · 4 → x,±x,y,±y), and one trailing TEXT cell
//      is taken as the point label ("1961, 4.7, Berlin Crisis").
//   3. NUMBER STREAM — a single line of raw numbers chunks by 2/3/4 exactly
//      as before (kept for quick "1 2 3 4 5 6" pastes).
const HEADER_ALIASES = {
  x:     ['x', 'xval', 'xvalue', 'time', 't', 'independent'],
  xerr:  ['xerr', 'xerror', 'dx', 'errx', 'xuncertainty', 'xunc', 'xe'],
  y:     ['y', 'yval', 'yvalue', 'value', 'val', 'dependent'],
  yerr:  ['yerr', 'yerror', 'dy', 'erry', 'err', 'error', 'uncertainty', 'unc', 'sigma', 'ye'],
  label: ['label', 'labels', 'name', 'names', 'point', 'tag', 'id', 'category', 'note'],
};
const normHeader = (s) => String(s ?? '').toLowerCase().replace(/[^a-z]/g, '');
const isNumCell  = (s) => {
  const t = String(s ?? '').trim();
  return t !== '' && isFinite(parseFloat(t)) && /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(t);
};

/** Try to map a header row to { colIndex → field }. Returns null if the row
 *  doesn't look like a header (needs at least x and y matches). */
function matchHeaderRow(cells) {
  const map = {};
  const taken = new Set();
  cells.forEach((cell, i) => {
    const n = normHeader(cell);
    if (!n) return;
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
      if (!taken.has(field) && aliases.includes(n)) { map[i] = field; taken.add(field); return; }
    }
  });
  return (taken.has('x') && taken.has('y')) ? map : null;
}

/**
 * parseXYImportRows — rows of cells → row objects {x, xerr, y, yerr, label}.
 * @param {Array<Array<string>>} rawRows  e.g. Papa.parse(file).data
 */
export function parseXYImportRows(rawRows) {
  const rows = [];
  if (!rawRows || !rawRows.length) return rows;

  // Locate the first row with any content; test it as a header.
  let start = 0;
  while (start < rawRows.length && (rawRows[start] || []).every(c => String(c ?? '').trim() === '')) start++;
  const headerMap = start < rawRows.length ? matchHeaderRow(rawRows[start]) : null;

  const pushRow = (r) => {
    if (r.x === '' || r.y === '') return; // x and y are mandatory
    rows.push({
      x: formatImportValue(r.x), xerr: formatImportValue(r.xerr),
      y: formatImportValue(r.y), yerr: formatImportValue(r.yerr),
      label: String(r.label ?? '').trim(),
    });
  };

  if (headerMap) {
    for (let i = start + 1; i < rawRows.length; i++) {
      const cells = rawRows[i] || [];
      const r = { x: '', xerr: '', y: '', yerr: '', label: '' };
      Object.entries(headerMap).forEach(([idx, field]) => {
        const v = String(cells[idx] ?? '').trim();
        if (field === 'label') r.label = v;
        else if (isNumCell(v)) r[field] = v;
      });
      pushRow(r);
    }
    return rows;
  }

  // Positional: numeric prefix + optional trailing text label.
  rawRows.forEach((cellsRaw, i) => {
    if (i < start) return;
    const cells = (cellsRaw || []).map(c => String(c ?? '').trim()).filter((c, ci, arr) =>
      // keep interior empties (they carry position) but drop pure-trailing ones
      !(c === '' && ci === arr.length - 1));
    if (!cells.length) return;
    const numeric = [];
    let k = 0;
    while (k < cells.length && (isNumCell(cells[k]) || cells[k] === '')) {
      numeric.push(cells[k] === '' ? '' : cells[k]); k++;
    }
    const rest = cells.slice(k).filter(c => c !== '');
    const label = rest.length ? rest.join(' ') : '';
    const nums = numeric.filter(c => c !== '');
    if (nums.length < 2) return; // header/junk row
    const r = { x: '', xerr: '', y: '', yerr: '', label };
    if (nums.length === 2)      { r.x = nums[0]; r.y = nums[1]; }
    else if (nums.length === 3) { r.x = nums[0]; r.y = nums[1]; r.yerr = nums[2]; }
    else                        { r.x = nums[0]; r.xerr = nums[1]; r.y = nums[2]; r.yerr = nums[3]; }
    pushRow(r);
  });
  return rows;
}

export function parseImportText(text) {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) return [];
  const lines = trimmed.split(/[\r\n]+/);

  if (lines.length > 1 || /[\t,;]/.test(trimmed)) {
    // Delimited text — tab (Excel/Sheets), comma, or semicolon. Quotes are
    // stripped from cell edges; full CSV quoting goes through the file path
    // (Papa) where it's handled properly.
    const rawRows = lines.map(l =>
      l.split(/\t|,|;/).map(c => c.trim().replace(/^"(.*)"$/, '$1'))
    );
    return parseXYImportRows(rawRows);
  }

  // Single undelimited line: chunk the number stream (legacy quick-paste).
  const nums = trimmed.match(/-?\d*\.?\d+(?:[eE][-+]?\d+)?/g) || [];
  let colCount = 2;
  if (nums.length % 4 === 0) colCount = 4;
  else if (nums.length % 3 === 0) colCount = 3;
  const rows = [];
  for (let i = 0; i + colCount <= nums.length; i += colCount) {
    let x = nums[i], xerr = '', y = nums[i + 1], yerr = '';
    if (colCount === 3) yerr = nums[i + 2];
    if (colCount === 4) { xerr = nums[i + 1]; y = nums[i + 2]; yerr = nums[i + 3]; }
    rows.push({ x: formatImportValue(x), xerr: formatImportValue(xerr), y: formatImportValue(y), yerr: formatImportValue(yerr), label: '' });
  }
  return rows;
}

// ── Point label plugin — draws each point's optional name near the marker.
// Placement is computed by the greedy collision engine in labelLayout.js so
// labels dodge (a) each other ACROSS series, (b) every point marker, and
// (c) the connecting line paths — real collision avoidance, replacing the
// old alternating above/below index-parity heuristic (roadmap item 5). ──────
import { placeLabels } from './labelLayout';

// Above this many labels the O(n²) placement pass gets slow enough to freeze
// the page, so labels stay off no matter what the toggle says.
export const POINT_LABEL_CAP = 300;

export const pointLabelPlugin = {
  id: 'pointLabels',
  // Opt-in: ChartPanel passes options.plugins.pointLabels.enabled.
  afterDatasetsDraw(chart, _args, opts) {
    if (!opts?.enabled) return;
    const { ctx, scales, chartArea } = chart;
    if (!scales.x || !scales.y) return;

    const FONT = opts.color ? "500 11px 'Inter', sans-serif" : "500 10px 'Inter', sans-serif";
    ctx.save();
    ctx.font = FONT;

    // Pass 1 — gather every obstacle in pixel space first, so each label is
    // laid out against the FULL scene (labels on series B must dodge series
    // A's line, not just their own).
    const items = [];      // labels to place: {x, y, text, w, h, color}
    const points = [];     // all visible markers: {x, y, r}
    const segments = [];   // connecting-line segments: [x1,y1,x2,y2]

    chart.data.datasets.forEach((ds, di) => {
      const meta = chart.getDatasetMeta(di);
      if (!meta.visible) return;

      if (ds.type === 'line' && !ds._isFit) {
        // Raw connecting lines are obstacles. Fit curves (dashed overlays)
        // are intentionally NOT — labels sitting on a faint dashed fit are
        // fine, and treating 60-sample curves as obstacles would forbid too
        // much space.
        const pts = ds.data
          .map(p => [scales.x.getPixelForValue(p.x), scales.y.getPixelForValue(p.y)])
          .filter(p => isFinite(p[0]) && isFinite(p[1]));
        for (let i = 1; i < pts.length; i++) {
          segments.push([pts[i-1][0], pts[i-1][1], pts[i][0], pts[i][1]]);
        }
      }

      if (ds.type !== 'scatter') return;
      ds.data.forEach((pt, i) => {
        const px = scales.x.getPixelForValue(pt.x);
        const py = scales.y.getPixelForValue(pt.y);
        if (!isFinite(px) || !isFinite(py)) return;
        points.push({ x: px, y: py, r: Math.max(6, (ds.pointRadius || 0) + 2) });
        const label = ds._labels?.[i];
        if (!label) return;
        const w = ctx.measureText(label).width;
        items.push({ x: px, y: py, text: label, w, h: 11, color: opts.color || ds.borderColor || ds.backgroundColor });
      });
    });

    if (items.length === 0) { ctx.restore(); return; }

    // Pass 2 — place, then draw with the placement's own align/baseline.
    const placed = placeLabels({
      items, points, segments,
      bounds: { x: chartArea.left, y: chartArea.top, w: chartArea.width, h: chartArea.height },
    });
    items.forEach((it, i) => {
      const p = placed[i];
      ctx.fillStyle = it.color;
      ctx.textAlign = p.align;
      ctx.textBaseline = p.baseline;
      ctx.fillText(it.text, p.x, p.y);
    });
    ctx.restore();
  },
};

// ── Bar value label plugin — prints each bar's value at its free end
// (above for vertical bars, right of the end for horizontal), matching the
// value callouts in the reference bar charts. Datasets opt in by carrying a
// `_valueLabels` array of pre-formatted strings. ────────────────────────────
export const valueLabelPlugin = {
  id: 'barValueLabels',
  afterDatasetsDraw(chart) {
    const { ctx } = chart;
    const horizontal = chart.options.indexAxis === 'y';
    chart.data.datasets.forEach((ds, di) => {
      if (ds.type !== 'bar' || !ds._valueLabels) return;
      const meta = chart.getDatasetMeta(di);
      if (!meta.visible) return;
      ctx.save();
      ctx.font = "600 11px 'Inter', sans-serif";
      ctx.fillStyle = ds._valueLabelColor || '#666663';
      meta.data.forEach((el, i) => {
        const text = ds._valueLabels[i];
        if (text === null || text === undefined || text === '') return;
        // el.x / el.y is the bar's free end; the error whisker (if any) is
        // `_errPx` tall, so the label clears it instead of overprinting.
        const clear = (ds._errPx?.[i] || 0) + 5;
        if (horizontal) {
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(text, el.x + clear, el.y);
        } else {
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          ctx.fillText(text, el.x, el.y - clear);
        }
      });
      ctx.restore();
    });
  },
};

// ── Stack total label plugin ─────────────────────────────────────────────────
// Stacked groups (roadmap: "overlap" mode) print each member's own value at
// its own segment via valueLabelPlugin above — but the whole POINT of a
// stack is reading the combined height at a glance, so this adds one more
// label per category: the group's sum, printed past the outermost segment.
// Datasets opt in by carrying a matching `_stackId` (same id for every
// member of one group) and `_valueLabelColor`; ungrouped/grouped-not-stacked
// charts never set `_stackId`, so this plugin is a no-op for them.
export const stackTotalPlugin = {
  id: 'stackTotals',
  afterDatasetsDraw(chart) {
    const { ctx } = chart;
    const horizontal = chart.options.indexAxis === 'y';
    const byStack = new Map();
    chart.data.datasets.forEach((ds, di) => {
      if (ds.type !== 'bar' || !ds._stackId) return;
      if (!byStack.has(ds._stackId)) byStack.set(ds._stackId, []);
      byStack.get(ds._stackId).push(di);
    });
    if (byStack.size === 0) return;
    ctx.save();
    ctx.font = "700 11px 'Inter', sans-serif";
    const catCount = chart.data.labels.length;
    byStack.forEach(indices => {
      ctx.fillStyle = chart.data.datasets[indices[0]]._valueLabelColor || '#666663';
      for (let ci = 0; ci < catCount; ci++) {
        let sum = 0, cross = null, edge = null, any = false;
        indices.forEach(di => {
          const ds = chart.data.datasets[di];
          const meta = chart.getDatasetMeta(di);
          const el = meta.data[ci];
          const v = ds.data[ci];
          if (!meta.visible || v === null || v === undefined || !el) return;
          any = true;
          sum += v;
          cross = horizontal ? el.y : el.x; // shared across the stack (same category slot)
          const e = horizontal ? el.x : el.y;
          edge = edge === null ? e : (horizontal ? Math.max(edge, e) : Math.min(edge, e));
        });
        if (!any) continue;
        const text = fmt(sum, 2);
        if (horizontal) {
          ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
          ctx.fillText(text, edge + 8, cross);
        } else {
          ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
          ctx.fillText(text, cross, edge - 6);
        }
      }
    });
    ctx.restore();
  },
};

// ── Axis break plugin — the jagged squiggle at the base of the value axis
// (reference image 1), signaling "this axis doesn't start at a meaningful
// zero, mind the gap." Purely a visual annotation: we erase a short stretch
// of the axis border near its origin with the chart background, then draw
// two short parallel slashes across the gap. Options: { enabled, bg, color,
// lineWidth }. ───────────────────────────────────────────────────────────────
// A truncated baseline is a *claim about the data*, so the marker must be
// impossible to miss: instead of the old two tiny slashes pinned to the axis
// corner, the break is now a full-width band of two parallel zig-zag edges
// that visibly CUTS every bar, gridline, and the axis spine itself — the
// standard editorial "the scale does not start at zero" treatment. Drawn
// after datasets (so it slices the bars) but scoped with save/restore so
// value labels layered later stay intact.
function zigzagPath(ctx, a0, a1, cross, amp, period, vertical) {
  // Trace a zig-zag from a0→a1 along the main axis at constant `cross`
  // position ± `amp`. `vertical` flips which coordinate is the main axis.
  const steps = Math.max(2, Math.ceil((a1 - a0) / (period / 2)));
  const step = (a1 - a0) / steps;
  for (let i = 0; i <= steps; i++) {
    const a = a0 + step * i;
    const c = cross + (i % 2 === 0 ? -amp : amp);
    const x = vertical ? c : a;
    const y = vertical ? a : c;
    if (i === 0) ctx.lineTo ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
}

export const axisBreakPlugin = {
  id: 'axisBreak',
  afterDatasetsDraw(chart, _args, opts) {
    if (!opts?.enabled) return;
    const { ctx, chartArea } = chart;
    const horizontal = chart.options.indexAxis === 'y';

    // Scatter/line: a small zig-zag cut in the y axis line, between the "0"
    // baseline and the first real tick (the space in between is skipped).
    if (opts.style === 'spine') {
      const sy = chart.scales.y;
      const yb = (sy.getPixelForValue(sy.min) + sy.getPixelForValue(opts.breakAt)) / 2;
      const x = chartArea.left;
      const W = 7, GAP = 5, AMPs = 2.5;
      ctx.save();
      ctx.fillStyle = opts.bg || '#ffffff';
      ctx.fillRect(x - W - 1, yb - GAP / 2 - AMPs, 2 * W + 2, GAP + 2 * AMPs);
      ctx.strokeStyle = opts.color || '#666663';
      ctx.lineWidth = Math.max(1, Math.min(2, opts.lineWidth || 1.4));
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      for (const off of [-GAP / 2, GAP / 2]) {
        ctx.beginPath();
        ctx.moveTo(x - W, yb + off + AMPs);
        ctx.lineTo(x - W / 3, yb + off - AMPs);
        ctx.lineTo(x + W / 3, yb + off + AMPs);
        ctx.lineTo(x + W, yb + off - AMPs);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    const AMP    = 3;    // zig-zag amplitude (half peak-to-peak), px
    const PERIOD = 12;   // full zig-zag wavelength, px
    const GAP    = 7;    // clear distance between the two zig-zag edges, px
    const INSET  = 16;   // band's distance from the category-axis baseline, px
    const lw     = Math.max(1, Math.min(2, opts.lineWidth || 1.4));
    const stroke = opts.color || '#666663';
    const bg     = opts.bg || '#ffffff';

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap  = 'round';

    // Geometry: main axis = the direction the band runs (across the chart);
    // cross axis = where it sits (just off the value-axis zero end). We
    // overshoot the chart area slightly so the band also severs the axis
    // spine + first tick, selling the "cut" instead of stopping short.
    const OVER = 8;
    const vertical = horizontal; // horizontal bars → value axis is x → band is vertical
    const a0 = vertical ? chartArea.top - 0 : chartArea.left - OVER;
    const a1 = vertical ? chartArea.bottom + OVER : chartArea.right + 0;
    const crossBase = vertical ? chartArea.left + INSET : chartArea.bottom - INSET;

    const edge = (offset) => {
      ctx.beginPath();
      // moveTo start of the zig-zag manually (zigzagPath uses lineTo after)
      const c = crossBase + offset + (0 % 2 === 0 ? -AMP : AMP);
      ctx.moveTo(vertical ? c : a0, vertical ? a0 : c);
      zigzagPath(ctx, a0, a1, crossBase + offset, AMP, PERIOD, vertical);
    };

    // 1) Erase the band interior: fill the region between the two edges
    //    with the chart background, cutting bars/gridlines/points.
    ctx.beginPath();
    {
      const cTop = crossBase - GAP / 2;
      const cBot = crossBase + GAP / 2;
      // top edge forward…
      const steps = Math.max(2, Math.ceil((a1 - a0) / (PERIOD / 2)));
      const step = (a1 - a0) / steps;
      for (let i = 0; i <= steps; i++) {
        const a = a0 + step * i;
        const c = cTop + (i % 2 === 0 ? -AMP : AMP);
        const x = vertical ? c : a, y = vertical ? a : c;
        i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      // …bottom edge backward (same phase so the band has constant width).
      for (let i = steps; i >= 0; i--) {
        const a = a0 + step * i;
        const c = cBot + (i % 2 === 0 ? -AMP : AMP);
        ctx.lineTo(vertical ? c : a, vertical ? a : c);
      }
      ctx.closePath();
      ctx.fillStyle = bg;
      ctx.fill();
    }

    // 2) Stroke both zig-zag edges.
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    edge(-GAP / 2); ctx.stroke();
    edge(+GAP / 2); ctx.stroke();

    ctx.restore();
  },
};

// ── Chart.js error bar plugin ─────────────────────────────────────────────────
// Handles both scatter points (x and/or y whiskers, as before) and bar
// datasets (a single whisker along the VALUE axis at each bar's free end —
// reference image 2). Bars can't use scale.getPixelForValue for their cross
// position because grouped bars are offset within the category slot, so we
// read the rendered element's own center from the dataset meta instead.
// ── Level-of-detail for dense scatter series ────────────────────────────────
// A canvas can't show more points than it has pixels. Dense series keep their
// full data in `ds._src`; on every view change (build, zoom, pan, resize) we
// redraw only points inside the visible area (+ a margin so panning has
// something to show before the refresh), keeping one point per small screen
// cell. Every occupied cell keeps a point, so peaks/outliers never vanish,
// and zooming in "loads in" the detail that was merged at the wider view.
export const LOD_MIN_POINTS = 1500;

function pickIdx(src, idx) {
  return {
    data: idx.map(i => src.data[i]),
    errors: idx.map(i => src.errors[i]),
    labels: idx.map(i => src.labels[i]),
  };
}

/** First-draw subset before the chart has a layout: even stride + extremes. */
export function lodInitial(src, max = 2000) {
  const n = src.data.length;
  if (n <= max) return { data: src.data, errors: src.errors, labels: src.labels };
  const keep = new Set();
  const step = n / max;
  for (let k = 0; k < max; k++) keep.add(Math.floor(k * step));
  let ix = 0, ax = 0, iy = 0, ay = 0;
  src.data.forEach((p, i) => {
    if (p.x < src.data[ix].x) ix = i; if (p.x > src.data[ax].x) ax = i;
    if (p.y < src.data[iy].y) iy = i; if (p.y > src.data[ay].y) ay = i;
  });
  [ix, ax, iy, ay, n - 1].forEach(i => keep.add(i));
  return pickIdx(src, [...keep].sort((a, b) => a - b));
}

/** Visible, one-per-cell subset for the chart's current scales. */
export function lodSubset(src, scales, area, cell = 2, pad = 0.25) {
  const padX = area.width * pad, padY = area.height * pad;
  const left = area.left - padX, right = area.right + padX;
  const top = area.top - padY, bottom = area.bottom + padY;
  const seen = new Set();
  const idx = [];
  const { x: sx, y: sy } = scales;
  for (let i = 0; i < src.data.length; i++) {
    const p = src.data[i];
    const px = sx.getPixelForValue(p.x);
    const py = sy.getPixelForValue(p.y);
    if (!(px >= left && px <= right && py >= top && py <= bottom)) continue;
    const key = Math.floor((px - left) / cell) * 100003 + Math.floor((py - top) / cell);
    if (seen.has(key) && !src.labels[i]) continue; // labelled points always kept
    seen.add(key);
    idx.push(i);
  }
  return pickIdx(src, idx);
}

/** Full-data bounds so the auto axis range never shrinks to the subset. */
export function lodBounds(srcs, logX, logY) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  srcs.forEach(src => src.data.forEach(p => {
    if (!logX || p.x > 0) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; }
    if (!logY || p.y > 0) { if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; }
  }));
  return isFinite(x0) ? { x0, x1, y0, y1 } : null;
}

// ── Chart ink ───────────────────────────────────────────────────────────────
// One dark "ink" outlines markers and colors point labels + key dots (the
// outlined-marker look). On a dark chart background the outline uses the
// background color instead, so markers read as cut-outs rather than glowing.
export function chartInk(bgHex) {
  const h = String(bgHex || '#ffffff').replace('#', '');
  const f = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
  const lum = (0.299 * parseInt(f.slice(0, 2), 16) + 0.587 * parseInt(f.slice(2, 4), 16) + 0.114 * parseInt(f.slice(4, 6), 16)) / 255;
  return lum > 0.5
    ? { marker: '#1f1e1d', label: '#1f1e1d' }
    : { marker: '#' + f, label: '#e8e6dc' };
}

// ── Axis plan ───────────────────────────────────────────────────────────────
// Decides ranges the way a person would, from the full data:
//   · y top ends a little above the highest point (room for a label) instead
//     of on an empty "nice" tick far above it; x ends just past the last point
//   · axis break: the y axis starts at the first round tick at/below the data
//     (or the y min you typed) and a "0" sits under a small zig-zag on the
//     axis line — the space between 0 and the data is cut out
// Only fills in what the person hasn't set; log axes keep their own bounds.
export function niceStep(span, target = 5) {
  const raw = Math.abs(span) / target || 1;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}

export function axisPlan(ptsList, { xLog, yLog, xMin, xMax, yMin, yMax, breakOn, yStep }) {
  const set = v => v !== null && v !== '' && v !== undefined && isFinite(parseFloat(v));
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  ptsList.forEach(pts => pts.forEach(p => {
    if (isFinite(p.x)) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; }
    if (isFinite(p.y)) { if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; }
  }));
  const plan = { x: {}, y: {} };
  if (!isFinite(x0)) return plan;
  if (!yLog) {
    const step = parseFloat(yStep) > 0 ? parseFloat(yStep) : niceStep(y1 - y0 || Math.abs(y1) || 1);
    if (breakOn) {
      const b = set(yMin) ? parseFloat(yMin) : Math.floor(y0 / step + 1e-9) * step;
      if (b > 0 && b <= y0 + 1e-9) plan.y = { min: b - 0.35 * step, breakAt: b, stepSize: step };
    }
    if (!set(yMax)) plan.y.max = y1 + 0.3 * step;
  }
  // x always gets a little room past the end so the last marker (and its
  // label) never sits on the plot edge. A typed x max still decides where the
  // ticks stop (includeBounds:false hides the padded end) — the axis line just
  // runs ~3% further, like a printed figure.
  if (!xLog) {
    if (set(xMax)) {
      const lo = set(xMin) ? parseFloat(xMin) : x0;
      const hi = parseFloat(xMax);
      plan.x.max = hi + 0.03 * ((hi - lo) || Math.abs(hi) || 1);
    } else {
      plan.x.max = x1 + 0.03 * ((x1 - x0) || Math.abs(x1) || 1);
    }
  } else {
    const hi = set(xMax) ? parseFloat(xMax) : null;
    if (hi > 0) plan.x.max = hi * Math.pow(10, 0.03 * Math.log10(hi / Math.max(set(xMin) ? parseFloat(xMin) : x0, 1e-12)));
  }
  return plan;
}

/** afterBuildTicks for log axes spanning ≥ ~1 decade: label only 1-2-5. */
export function log125Ticks(scale) {
  const lo = scale.min, hi = scale.max;
  if (!(lo > 0)) return;
  if (Math.log10(hi / lo) < 1.2) {
    // Narrow (zoomed) range: keep Chart.js' ticks but drop the odd edge
    // values like 3.8 / 7.2 — only whole or half mantissas (4, 4.5, 5 …).
    const round = scale.ticks.filter(t => {
      const m = t.value / Math.pow(10, Math.floor(Math.log10(t.value)));
      return Math.abs(m * 2 - Math.round(m * 2)) < 1e-6;
    });
    if (round.length >= 2) scale.ticks = round;
    return;
  }
  const out = [];
  for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) {
    for (const m of [1, 2, 5]) {
      const v = parseFloat((m * Math.pow(10, e)).toPrecision(12));
      if (v >= lo * 0.999 && v <= hi * 1.001) out.push({ value: v });
    }
  }
  if (out.length >= 3) scale.ticks = out;
}

/** afterBuildTicks for a broken y axis: round ticks from the break up, plus
 *  the baseline tick (labelled "0" by the tick callback). */
export function breakTicks(scale, breakAt) {
  scale.ticks = [{ value: scale.min }, ...scale.ticks.filter(t => t.value >= breakAt - 1e-9)];
}

// ── View-dependent styling ──────────────────────────────────────────────────
// How a series is drawn depends on how far apart its points are ON SCREEN
// right now (recomputed on every zoom/pan/resize), not on its row count:
//   spacing ≥ 14px   full 5px markers, error whiskers
//   4–14px           markers shrink with spacing; whiskers from 12px up
//   < 4px            x-sorted series become a plain line (no markers);
//                    unsorted ones (e.g. a 2-D path) become 1.5px dots
// Error display in "auto": whiskers once points are ≥ 12px apart; when
// denser, a shaded band — but only if it is ≥ 3px wide on screen for a good
// part of the series (75th percentile); a sub-pixel band just makes the line
// look thick and fuzzy.
export const DRAW_AS = [
  { value: 'auto',   label: 'Auto' },
  { value: 'points', label: 'Points' },
  { value: 'line',   label: 'Line' },
  { value: 'both',   label: 'Points + line' },
];
// Per-series line dash. Dashed/dotted lines read through overlaps, e.g. a
// "Truth" reference drawn on top of estimates that sit right underneath it.
export const LINE_STYLES = [
  { value: 'solid',  label: 'Solid' },
  { value: 'dashed', label: 'Dashed' },
  { value: 'dotted', label: 'Dotted' },
];
export const LINE_SHAPES = [
  { value: 'straight', label: 'Straight' },
  { value: 'step',     label: 'Step' },
];
export function dashFor(style) {
  return style === 'dashed' ? [7, 4] : style === 'dotted' ? [1.5, 3.5] : [];
}

export const ERROR_DISPLAY = [
  { value: 'auto', label: 'Auto' },
  { value: 'bars', label: 'Bars' },
  { value: 'band', label: 'Band' },
  { value: 'off',  label: 'Off' },
];

/** Is a point list in non-decreasing x order? (decides if it can be a line) */
export function isXSorted(pts) {
  for (let i = 1; i < pts.length; i++) if (pts[i].x < pts[i - 1].x) return false;
  return true;
}

/**
 * viewStyle — marker radius, connect-the-dots and error mode for one series.
 * @param {Object} m  { spacing (px between visible points), sorted, drawAs,
 *                     errors ('auto'|'bars'|'band'|'off'), hasErr,
 *                     bandPx (median ± half-height in px), lineDrawnSeparately }
 */
export function viewStyle(m) {
  const { spacing, sorted, drawAs = 'auto', errors = 'auto', hasErr, bandPx = 0, lineDrawnSeparately, maxR = 5 } = m;
  const dense = spacing < 4;
  let radius = Math.max(1.5, Math.min(maxR, spacing / 3));
  if (spacing >= 14) radius = maxR;
  let showLine = false;
  if (drawAs === 'line') { radius = 0; showLine = true; }
  else if (drawAs === 'both') { showLine = true; }
  else if (drawAs === 'auto' && dense) {
    if (sorted || lineDrawnSeparately) { radius = 0; showLine = sorted; }
    else radius = 1.5;
  }
  if (lineDrawnSeparately) showLine = false; // a 'line' chart already draws it

  let errMode = 'none';
  if (hasErr) {
    if (errors === 'bars') errMode = 'bars';
    else if (errors === 'band') errMode = 'band';
    else if (errors === 'auto') errMode = spacing >= 12 ? 'bars' : bandPx >= 3 ? 'band' : 'none';
  }
  return { radius, showLine, errMode };
}

// Above this many points, per-point whiskers merge into a solid smear, so
// ±y is drawn as a translucent band (x-errors are skipped in that mode).
export const ERR_BAND_AT = 300;

export const errorBarPlugin = {
  id: 'errorBars',
  beforeDatasetsDraw(chart) {
    const { ctx, scales, chartArea } = chart;
    if (!scales.x || !scales.y || !chartArea) return;
    chart.data.datasets.forEach((ds, di) => {
      if (ds.type !== 'scatter' || !ds._errors) return;
      if ((ds._errMode ?? (ds.data.length > ERR_BAND_AT ? 'band' : 'bars')) !== 'band') return;
      if (!chart.getDatasetMeta(di).visible) return;
      const idx = ds.data.map((_, i) => i).filter(i => ds._errors[i]?.yerr);
      if (idx.length < 2) return;
      idx.sort((a, b) => ds.data[a].x - ds.data[b].x);
      const X = (i) => scales.x.getPixelForValue(ds.data[i].x);
      const logY = scales.y.type === 'logarithmic';
      // Stretches thinner than ~2.5px collapse onto the line instead of
      // drawing a sub-pixel halo that makes it look thick and fuzzy.
      const Y = (i, sgn) => {
        const v = ds.data[i].y + sgn * ds._errors[i].yerr;
        const py = scales.y.getPixelForValue(ds.data[i].y);
        const pe = scales.y.getPixelForValue(logY && v <= 0 ? scales.y.min : v);
        return Math.abs(pe - py) < 2.5 ? py : pe;
      };
      ctx.save();
      ctx.beginPath();
      ctx.rect(chartArea.left, chartArea.top, chartArea.width, chartArea.height);
      ctx.clip();
      ctx.beginPath();
      idx.forEach((i, k) => (k ? ctx.lineTo(X(i), Y(i, 1)) : ctx.moveTo(X(i), Y(i, 1))));
      for (let k = idx.length - 1; k >= 0; k--) ctx.lineTo(X(idx[k]), Y(idx[k], -1));
      ctx.closePath();
      ctx.fillStyle = hexToRgba(ds.borderColor, 0.16);
      ctx.fill();
      ctx.restore();
    });
  },
  afterDatasetsDraw(chart) {
    const { ctx, scales } = chart;

    // Bar branch --------------------------------------------------------------
    const horizontal = chart.options.indexAxis === 'y';
    chart.data.datasets.forEach((ds, di) => {
      if (ds.type !== 'bar' || !ds._errors) return;
      const meta = chart.getDatasetMeta(di);
      if (!meta.visible) return;
      const valueScale = horizontal ? scales.x : scales.y;
      ds._errPx = ds._errPx || []; // whisker extents, consumed by valueLabelPlugin
      meta.data.forEach((el, i) => {
        const err = ds._errors[i];
        const v = ds.data[i];
        ds._errPx[i] = 0;
        if (!err || !err.yerr || v === null || v === undefined) return;
        const hi = valueScale.getPixelForValue(v + err.yerr);
        const lo = valueScale.getPixelForValue(v - err.yerr);
        // Each bar in a group can be a different shade of its category's
        // family, so the whisker's ink is computed against THIS bar's own
        // fill rather than one color for the whole dataset.
        const barFill = Array.isArray(ds.backgroundColor) ? ds.backgroundColor[i] : ds.backgroundColor;
        // Two inks: the part INSIDE the bar contrasts with the bar's fill;
        // the part sticking out past the bar end sits on the chart background,
        // so it uses the label ink (a white whisker there would vanish).
        const inside = contrastOn(barFill, ds._errColor);
        const outside = ds._errColor || '#40403e';
        const seg = (x1, y1, x2, y2, c) => { ctx.strokeStyle = c; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); };
        ctx.save();
        ctx.lineWidth = 1.4;
        if (horizontal) {
          const y = el.y, end = el.x; // bar end along x
          const a = Math.min(lo, hi), b = Math.max(lo, hi);
          if (a < end) seg(a, y, Math.min(b, end), y, inside);
          if (b > end) seg(Math.max(a, end), y, b, y, outside);
          seg(lo, y - 4, lo, y + 4, lo > end ? outside : inside);
          seg(hi, y - 4, hi, y + 4, hi > end ? outside : inside);
          ds._errPx[i] = Math.max(0, Math.max(hi, lo) - el.x);
        } else {
          const x = el.x, end = el.y; // bar top in pixels (smaller = higher)
          const top = Math.min(lo, hi), bot = Math.max(lo, hi);
          if (bot > end) seg(x, Math.max(top, end), x, bot, inside);
          if (top < end) seg(x, top, x, Math.min(bot, end), outside);
          seg(x - 4, hi, x + 4, hi, hi < end ? outside : inside);
          seg(x - 4, lo, x + 4, lo, lo < end ? outside : inside);
          ds._errPx[i] = Math.max(0, el.y - Math.min(hi, lo));
        }
        ctx.restore();
      });
    });

    // Scatter branch: whiskers for normal series; dense series get a shaded
    // band instead (drawn in beforeDatasetsDraw, under the data) ------------
    chart.data.datasets.forEach((ds, di) => {
      if (ds.type !== 'scatter' || !ds._errors) return;
      if ((ds._errMode ?? (ds.data.length > ERR_BAND_AT ? 'band' : 'bars')) !== 'bars') return;
      const meta = chart.getDatasetMeta(di);
      if (!meta.visible) return;
      // Clip to the plot: zoomed views keep off-screen points for panning.
      const area = chart.chartArea;
      ctx.save();
      ctx.beginPath();
      ctx.rect(area.left, area.top, area.width, area.height);
      ctx.clip();
      ds.data.forEach((pt, i) => {
        const err = ds._errors[i];
        if (!err) return;
        const px = scales.x.getPixelForValue(pt.x);
        const py = scales.y.getPixelForValue(pt.y);
        ctx.save();
        ctx.strokeStyle = ds.borderColor;
        ctx.lineWidth = 1.2;
        if (err.yerr) {
          const top = scales.y.getPixelForValue(pt.y + err.yerr);
          const bot = scales.y.getPixelForValue(pt.y - err.yerr);
          ctx.beginPath();
          ctx.moveTo(px, top); ctx.lineTo(px, bot);
          ctx.moveTo(px - 4, top); ctx.lineTo(px + 4, top);
          ctx.moveTo(px - 4, bot); ctx.lineTo(px + 4, bot);
          ctx.stroke();
        }
        if (err.xerr) {
          const left  = scales.x.getPixelForValue(pt.x - err.xerr);
          const right = scales.x.getPixelForValue(pt.x + err.xerr);
          ctx.beginPath();
          ctx.moveTo(left, py); ctx.lineTo(right, py);
          ctx.moveTo(left, py - 4); ctx.lineTo(left, py + 4);
          ctx.moveTo(right, py - 4); ctx.lineTo(right, py + 4);
          ctx.stroke();
        }
        ctx.restore();
      });
      ctx.restore();
    });
  },
};

// ── Point shape path helper ───────────────────────────────────────────────────
export const POINT_SHAPES = [
  { value: 'circle',    label: '●  Circle' },
  { value: 'rect',      label: '■  Square' },
  { value: 'triangle',  label: '▲  Triangle' },
  { value: 'cross',     label: '✕  Cross' },
  { value: 'crossRot',  label: '×  X' },
  { value: 'star',      label: '★  Star' },
  { value: 'dash',      label: '—  Dash' },
];
// ── Bar chart model builder ──────────────────────────────────────────────────
// Chart-library-agnostic assembly of the categorical bar model (roadmap item
// 1). In bar mode a row's `x` field is its free-text CATEGORY and `y`/`yerr`
// are value/error — same row shape as scatter, so no data migration. The
// (reused) `label` field is a SEGMENT name: a series can carry more than one
// row for the same category, distinguished by label, and those always stack
// into one bar — a "one series, several named things per category" model
// (e.g. a severity breakdown per month), separate from grouping.
//
// Two independent ways to combine bars:
//   PARTS (within one series) — rows sharing a category but different labels
//     ALWAYS stack together in that series' own bar. No toggle: more than
//     one labeled row under one category is an unambiguous "these are
//     segments of one thing" signal.
//   GROUPS (across series, via pairWith) — a leader + its followers render
//     side by side ('grouped', default) or merged into one combined stack
//     ('stacked') per `barOpts.groupMode`. Distinct series/groups always lay
//     out parallel to each other; only members of the SAME group ever share
//     a bar.
//
// Color modes:
//   'category' — each CATEGORY gets its own hue (reference style): single
//     bars cycle the standalone accents; a group of N bars takes N shades
//     (dark → light) from that category's hue family via shadesFor.
//   'series'   — classic grouped-bar coloring: every bar in a series uses
//     that series' own color. A series broken into PARTS always colors its
//     segments from the parts ramp regardless of this setting — one flat
//     color across stacked segments would make them unreadable.
//
// `barOpts.colorOverrides` is a flat { key: hex } map for manually pinning
// individual auto-picked colors (`cat:<category>` for standalone per-category
// bars, `part:<label>` for segments — shared globally, so a "Critical"
// segment stays the same color in every series that has one). Any key not
// present falls back to the algorithmic color. Palettes/overrides are
// injected (not imported) to keep math.js free of a circular dependency on
// the store.
export function barCategoryPoints(rows) {
  // Valid bar rows: non-empty category text + numeric value. `part` is the
  // reused `label` field — blank means "the plain, unlabeled value" for
  // that category (the common single-value-per-category case).
  return rows
    .map(r => ({ cat: String(r.x ?? '').trim(), y: num(r.y), yerr: num(r.yerr), part: String(r.label ?? '').trim() }))
    .filter(p => p.cat !== '' && p.y !== null);
}

// Resolve each row's PART IDENTITY within its own series: the first
// blank-labeled row for a category is the plain value (identity ''); any
// row after that under the same category needs SOME identity to stay
// distinct even if the author never typed a label, so later blanks get a
// positional tag (#2, #3…) rather than silently overwriting/disappearing.
function identifyParts(points) {
  const blanksSeen = new Map(); // category -> count of blank-labeled rows so far
  const withId = points.map(p => {
    if (p.part !== '') return { ...p, id: p.part };
    const n = (blanksSeen.get(p.cat) || 0) + 1;
    blanksSeen.set(p.cat, n);
    return { ...p, id: n === 1 ? '' : `#${n}` };
  });
  const order = [];
  withId.forEach(p => { if (!order.includes(p.id)) order.push(p.id); });
  return { points: withId, order };
}

export function buildBarModel(series, barOpts, palettes) {
  const visible = series.filter(s => s.visible !== false);
  const byId = new Map(visible.map(s => [s.id, s]));
  const shadesFor = palettes.shadesFor
    || ((i, n) => Array.from({ length: n }, () => palettes.standalone[i % palettes.standalone.length]));
  const shadesForParts = palettes.shadesForParts
    || ((n) => Array.from({ length: n }, () => palettes.standalone[0]));
  const overrides = barOpts.colorOverrides || {};

  // Resolve pairs → render units. A follower whose leader is hidden/missing
  // falls back to rendering standalone rather than vanishing. Any number of
  // series can follow the same leader — the group grows sideways instead of
  // being capped at two.
  const consumed = new Set();
  const units = [];
  visible.forEach(s => {
    if (consumed.has(s.id)) return;
    if (s.pairWith !== null && byId.has(s.pairWith)) return; // handled with its leader
    const followers = visible.filter(f => f.pairWith === s.id);
    followers.forEach(f => consumed.add(f.id));
    units.push({ leader: s, followers });
  });

  // Category axis = union of categories across all unit series, in order of
  // first appearance by default — or alphabetically / numerically if the
  // author opted into auto-sort.
  const labels = [];
  const seen = new Set();
  units.forEach(u => {
    [u.leader, ...u.followers].forEach(s => {
      barCategoryPoints(s.rows).forEach(p => {
        if (!seen.has(p.cat)) { seen.add(p.cat); labels.push(p.cat); }
      });
    });
  });
  if (barOpts.categorySort === 'alpha') {
    labels.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  } else if (barOpts.categorySort === 'numeric') {
    const asNum = (s) => { const n = parseFloat(s); return Number.isFinite(n) ? n : Infinity; };
    labels.sort((a, b) => asNum(a) - asNum(b) || a.localeCompare(b));
  }

  // count>1 (grouped shading) doesn't support overrides yet — scoped out for
  // now since it'd need a (category, member) compound key; standalone
  // per-category bars are the common case and are fully overridable.
  const catColor = (cat, i, shade, count) => count > 1
    ? shadesFor(i, count)[shade]
    : (overrides[`cat:${cat}`] || palettes.standalone[i % palettes.standalone.length]);

  const datasets = [];
  const overridable = [];        // {key, label, color} — every live swatch slot, for the color-editor UI
  const seenKeys = new Set();
  const pushSwatch = (key, label, color) => {
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    overridable.push({ key, label, color });
  };

  const crossStacking = barOpts.groupMode === 'stacked';
  let anyStacking = crossStacking;

  units.forEach(u => {
    const members = [u.leader, ...u.followers];
    const grouped = members.length > 1;
    const groupStackId = `u${u.leader.id}`;

    members.forEach((s, mi) => {
      const { points, order } = identifyParts(barCategoryPoints(s.rows));
      // "Parted" = more than one distinct segment, OR exactly one segment
      // that's explicitly labeled (using the labeled-segment convention
      // with only one row filled in so far still gets parts' treatment,
      // not the plain per-category path).
      const isParted = order.length > 1 || (order.length === 1 && order[0] !== '');
      const stackId = crossStacking ? groupStackId : `s${s.id}`;

      if (!isParted) {
        const aligned = labels.map(cat => points.find(p => p.cat === cat) || null);
        const colors = barOpts.colorMode === 'series'
          ? s.color
          : labels.map((cat, ci) => {
              const c = catColor(cat, ci, mi, members.length);
              if (members.length === 1) pushSwatch(`cat:${cat}`, cat, c);
              return c;
            });
        datasets.push({
          seriesId: s.id, unitId: u.leader.id, stackId,
          label: s.name,
          data: aligned.map(p => (p ? p.y : null)),
          errors: aligned.map(p => (p ? { yerr: p.yerr } : null)),
          colors,
          paired: grouped, shade: mi, groupSize: members.length,
        });
        return;
      }

      // Parted path: one Chart.js dataset per distinct segment, always
      // stacked together (own stack, unless the whole group is stacking).
      anyStacking = true;
      const partShades = shadesForParts(order.length);
      order.forEach((partId, pi) => {
        const aligned = labels.map(cat => points.find(p => p.cat === cat && p.id === partId) || null);
        const overrideKey = `part:${partId === '' ? '#1' : partId}`;
        const color = overrides[overrideKey] || partShades[pi];
        const displayLabel = partId === '' ? s.name : (partId.startsWith('#') ? `${s.name} ${partId}` : partId);
        pushSwatch(overrideKey, partId === '' ? `${s.name} (value)` : partId, color);
        datasets.push({
          seriesId: s.id, unitId: u.leader.id, stackId,
          label: displayLabel,
          data: aligned.map(p => (p ? p.y : null)),
          errors: aligned.map(p => (p ? { yerr: p.yerr } : null)),
          colors: color,
          paired: grouped, shade: mi, groupSize: members.length,
          isPart: true, partId,
        });
      });
    });
  });

  return { labels, datasets, units, stacked: anyStacking, overridable };
}

// ── Bar-mode import parsing ──────────────────────────────────────────────────
// Pasted/CSV rows in bar mode are (category, value[, err]) — the category is
// TEXT, so the numeric-only filter used for scatter imports would eat it.
// Header rows are skipped by the same heuristic as scatter import: a row
// whose value column isn't numeric isn't data.
export function parseBarImportRows(rawRows) {
  const rows = [];
  rawRows.forEach(cells => {
    if (!cells || cells.length < 2) return;
    const cat = String(cells[0] ?? '').trim();
    const y = parseFloat(cells[1]);
    if (cat === '' || !isFinite(y)) return; // header or junk row
    const yerr = cells.length > 2 && isFinite(parseFloat(cells[2])) ? String(parseFloat(cells[2])) : '';
    // Optional trailing label column ("Q1, 40, 2, launch quarter").
    const label = cells.length > 3 ? String(cells[3] ?? '').trim() : '';
    rows.push({ x: cat, xerr: '', y: String(y), yerr, label });
  });
  return rows;
}

export function parseBarImportText(text) {
  const lines = String(text).split(/\r?\n/).filter(l => l.trim() !== '');
  return parseBarImportRows(lines.map(l => l.split(/\t|,|;/)));
}