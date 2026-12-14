# token-radar v13

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/kalidefi420-lang/token-radar-01-v13/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/kalidefi420-lang/token-radar-01-v13/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar that ranks every DefiLlama protocol that still
records no token by what its launch could be worth — expected implied
value = launch odds × implied launch mcap — and shows what farming
each one would actually net. Entry for make.fun's "Build the best
token launch radar" bounty (token-radar-01). V13 is a focused
dashboard/evidence evolution of v12; the model is unchanged.

## Headline numbers (all plain sums of board rows, capital stated)

- 15 of 198 board rows clear the FARM bar (net ≥ $20 and ≥ $5/hr at
  3.0h per farm) at a $7,500 ticket. Farming all 15 at $7,500 each
  ($112,500 capital) → **+$612.66 expected net** (gross $1,918.85,
  costs $1,306.19; +$5.45 per $1k capital, 0.54% per 12-week cycle).
- Top-5 FARM only ($37,500 capital) → +$329.64. All 24 net-positive
  rows at $7,500 ($180,000) → +$696.87. At $10,000: 18 FARM →
  +$887.16 on $180,000.
- Best single farm: MetalX Swap, +$84.57 net at $7,500, +$112.93 at
  $10,000, D* (smallest ticket clearing the bar) $1,900, odds 81%.
- The top 13 by implied value are all SKIP at $7,500 — TVL dilution.
  The money is in small-TVL, high-odds rows. No FARM is manufactured:
  the $20 bar is unchanged and SKIP is never relabelled.

## Model (unchanged from v12)

- **Pricing:** curve-only OLS log(mcap) = 6.9646 + 0.5223·log(TVL) on
  the 128 trading protocols (R² 0.1939). LOO mean abs log-error
  1.5959; walk-forward (train 66 oldest dated traders, test 29
  youngest) mean 1.6987, median miss ×3.41 vs flat-median ×3.77 —
  weak, measured, and still beats flat. Conformal ranges from LOO
  residuals; blind 80%-interval coverage 21/29, P25–P75 13/29.
- **Odds:** logistic (age, TVL, 7d change, shrunk category rate,
  sibling-brand rate) blended 50/50 with the shrunk category rate.
  Held-out time split (fit oldest 451, test youngest 194): Brier
  0.1916, log-loss 0.5670, AUC 0.7275. Calibration by decile is on
  the cover; it under-predicts the top deciles, stated plainly, with
  a held-out Platt diagnostic (Brier 0.1916 → 0.1894 if recalibrated;
  diagnostic only, farm odds unchanged).
- **Evidence ladders with placebos:** pricing and odds term tables on
  the cover include seeded placebo rows — shuffled TVL (R² 0.0117)
  and shuffled labels (AUC 0.5367) — so kept terms are visibly signal.
- **Farm math:** gross = odds × 0.9 sybil × 0.8 realization × 7% drop
  share × launch × ticket/TVL. Costs = $0.50 CEX withdrawal + 4-tx
  gas on the first chain + 5% APR × 12/52 × ticket. 3.0h per farm.
  THIN = clears the bar at some ticket ≤ $25,000 or net-positive at
  $10,000 (9 near-miss rows at $7,500, 3 clearing only above $10,000).
- **Rank ranges:** 200 seeded bootstrap refits with curve, odds and
  shrunk category/sibling rates recomputed per resample (USDD 1–3).
- **Accounting:** all 758 snapshot protocols accounted — records a
  token 416, excluded category 128, version marker 11, wrapped/staked
  word 5, on board 198; watchlist coverage 40/40; largest excluded
  named in NEVER RANKED (Binance CEX $116B, OKX $26B, Lido $19B).

## Dashboard

Board (26 rows in frame) with evidence rail (ladders, placebos,
calibration, accounting, walk-forward), best-farms strip, decision
strip (farm-first / do-not-farm), detail view (receipt, waterfall,
odds logit build-up, labelled scatter, peers, five tickets, What-If
sandbox, 10-step farm plan), farm list (24 FARM+THIN rows, portfolio
cards, FARM-by-ticket ladder), Model / Ledger / Live tokens tabs,
CSV/JSON export, ticket/filter/sort/search controls.

## Run

Node 22+ stdlib only, no network/clock/randomness (seeded bootstrap);
two runs byte-identical. Input: `--input`, else `MAKEFUN_INPUT_DIR`,
else `./input/snapshot.json`, else `/input/snapshot.json`. Output:
`--output`, else `MAKEFUN_OUTPUT_DIR`, else `/output`. Writes
board.json, excluded.json, dashboard/ (+ data.js), screenshots/,
dossier.json via vendor/makefun-board.ts.
