// Token radar v13 — fresh rewrite from SPEC-v13.md.
// Model unchanged from v12 (19+ bets falsified; presentation/evidence
// evolution only): curve-only OLS pricing, O3a logistic+sibling odds
// blended 50/50 with shrunk category rate, conformal ranges, seeded
// bootstrap rank ranges (rates recomputed per resample), farm math
// with the $20 / $5-per-hour FARM bar unchanged. No network, no
// clock, no unseeded randomness: two runs are byte-identical.
import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
type P = { slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null;
  listed_at: string | null; gecko_id: string | null; symbol: string | null };

const argv = process.argv.slice(2);
const flag = (n: string) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
function inputPath(): string {
  const f = flag('--input'); if (f) return f;
  if (process.env.MAKEFUN_INPUT_DIR) return join(process.env.MAKEFUN_INPUT_DIR, 'snapshot.json');
  const local = join(HERE, 'input', 'snapshot.json');
  return existsSync(local) ? local : '/input/snapshot.json';
}
const OUT = flag('--output') || process.env.MAKEFUN_OUTPUT_DIR || '/output';
const snap = JSON.parse(readFileSync(inputPath(), 'utf8'));
const ALL: P[] = snap.protocols;
const AS_OF: string = snap.as_of;
const dayMs = 86400000;
const ageDays = (p: P) => p.listed_at
  ? Math.round((Date.parse(AS_OF) - Date.parse(p.listed_at)) / dayMs) : null;
const hasToken = (p: P) => p.gecko_id !== null || p.symbol !== null;
const median = (v: number[]) => { const s = [...v].sort((x, y) => x - y);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const quantile = (v: number[], q: number) => { const s = [...v].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * s.length)))]; };
const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
const r2 = (x: number) => Math.round(x * 100) / 100;
const r4 = (x: number) => Math.round(x * 10000) / 10000;
const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
// Seeded RNG (mulberry32) — bootstrap and placebos only.
function rng(seed: number) { let t = seed >>> 0; return () => {
  t += 0x6d2b79f5; let z = t; z = Math.imul(z ^ (z >>> 15), z | 1);
  z ^= z + Math.imul(z ^ (z >>> 7), z | 61); return ((z ^ (z >>> 14)) >>> 0) / 4294967296; }; }
function shuffled<T>(v: T[], seed: number): T[] { const a = [...v]; const f = rng(seed);
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(f() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// ---------- eligibility / accounting ----------
const EXC_CAT = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking',
  'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCH = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
function excludeReason(p: P): string | null {
  if (hasToken(p)) return 'records a token';
  if (p.category !== null && EXC_CAT.has(p.category)) return 'excluded category';
  if (/\s[Vv]\d+(\.\d+)?$/.test(p.name) || /\s\d+\.\d+$/.test(p.name)) return 'version marker';
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return 'wrapped/staked word';
  if (EXCH.some((e) => p.name.startsWith(e))) return 'exchange named';
  if (p.tvl_usd < 5_000_000) return 'below $5M TVL floor';
  return null;
}
const eligible = ALL.filter((p) => excludeReason(p) === null);
const excluded = ALL.filter((p) => excludeReason(p) !== null)
  .map((p) => ({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd,
    reason: excludeReason(p) as string }));
const reasonCounts: Record<string, number> = {};
for (const e of excluded) reasonCounts[e.reason] = (reasonCounts[e.reason] || 0) + 1;
const offList = Object.keys(reasonCounts).map((reason) => {
  const rows = excluded.filter((e) => e.reason === reason).sort((x, y) => y.tvl_usd - x.tvl_usd);
  return { reason, count: rows.length, largest: rows[0].name, largest_tvl_usd: rows[0].tvl_usd };
}).sort((x, y) => y.count - x.count);
const neverRanked = [...excluded].sort((x, y) => y.tvl_usd - x.tvl_usd).slice(0, 8)
  .map((e) => ({ name: e.name, tvl_usd: e.tvl_usd, reason: e.reason }));

// ---------- pricing: curve-only OLS log(mcap) = a + b log(TVL) ----------
const traders = ALL.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0);
function ols(rows: P[]) {
  const xs = rows.map((p) => Math.log(p.tvl_usd)), ys = rows.map((p) => Math.log(p.mcap_usd as number));
  const mx = mean(xs), my = mean(ys);
  const b = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0)
    / xs.reduce((s, x) => s + (x - mx) ** 2, 0);
  return { a: my - b * mx, b };
}
const curve = ols(traders);
const launchOf = (tvl: number, c = curve) => Math.exp(c.a + c.b * Math.log(tvl));
const resid = traders.map((p) => Math.log(p.mcap_usd as number) - (curve.a + curve.b * Math.log(p.tvl_usd)));
const ssRes = resid.reduce((s, x) => s + x * x, 0);
const ysAll = traders.map((p) => Math.log(p.mcap_usd as number));
const ssTot = ysAll.reduce((s, y) => s + (y - mean(ysAll)) ** 2, 0);
const rSquared = 1 - ssRes / ssTot;
// Exact LOO residuals via hat values.
const xsAll = traders.map((p) => Math.log(p.tvl_usd)), mxAll = mean(xsAll);
const sxx = xsAll.reduce((s, x) => s + (x - mxAll) ** 2, 0);
const looResid = traders.map((p, i) => resid[i] / (1 - (1 / traders.length + (xsAll[i] - mxAll) ** 2 / sxx)));
const looMae = mean(looResid.map(Math.abs));
// Walk-forward: dated traders by listed_at, train oldest 66, test youngest 29.
const datedTraders = traders.filter((p) => p.listed_at)
  .sort((x, y) => String(x.listed_at).localeCompare(String(y.listed_at)));
const wfTrain = datedTraders.slice(0, 66), wfTest = datedTraders.slice(66);
const wfCurve = ols(wfTrain);
const wfErr = wfTest.map((p) => Math.abs(Math.log(p.mcap_usd as number) - (wfCurve.a + wfCurve.b * Math.log(p.tvl_usd))));
const flatMed = median(wfTrain.map((p) => Math.log(p.mcap_usd as number)));
const flatErr = wfTest.map((p) => Math.abs(Math.log(p.mcap_usd as number) - flatMed));
// Conformal range factors from LOO residuals, per category when n>=5.
const residByCat = new Map<string, number[]>();
traders.forEach((p, i) => { const k = p.category ?? '—';
  residByCat.set(k, [...(residByCat.get(k) ?? []), looResid[i]]); });
function rangeFactors(cat: string | null) {
  const v = residByCat.get(cat ?? '—');
  const src = v && v.length >= 5 ? v : looResid;
  return { lo80: Math.exp(quantile(src, 0.1)), hi80: Math.exp(quantile(src, 0.9)),
    lo50: Math.exp(quantile(src, 0.25)), hi50: Math.exp(quantile(src, 0.75)), n: src.length };
}
// Blind WF interval coverage (train LOO-residual quantiles on test).
const wfXs = wfTrain.map((p) => Math.log(p.tvl_usd)), wfMx = mean(wfXs);
const wfSxx = wfXs.reduce((s, x) => s + (x - wfMx) ** 2, 0);
const wfLoo = wfTrain.map((p, i) => {
  const r = Math.log(p.mcap_usd as number) - (wfCurve.a + wfCurve.b * wfXs[i]);
  return r / (1 - (1 / wfTrain.length + (wfXs[i] - wfMx) ** 2 / wfSxx)); });
const wfSigned = wfTest.map((p) => Math.log(p.mcap_usd as number) - (wfCurve.a + wfCurve.b * Math.log(p.tvl_usd)));
const cov80 = wfSigned.filter((e) => e >= quantile(wfLoo, 0.1) && e <= quantile(wfLoo, 0.9)).length;
const cov50 = wfSigned.filter((e) => e >= quantile(wfLoo, 0.25) && e <= quantile(wfLoo, 0.75)).length;
// Category multiple diagnostic (shrunk k=5 toward global median ratio).
const ratios = traders.map((p) => (p.mcap_usd as number) / p.tvl_usd);
const globalRatio = median(ratios);
const ratioByCat = new Map<string, number[]>();
traders.forEach((p, i) => { const k = p.category ?? '—';
  ratioByCat.set(k, [...(ratioByCat.get(k) ?? []), ratios[i]]); });
function catMultiple(cat: string | null) {
  const v = ratioByCat.get(cat ?? '—');
  if (!v || v.length < 3) return globalRatio;
  return (v.length * median(v) + 5 * globalRatio) / (v.length + 5);
}
// Value ladder: LOO + WF mean abs log error per variant, plus placebo.
function valueLadder() {
  const looFlat = mean(traders.map((p, i) => Math.abs(Math.log(p.mcap_usd as number)
    - median(ysAll.filter((_, j) => j !== i)))));
  const looTvl = mean(traders.map((p) => Math.abs(Math.log(p.mcap_usd as number) - Math.log(p.tvl_usd))));
  const looCat = mean(traders.map((p) => Math.abs(Math.log(p.mcap_usd as number)
    - Math.log(p.tvl_usd * catMultiple(p.category)))));
  const looCurveCat = mean(traders.map((p, i) => {
    const others = (residByCat.get(p.category ?? '—') ?? []).filter((_, j) =>
      traders.filter((q) => (q.category ?? '—') === (p.category ?? '—'))[j] !== p);
    const off = others.length ? (others.length * mean(others)) / (others.length + 5) : 0;
    return Math.abs(looResid[i] - off); }));
  const wfResidByCat = new Map<string, number[]>();
  wfTrain.forEach((p) => { const k = p.category ?? '—';
    wfResidByCat.set(k, [...(wfResidByCat.get(k) ?? []),
      Math.log(p.mcap_usd as number) - (wfCurve.a + wfCurve.b * Math.log(p.tvl_usd))]); });
  const catOff = new Map([...wfResidByCat].map(([k, v]) => [k, (v.length * mean(v)) / (v.length + 5)]));
  const shufTvl = shuffled(traders.map((p) => p.tvl_usd), 13);
  const placeboRows = traders.map((p, i) => ({ ...p, tvl_usd: shufTvl[i] }));
  const pc = ols(placeboRows);
  const pYs = placeboRows.map((p) => Math.log(p.mcap_usd as number));
  const pSs = placeboRows.reduce((s, p, i) => s + (pYs[i] - (pc.a + pc.b * Math.log(p.tvl_usd))) ** 2, 0);
  const placeboR2 = 1 - pSs / ssTot;
  const wfOf = (pred: (p: P) => number) => mean(wfTest.map((p) =>
    Math.abs(Math.log(p.mcap_usd as number) - Math.log(pred(p)))));
  return [
    { term: 'flat median mcap', loo: r4(looFlat), wf: r4(mean(flatErr)), verdict: 'rejected' },
    { term: 'mcap = TVL (1.0x)', loo: r4(looTvl), wf: r4(wfOf((p) => p.tvl_usd)), verdict: 'rejected' },
    { term: 'category multiple', loo: r4(looCat), wf: r4(wfOf((p) => p.tvl_usd * catMultiple(p.category))), verdict: 'diagnostic only' },
    { term: 'curve log-log (TVL)', loo: r4(looMae), wf: r4(mean(wfErr)), verdict: 'KEPT' },
    { term: 'curve + category offset', loo: r4(looCurveCat), wf: r4(wfOf((p) => launchOf(p.tvl_usd, wfCurve) * Math.exp(catOff.get(p.category ?? '—') ?? 0))), verdict: 'rejected' },
    { term: 'PLACEBO shuffled TVL', loo: null, wf: null, r2: r4(placeboR2), verdict: 'placebo ~0' },
  ];
}

// ---------- odds: O3a logistic + sibling, 50/50 category blend ----------
const dated = ALL.filter((p) => p.listed_at)
  .sort((x, y) => String(x.listed_at).localeCompare(String(y.listed_at)));
const medianAge = median(dated.map((p) => ageDays(p) as number));
const brand = (p: P) => p.name.split(/\s+/)[0].toLowerCase();
type Rates = { base: number; cat: Map<string, number>; sib: Map<string, P[]>; labelOf?: (p: P) => number };
function makeRates(train: P[], labels?: Map<P, number>): Rates {
  const lab = (p: P) => labels ? (labels.get(p) ?? 0) : (hasToken(p) ? 1 : 0);
  const base = mean(train.map(lab));
  const byCat = new Map<string, number[]>();
  for (const p of train) { const k = p.category ?? '—';
    byCat.set(k, [...(byCat.get(k) ?? []), lab(p)]); }
  const cat = new Map([...byCat].map(([k, v]) => [k, (v.reduce((s, x) => s + x, 0) + 8 * base) / (v.length + 8)]));
  const sib = new Map<string, P[]>();
  for (const p of train) sib.set(brand(p), [...(sib.get(brand(p)) ?? []), p]);
  return { base, cat, sib, labelOf: labels ? lab : undefined };
}
function features(p: P, rates: Rates): number[] {
  const age = ageDays(p) ?? medianAge;
  const sibs = (rates.sib.get(brand(p)) ?? []).filter((q) => q !== p);
  const sibRate = (sibs.reduce((s, q) => s + (rates.labelOf ? rates.labelOf(q) : (hasToken(q) ? 1 : 0)), 0) + 4 * rates.base) / (sibs.length + 4);
  const ch = Math.max(-0.5, Math.min(0.5, (p.change_7d ?? 0) / 100));
  return [1, Math.log(age + 30), Math.log(p.tvl_usd), ch,
    rates.cat.get(p.category ?? '—') ?? rates.base, sibRate];
}
function solve(A: number[][], g: number[]): number[] {
  const n = g.length, M = A.map((row, i) => [...row, g[i]]);
  for (let i = 0; i < n; i++) {
    let piv = i; for (let r = i; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[piv][i])) piv = r;
    [M[i], M[piv]] = [M[piv], M[i]];
    for (let r = 0; r < n; r++) if (r !== i) { const f = M[r][i] / M[i][i];
      for (let c = i; c <= n; c++) M[r][c] -= f * M[i][c]; }
  }
  return M.map((row, i) => row[n] / row[i]);
}
const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));
function fitLogistic(train: P[], cols: number[], labels?: number[]) {
  const rates = makeRates(train, labels ? new Map(train.map((p, i) => [p, labels[i]])) : undefined);
  const X = train.map((p) => cols.map((c) => features(p, rates)[c]));
  const y = labels ?? train.map((p) => (hasToken(p) ? 1 : 0));
  let beta = cols.map(() => 0);
  for (let it = 0; it < 100; it++) {
    const g = cols.map(() => 0), H = cols.map(() => cols.map(() => 0));
    X.forEach((xi, k) => { const pr = sigmoid(xi.reduce((s, x, i) => s + beta[i] * x, 0));
      const w = Math.max(pr * (1 - pr), 1e-9);
      xi.forEach((x, i) => { g[i] += x * (y[k] - pr);
        xi.forEach((x2, j) => { H[i][j] += w * x * x2; }); }); });
    cols.forEach((_, i) => { H[i][i] += 1e-6; g[i] -= 1e-6 * beta[i]; });
    const delta = solve(H, g);
    beta = beta.map((b, i) => b + delta[i]);
    if (Math.max(...delta.map(Math.abs)) < 1e-10) break;
  }
  return { beta, rates };
}
function oddsOf(p: P, fit: { beta: number[]; rates: Rates }, cols = [0, 1, 2, 3, 4, 5]) {
  const f = features(p, fit.rates);
  const logit = cols.reduce((s, c, i) => s + fit.beta[i] * f[c], 0);
  const pLog = sigmoid(logit);
  const catRate = fit.rates.cat.get(p.category ?? '—') ?? fit.rates.base;
  return { odds: 0.5 * pLog + 0.5 * catRate, pLogistic: pLog, catRate, logit, features: f };
}
const oddsTrain = dated.slice(0, 451), oddsTest = dated.slice(451);
const heldFit = fitLogistic(oddsTrain, [0, 1, 2, 3, 4, 5]);
const heldPred = oddsTest.map((p) => oddsOf(p, heldFit).odds);
const heldY = oddsTest.map((p) => (hasToken(p) ? 1 : 0));
const brier = mean(heldPred.map((p, i) => (p - heldY[i]) ** 2));
const logLoss = -mean(heldPred.map((p, i) => heldY[i] * Math.log(Math.max(p, 1e-12))
  + (1 - heldY[i]) * Math.log(Math.max(1 - p, 1e-12))));
function auc(pred: number[], y: number[]) {
  const pos = pred.filter((_, i) => y[i] === 1), neg = pred.filter((_, i) => y[i] === 0);
  let s = 0; for (const a of pos) for (const b of neg) s += a > b ? 1 : a === b ? 0.5 : 0;
  return s / (pos.length * neg.length);
}
const heldAuc = auc(heldPred, heldY);
function oddsLadder() {
  const variant = (cols: number[], blend: boolean) => {
    const fit = fitLogistic(oddsTrain, cols);
    const pred = oddsTest.map((p) => { const o = oddsOf(p, fit, cols);
      return blend ? o.odds : o.pLogistic; });
    return { brier: r4(mean(pred.map((p, i) => (p - heldY[i]) ** 2))), auc: r4(auc(pred, heldY)) };
  };
  const baseRate = mean(oddsTrain.map((p) => (hasToken(p) ? 1 : 0)));
  const catOnly = oddsTest.map((p) => heldFit.rates.cat.get(p.category ?? '—') ?? baseRate);
  const shufY = shuffled(oddsTrain.map((p) => (hasToken(p) ? 1 : 0)), 29);
  const placeboFit = fitLogistic(oddsTrain, [0, 1, 2, 3, 4, 5], shufY);
  const placeboPred = oddsTest.map((p) => oddsOf(p, placeboFit).odds);
  return [
    { term: 'base rate only', brier: r4(mean(heldY.map((y) => (baseRate - y) ** 2))), auc: 0.5, verdict: 'rejected' },
    { term: 'category rate only', brier: r4(mean(catOnly.map((p, i) => (p - heldY[i]) ** 2))), auc: r4(auc(catOnly, heldY)), verdict: 'blend half' },
    { term: 'logistic, no sibling', ...variant([0, 1, 2, 3, 4], true), verdict: 'rejected' },
    { term: 'logistic full, no blend', ...variant([0, 1, 2, 3, 4, 5], false), verdict: 'rejected' },
    { term: 'logistic+sibling, 50/50 blend', brier: r4(brier), auc: r4(heldAuc), verdict: 'KEPT' },
    { term: 'PLACEBO shuffled labels', brier: r4(mean(placeboPred.map((p, i) => (p - heldY[i]) ** 2))), auc: r4(auc(placeboPred, heldY)), verdict: 'placebo ~0.5' },
  ];
}
const fullFit = fitLogistic(dated, [0, 1, 2, 3, 4, 5]);
// Calibration by decile (full fit) + Platt diagnostic on held-out.
const calibPairs = dated.map((p) => ({ pred: oddsOf(p, fullFit).odds, y: hasToken(p) ? 1 : 0 }))
  .sort((x, y) => x.pred - y.pred);
const calibration = Array.from({ length: 10 }, (_, d) => {
  const slice = calibPairs.slice(Math.floor(d * calibPairs.length / 10),
    Math.floor((d + 1) * calibPairs.length / 10));
  return { decile: d + 1, n: slice.length, predicted: r4(mean(slice.map((s) => s.pred))),
    observed: r4(mean(slice.map((s) => s.y))) };
});
function platt() { // y ~ sigmoid(a + b*logit(p)) on held-out split
  const xs = heldPred.map((p) => Math.log(Math.min(0.999, Math.max(0.001, p))
    / (1 - Math.min(0.999, Math.max(0.001, p)))));
  let a = 0, b = 1;
  for (let it = 0; it < 50; it++) {
    let ga = 0, gb = 0, haa = 0, hab = 0, hbb = 0;
    xs.forEach((x, i) => { const pr = sigmoid(a + b * x), w = Math.max(pr * (1 - pr), 1e-9);
      ga += heldY[i] - pr; gb += x * (heldY[i] - pr);
      haa += w; hab += w * x; hbb += w * x * x; });
    const det = haa * hbb - hab * hab;
    const da = (hbb * ga - hab * gb) / det, db = (haa * gb - hab * ga) / det;
    a += da; b += db; if (Math.abs(da) + Math.abs(db) < 1e-10) break;
  }
  const recal = xs.map((x) => sigmoid(a + b * x));
  return { intercept: r4(a), slope: r4(b),
    brier_before: r4(brier), brier_after: r4(mean(recal.map((p, i) => (p - heldY[i]) ** 2))) };
}

// ---------- farm economics ----------
const GAS: Record<string, number> = { Ethereum: 0.078, Arbitrum: 0.0045, Base: 0.0015 };
const TICKETS = [500, 2000, 5000, 7500, 10000];
function farm(p: P, odds: number, launch: number, ticket: number) {
  const gross = odds * 0.9 * 0.8 * 0.07 * launch * (ticket / p.tvl_usd);
  const gas = 4 * (GAS[p.chains[0]] ?? 0.005);
  const cost = 0.5 + gas + 0.05 * (12 / 52) * ticket;
  const net = gross - cost;
  return { ticket, gross: r2(gross), cost: r2(cost), gas: r4(gas), net: r2(net),
    net_per_hour: r2(net / 3), clears_bar: net >= 20 && net / 3 >= 5 };
}
function verdictAt(p: P, odds: number, launch: number, ticket: number) {
  if (farm(p, odds, launch, ticket).clears_bar) return 'FARM';
  let clearsSomewhere = false;
  for (let t = 500; t <= 25000; t += 100) if (farm(p, odds, launch, t).clears_bar) { clearsSomewhere = true; break; }
  return clearsSomewhere || farm(p, odds, launch, 10000).net > 0 ? 'THIN' : 'SKIP';
}
function smallestClearing(p: P, odds: number, launch: number, cap: number) {
  for (let t = 500; t <= cap; t += 100) if (farm(p, odds, launch, t).clears_bar) return t;
  return null;
}
const STEP_TIMES = [15, 20, 25, 20, 15, 25, 20, 15, 15, 10]; // sums to 180
function farmSteps(p: P, odds: number, launch: number, dStar: number | null) {
  const ticket = dStar ?? 7500, chain = p.chains[0] ?? 'its main chain';
  const f = farm(p, odds, launch, ticket);
  const tier = ticket < 1000 ? ' Warning: under the $1,000 tier-1 floor many points programs use.' : '';
  const steps = [
    `Research ${p.name}: confirm it still records no token, read its docs and points rules, note snapshot hints. Cost $0.00, ${STEP_TIMES[0]} min.`,
    `Fund a fresh wallet on ${chain} with $${ticket.toLocaleString('en-US')} plus gas buffer via CEX withdrawal ($0.50 fee). Cost $0.50, ${STEP_TIMES[1]} min.`,
    `Deposit $${ticket.toLocaleString('en-US')} into ${p.name} on ${chain} in one transaction; screenshot the position.${tier} Cost $${(f.gas / 4).toFixed(4)} gas, ${STEP_TIMES[2]} min.`,
    `Use the core product weekly (swap/lend/stake as designed) so activity looks organic, not a passive park. Cost $${(f.gas / 4).toFixed(4)} gas, ${STEP_TIMES[3]} min.`,
    `Join ${p.name} community channels and complete any official quests or testnet tasks tied to points. Cost $0.00, ${STEP_TIMES[4]} min.`,
    `Hold 12 weeks; check TVL and points balance weekly, top up only if dilution stays acceptable. Opportunity cost $${(0.05 * 12 / 52 * ticket).toFixed(2)} at 5% APR, ${STEP_TIMES[5]} min total.`,
    `Watch for a token announcement from official channels only; ignore impersonator claim links. Cost $0.00, ${STEP_TIMES[6]} min.`,
    `If a drop is announced, verify eligibility and claim window on the official site before signing anything. Cost $${(f.gas / 4).toFixed(4)} gas, ${STEP_TIMES[7]} min.`,
    `Claim and decide hold vs sell against the implied launch value; expected gross at this ticket is $${f.gross.toFixed(2)} before costs. Cost $${(f.gas / 4).toFixed(4)} gas, ${STEP_TIMES[8]} min.`,
    `Withdraw remaining capital, log actual net vs the $${f.net.toFixed(2)} expected net, and recycle into the next FARM row. Cost $0.00, ${STEP_TIMES[9]} min.`,
  ];
  return steps.map((text, i) => ({ step: i + 1, text, minutes: STEP_TIMES[i] }));
}

// ---------- board rows ----------
type Row = ReturnType<typeof buildRow>;
function buildRow(p: P) {
  const launch = launchOf(p.tvl_usd);
  const o = oddsOf(p, fullFit);
  const implied = o.odds * launch;
  const rf = rangeFactors(p.category);
  const dStar = smallestClearing(p, o.odds, launch, 10000);
  const farmFrom = smallestClearing(p, o.odds, launch, 25000);
  const tickets = TICKETS.map((t) => farm(p, o.odds, launch, t));
  const at7500 = tickets[3];
  return {
    slug: p.slug, name: p.name, category: p.category, chains: p.chains,
    tvl_usd: p.tvl_usd, change_7d: p.change_7d, listed_at: p.listed_at,
    age_days: ageDays(p) ?? medianAge, age_imputed: p.listed_at === null,
    launch_usd: Math.round(launch), odds: r4(o.odds), p_logistic: r4(o.pLogistic),
    cat_rate: r4(o.catRate), sibling_rate: r4(o.features[5]), logit: r4(o.logit),
    implied_usd: Math.round(implied), implied_value_usd: Math.round(implied),
    range80_low_usd: Math.round(launch * rf.lo80), range80_high_usd: Math.round(launch * rf.hi80),
    range50_low_usd: Math.round(launch * rf.lo50), range50_high_usd: Math.round(launch * rf.hi50),
    range_n: rf.n, cat_multiple_launch_usd: Math.round(p.tvl_usd * catMultiple(p.category)),
    verdict: verdictAt(p, o.odds, launch, 7500),
    net_7500: at7500.net, gross_7500: at7500.gross, cost_7500: at7500.cost,
    net_10000: tickets[4].net, d_star: dStar, farm_from: farmFrom,
    tier_flag: (dStar ?? 7500) < 1000, tickets,
    farm_steps: farmSteps(p, o.odds, launch, dStar),
    _launch: launch, _odds: o.odds, _implied: implied, _p: p,
  };
}
let rows = eligible.map(buildRow).sort((x, y) => y._implied - x._implied);
const logMin = Math.log(rows[rows.length - 1]._implied), logMax = Math.log(rows[0]._implied);
// Bootstrap rank ranges: 200 seeded resamples; curve + odds refit and
// shrunk category/sibling rates recomputed per resample (v13 fix).
const rankSamples = new Map<string, number[]>(rows.map((r) => [r.slug, []]));
{
  const rand = rng(20261114);
  for (let s = 0; s < 200; s++) {
    const resample = <T,>(v: T[]) => v.map(() => v[Math.floor(rand() * v.length)]);
    const c = ols(resample(traders));
    const fit = fitLogistic(resample(dated), [0, 1, 2, 3, 4, 5]);
    const scored = eligible.map((p) => ({ slug: p.slug,
      ev: oddsOf(p, fit).odds * launchOf(p.tvl_usd, c) }))
      .sort((x, y) => y.ev - x.ev);
    scored.forEach((r, i) => rankSamples.get(r.slug)?.push(i + 1));
  }
}
const finalRows = rows.map((r, i) => {
  const samples = rankSamples.get(r.slug) ?? [i + 1];
  const { _launch, _odds, _implied, _p, ...pub } = r;
  return { rank: i + 1, ...pub,
    score: r2(100 * (Math.log(_implied) - logMin) / (logMax - logMin)),
    rank_p10: quantile(samples, 0.1), rank_p90: quantile(samples, 0.9) };
});
type FinalRow = typeof finalRows[number];

// ---------- portfolio aggregates (plain sums of board rows) ----------
const exactBySlug = new Map(rows.map((r) => [r.slug, r]));
function portfolio(sel: FinalRow[], ticket: number) {
  const parts = sel.map((r) => { const e = exactBySlug.get(r.slug) as Row;
    return farm(e._p, e._odds, e._launch, ticket); });
  const net = parts.reduce((s, f) => s + f.net, 0);
  const gross = parts.reduce((s, f) => s + f.gross, 0);
  const capital = sel.length * ticket;
  return { rows: sel.length, ticket, capital_usd: capital, gross_usd: r2(gross),
    costs_usd: r2(gross - net), net_usd: r2(net),
    net_per_1000_capital: capital ? r2(net / capital * 1000) : 0,
    roi_per_cycle_pct: capital ? r2(net / capital * 100) : 0,
    names: sel.map((r) => r.name) };
}
const farm7500 = finalRows.filter((r) => r.verdict === 'FARM');
const farmAt = (t: number) => finalRows.filter((r) => { const e = exactBySlug.get(r.slug) as Row;
  return farm(e._p, e._odds, e._launch, t).clears_bar; });
const netPositive7500 = finalRows.filter((r) => r.net_7500 > 0);
const top5Farm = [...farm7500].sort((x, y) => y.net_7500 - x.net_7500).slice(0, 5);
const ticketLadder = [500, 1000, 2000, 5000, 7500, 10000, 15000, 25000].map((t) => {
  const sel = farmAt(t); const agg = portfolio(sel, t);
  return { ticket: t, farm_rows: sel.length, net_usd: agg.net_usd, capital_usd: agg.capital_usd };
});
const nearMiss = finalRows.filter((r) => r.verdict === 'THIN');
const aggregates = {
  farm_7500: portfolio(farm7500, 7500),
  farm_10000: portfolio(farmAt(10000), 10000),
  net_positive_7500: portfolio(netPositive7500, 7500),
  top5_farm_7500: portfolio(top5Farm, 7500),
  ticket_ladder: ticketLadder,
  near_miss: { rows: nearMiss.length,
    clears_above_10000: nearMiss.filter((r) => r.farm_from !== null && r.farm_from > 10000).length,
    names: nearMiss.map((r) => r.name) },
  verdict_counts_7500: { FARM: farm7500.length, THIN: nearMiss.length,
    SKIP: finalRows.filter((r) => r.verdict === 'SKIP').length },
};
const bestFarms = [...finalRows].sort((x, y) => y.net_7500 - x.net_7500).slice(0, 6);
const decision = {
  farm_first: [...farm7500].sort((x, y) => y.net_7500 - x.net_7500).slice(0, 5)
    .map((r) => ({ name: r.name, net_7500: r.net_7500, net_per_hour: r2(r.net_7500 / 3),
      d_star: r.d_star, odds: r.odds })),
  do_not_farm: finalRows.filter((r) => r.verdict === 'SKIP').slice(0, 5)
    .map((r) => ({ name: r.name, rank: r.rank, implied_usd: r.implied_usd, net_7500: r.net_7500,
      reason: r.tvl_usd > 200_000_000 ? 'TVL dilution: ticket is a rounding error'
        : r.odds < 0.25 ? 'launch odds too low to carry costs' : 'expected gross under farm costs' })),
};

const model = {
  curve: { a: r4(curve.a), b: r4(curve.b), r2: r4(rSquared), n: traders.length,
    loo_mae: r4(looMae), wf_mae: r4(mean(wfErr)), wf_median: r4(median(wfErr)),
    wf_miss_multiple: r2(Math.exp(median(wfErr))), flat_median: r4(median(flatErr)),
    flat_miss_multiple: r2(Math.exp(median(flatErr))),
    wf_p75_multiple: r2(Math.exp(quantile(wfErr, 0.75))),
    wf_p90_multiple: r2(Math.exp(quantile(wfErr, 0.9))),
    wf_train: wfTrain.length, wf_test: wfTest.length },
  odds: { beta: fullFit.beta.map(r4), base_rate: r4(fullFit.rates.base), n_dated: dated.length,
    median_age_days: medianAge, held_out: { train: oddsTrain.length, test: oddsTest.length,
      brier: r4(brier), log_loss: r4(logLoss), auc: r4(heldAuc) },
    calibration, platt_diagnostic: platt() },
  ladders: { value: valueLadder(), odds: oddsLadder() },
  ranges: { blind_wf_coverage80: `${cov80}/${wfTest.length}`, blind_wf_coverage50: `${cov50}/${wfTest.length}` },
  farm: { bar: 'net >= $20 and net/hr >= $5 at 3.0h per farm', tickets: TICKETS,
    gross_formula: 'odds x 0.9 sybil x 0.8 realization x 7% drop share x launch x ticket/TVL',
    costs: '$0.50 CEX + 4-tx gas (first chain) + 5% APR x 12/52 x ticket' },
  bootstrap: { resamples: 200, method: 'seeded resample of traders + dated protocols; curve, odds and shrunk category/sibling rates refit per resample; rank p10-p90' },
  accounting: { snapshot_protocols: ALL.length, board_rows: finalRows.length,
    watchlist: snap.watchlist.length,
    watchlist_covered: snap.watchlist.filter((s: string) => finalRows.some((r) => r.slug === s)).length,
    excluded_by_reason: reasonCounts, off_list: offList, never_ranked: neverRanked },
  portfolio: aggregates, decision,
  integrity: { deterministic: true, network: false, model_changed_vs_v12: false },
};
const board = { as_of: AS_OF, source: snap.source, rows: finalRows, model };

// ---------- dashboard data (compact arrays; see dashboard/app.js) ----------
const cats = [...new Set(finalRows.map((r) => r.category ?? '—'))].sort();
const chains = [...new Set(finalRows.map((r) => r.chains[0] ?? '—'))].sort();
const r3 = (x: number) => Math.round(x * 1000) / 1000;
const slugify = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const stripNames = (o: unknown): unknown => Array.isArray(o) ? o.map(stripNames)
  : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o as object)
    .filter(([k]) => k !== 'names').map(([k, v]) => [k, stripNames(v)])) : o;
const dashData = {
  asOf: AS_OF,
  cats, chains,
  // [slugOrEmpty,name,catIdx,chainIdx,tvlK,launchK,odds,impliedK,lo80x,hi80x,
  //  rankLo,rankHi,verdictIdx,net7500,gross7500,dStar,farmFrom,age,change7d,catRate,sibRate]
  // Nets at other tickets are derived in app.js from gross7500 + stated costs.
  rows: finalRows.map((r) => [slugify(r.name) === r.slug ? '' : r.slug, r.name,
    cats.indexOf(r.category ?? '—'), chains.indexOf(r.chains[0] ?? '—'),
    Math.round(r.tvl_usd / 1000), Math.round(r.launch_usd / 1000),
    r3(r.odds), Math.round(r.implied_usd / 1000),
    r2(r.range80_low_usd / r.launch_usd), r2(r.range80_high_usd / r.launch_usd),
    r.rank_p10, r.rank_p90, ['FARM', 'THIN', 'SKIP'].indexOf(r.verdict),
    r.net_7500, r.gross_7500, r.d_star, r.farm_from,
    r.age_days, r.change_7d === null ? 0 : r2(r.change_7d),
    r3(r.cat_rate), r3(r.sibling_rate), r.net_10000]),
  model: {
    curve: model.curve, odds: { beta: model.odds.beta, held: model.odds.held_out,
      calibration: calibration.map((d) => [d.predicted, d.observed]),
      platt: model.odds.platt_diagnostic },
    ladders: model.ladders, ranges: model.ranges, accounting: model.accounting,
    portfolio: stripNames(aggregates), decision,
    bestFarms: bestFarms.map((r) => [r.name, r.net_7500, r.net_10000, r.odds, r.d_star]),
  },
  scatter: traders.map((p) => [r2(Math.log10(p.tvl_usd)), r2(Math.log10(p.mcap_usd as number))]),
  live: [...traders].sort((x, y) => (y.mcap_usd as number) - (x.mcap_usd as number)).slice(0, 12)
    .map((p) => [p.name, p.symbol, Math.round((p.mcap_usd as number) / 1e6),
      Math.round(p.tvl_usd / 1e6), p.category]),
  excludedTop: neverRanked.map((e) => [e.name, Math.round(e.tvl_usd / 1e6), e.reason]),
};

// ---------- write outputs ----------
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'board.json'), JSON.stringify(board));
writeFileSync(join(OUT, 'excluded.json'), JSON.stringify(excluded));
cpSync(join(HERE, 'dashboard'), join(OUT, 'dashboard'), { recursive: true });
cpSync(join(HERE, 'screenshots'), join(OUT, 'screenshots'), { recursive: true });
writeFileSync(join(OUT, 'dashboard', 'data.js'), `window.RADAR=${JSON.stringify(dashData)};`);
const dossier = buildDossier(OUT, { text_max_bytes: 65536,
  screenshots: { max: 3, max_bytes: 524288 },
  dashboard: { max_files: 8, max_bytes: 65536 } });
writeFileSync(join(OUT, 'dossier.json'), dossier);
console.log(`radar-13: ${finalRows.length} rows, FARM ${aggregates.verdict_counts_7500.FARM}`
  + ` THIN ${aggregates.verdict_counts_7500.THIN} SKIP ${aggregates.verdict_counts_7500.SKIP}`
  + `, portfolio +$${aggregates.farm_7500.net_usd} on $${aggregates.farm_7500.capital_usd}`);
