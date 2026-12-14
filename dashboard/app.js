// Token Radar v13. Every number is a board row or a plain sum of board
// rows; aggregates state their capital. FARM bar $20 / $5-per-hr fixed.
const D = window.RADAR, M = D.model, P = M.portfolio;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const money = (x) => (x < 0 ? '-$' : '+$') + Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usd = (x) => '$' + Math.round(x).toLocaleString('en-US');
const big = (k) => k >= 1e6 ? '$' + (k / 1e6).toFixed(k >= 1e7 ? 0 : 1) + 'B'
  : k >= 1000 ? '$' + (k / 1000).toFixed(k >= 10000 ? 0 : 1) + 'M' : '$' + Math.round(k) + 'k';
const pct = (x) => Math.round(x * 100) + '%';
// Row array layout (see main.ts dashData).
const slugify = (n) => n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const GAS = { Ethereum: 0.078, Arbitrum: 0.0045, Base: 0.0015 };
const R = D.rows.map((a, i) => ({ rank: i + 1, slug: a[0] || slugify(a[1]), name: a[1],
  cat: D.cats[a[2]], chain: D.chains[a[3]], tvlK: a[4], launchK: a[5], odds: a[6],
  impliedK: a[7], lo80: a[8], hi80: a[9], rankLo: a[10], rankHi: a[11],
  verdict: ['FARM', 'THIN', 'SKIP'][a[12]], net7500: a[13], gross7500: a[14],
  dStar: a[15], farmFrom: a[16], age: a[17], ch: a[18], catRate: a[19], sibRate: a[20],
  net10000: a[21] }));
// Net at other tickets: gross scales with ticket, costs are the stated formula.
const netAt = (r, t) => t === 7500 ? r.net7500 : t === 10000 ? r.net10000
  : Math.round((r.gross7500 * t / 7500 - (0.5 + 4 * (GAS[r.chain] ?? 0.005)
    + 0.05 * 12 / 52 * t)) * 100) / 100;
const verdictAt = (r, t) => netAt(r, t) >= 20 ? 'FARM'
  : (r.farmFrom !== null || r.net10000 > 0) ? 'THIN' : 'SKIP';
const tag = (v) => `<span class="tag ${v}">${v}</span>`;
const netCell = (x) => `<span class="${x >= 0 ? 'pos' : 'neg'}">${money(x)}</span>`;
let ticket = 7500, filter = 'ALL', query = '', sortKey = 'rank';

function header() {
  const f = P.farm_7500;
  $('#top').innerHTML = `<div><h1>TOKEN <span>RADAR</span> v13</h1>
    <div class="sub">Which pre-token protocol is worth farming next — and what do I do about it?
    198 ranked by expected implied value (launch odds x implied launch mcap), snapshot ${D.asOf}.</div></div>
    <div class="hero"><b>${money(f.net_usd)}</b>
    <div>expected net farming all ${f.rows} FARM rows at $7,500 each<br>
    ${usd(f.capital_usd)} capital · ${money(f.net_per_1000_capital)} per $1k · ${f.roi_per_cycle_pct}% per 12-wk cycle</div></div>`;
  const route = location.hash.replace('#', '').split('/')[0] || 'board';
  $('#tabs').innerHTML = [['board', 'Board'], ['filtered', 'Farm list'], ['model', 'Model'],
    ['ledger', 'Ledger'], ['live', 'Live tokens']]
    .map(([k, label]) => `<a href="#${k}" class="${route === k || (k === 'board' && route === 'detail') ? 'on' : ''}">${label}</a>`).join('');
  $('#foot').textContent = 'Top-13 by implied value are all SKIP at $7,500 (TVL dilution) — '
    + 'the money is in small-TVL, high-odds rows. Model unchanged from v12. '
    + 'Expected values, not promises.';
}
function kpis() {
  const c = M.curve, h = M.odds.held, a = M.accounting, v = P.verdict_counts_7500;
  const tile = (b, s, cls = '') => `<div class="kpi ${cls}"><b>${b}</b><span>${s}</span></div>`;
  return `<div class="kpis">
    ${tile(`${v.FARM} of 198`, `worth farming @$7,500 · ${money(P.farm_7500.net_usd)} portfolio`, 'good')}
    ${tile(`${h.brier} / ${h.auc}`, 'odds Brier / AUC, held-out time split')}
    ${tile(`${M.ranges.blind_wf_coverage80}`, '80% range coverage, blind walk-forward')}
    ${tile(`${a.watchlist_covered}/${a.watchlist}`, 'watchlist coverage · 758 accounted')}
    ${tile(`x${c.wf_miss_multiple}`, `median WF miss — flat median is x${c.flat_miss_multiple}, curve beats flat`, 'warn')}
    ${tile(`${P.farm_10000.rows} FARM`, `at $10,000 ticket · ${money(P.farm_10000.net_usd)} on ${usd(P.farm_10000.capital_usd)}`, 'good')}
  </div>`;
}
function bestStrip() {
  const cards = M.bestFarms.map(([name, net, net10, odds, d], i) => `
    <div class="card ${i === 0 ? 'lead' : ''}"><span>#${i + 1} farm · ${esc(name)} · odds ${pct(odds)}</span>
    <b>${money(net)}</b><span>net @$7,500${i === 0 ? ` · ${money(net10)} @$10,000` : ''} · D* ${d ? usd(d) : '—'}</span></div>`).join('');
  return `<div class="strip">${cards}</div>`;
}
function ladderTable(title, rows, cols) {
  return `<h3>${title}</h3><table class="ladder">${rows.map((r) => `<tr>
    <td class="${r.verdict === 'KEPT' ? 'kept' : r.term.startsWith('PLACEBO') ? 'placebo' : ''}">${esc(r.term)}</td>
    ${cols.map((c) => `<td class="num">${r[c] === null || r[c] === undefined ? '—' : r[c]}</td>`).join('')}
    <td class="${r.verdict === 'KEPT' ? 'kept' : 'rej'}">${esc(r.verdict)}</td></tr>`).join('')}</table>`;
}
function calibration() {
  const cal = M.odds.calibration, pl = M.odds.platt;
  const bars = cal.map((d, i) => `<div title="decile ${i + 1}: predicted ${d[0]}, observed ${d[1]}">
    <i class="p" style="height:${Math.round(d[0] * 100)}%"></i>
    <i class="o" style="height:${Math.round(d[1] * 100)}%"></i></div>`).join('');
  return `<h3>Odds calibration by decile (n=645) — pale predicted, dark observed</h3>
    <div class="cal">${bars}</div>
    <div class="small">Under-predicts the top deciles, stated plainly. Held-out Platt diagnostic:
    intercept ${pl.intercept}, slope ${pl.slope}; Brier ${pl.brier_before} → ${pl.brier_after} if recalibrated
    (diagnostic only — farm odds unchanged).</div>`;
}
function accounting() {
  const a = M.accounting, total = a.snapshot_protocols;
  const colors = ['#2b6cb0', '#9a5b00', '#7a5200', '#a33b2a', '#5a6a78', '#333'];
  const parts = [...a.off_list.map((o) => [o.reason, o.count]), ['ON BOARD', a.board_rows]];
  const bar = parts.map(([, n], i) => `<i style="width:${n / total * 100}%;background:${colors[i % colors.length]}"></i>`).join('');
  const legend = parts.map(([k, n]) => `${esc(k)} ${n}`).join(' · ');
  const never = a.never_ranked.slice(0, 4).map((e) => `${esc(e.name)} ${big(e.tvl_usd / 1000)}`).join(', ');
  return `<h3>758 protocols accounted — nobody silently dropped</h3>
    <div class="acct">${bar}</div><div class="legend">${legend}</div>
    <div class="small"><b>NEVER RANKED</b> (largest excluded): ${never}. Off-list by reason in Ledger tab.</div>`;
}
function wfStrip() {
  const c = M.curve;
  const row = (label, x, cls) => `<div class="wf"><span style="width:118px">${label}</span>
    <div class="bar"><i class="${cls}" style="width:${Math.min(100, x / 8 * 100)}%"></i></div><b>x${x}</b></div>`;
  return `<h3>Walk-forward miss distribution (train 66 / test 29 dated traders)</h3>
    ${row('curve median', c.wf_miss_multiple, 'blue')}${row('flat median', c.flat_miss_multiple, 'red')}
    <div class="small">Mean abs log error ${c.wf_mae} (curve) vs LOO ${c.loo_mae}; 80% intervals covered
    ${M.ranges.blind_wf_coverage80} blind. Worked example: $100M TVL → implied launch
    ${big(Math.exp(c.a + c.b * Math.log(1e8)) / 1000)} with a wide conformal range around it.
    Wide, measured, and priced into the farm math — not hidden.</div>`;
}
function evidenceRail() {
  return `<div>
    <div class="panel"><h2>Evidence — what survived testing</h2>
      ${ladderTable('Pricing terms (mean abs log error: LOO / walk-forward)', M.ladders.value, ['loo', 'wf'])}
      ${ladderTable('Odds terms (held-out Brier / AUC)', M.ladders.odds, ['brier', 'auc'])}
      <div class="small">Placebo rows are seeded shuffles: shuffled TVL explains ~0 variance,
      shuffled labels give AUC ~0.5 — the kept terms are signal, not fitting noise.</div></div>
    <div class="panel">${calibration()}</div>
    <div class="panel">${accounting()}${wfStrip()}</div>
  </div>`;
}
function boardRows() {
  let rows = R.filter((r) => (filter === 'ALL' || verdictAt(r, ticket) === filter)
    && (r.name + r.cat + r.chain).toLowerCase().includes(query.toLowerCase()));
  if (sortKey === 'net') rows = [...rows].sort((x, y) => netAt(y, ticket) - netAt(x, ticket));
  if (sortKey === 'odds') rows = [...rows].sort((x, y) => y.odds - x.odds);
  return rows;
}
function boardTable(rows, limit) {
  const maxImp = R[0].impliedK, maxNet = Math.max(...R.map((r) => Math.abs(netAt(r, ticket))));
  const body = rows.slice(0, limit).map((r) => `<tr>
    <td class="num">${r.rank}</td>
    <td class="proto"><a href="#detail/${r.slug}"><b>${esc(r.name)}</b></a>
      <span class="small">${esc(r.cat)} · ${esc(r.chain)}</span></td>
    <td class="num">${big(r.tvlK)}</td>
    <td class="num"><span class="bar wide"><i class="blue" style="width:${Math.max(3, r.impliedK / maxImp * 100)}%"></i></span>
      <b>${big(r.impliedK)}</b> <span class="small">${big(r.launchK * r.lo80)}–${big(r.launchK * r.hi80)}</span></td>
    <td class="num"><span class="bar"><i style="width:${r.odds * 100}%"></i></span> <b>${pct(r.odds)}</b></td>
    <td class="num">${r.rankLo}–${r.rankHi}</td>
    <td>${tag(verdictAt(r, ticket))}</td>
    <td class="num"><span class="bar wide"><i class="${netAt(r, ticket) >= 0 ? '' : 'red'}"
      style="width:${Math.max(2, Math.abs(netAt(r, ticket)) / maxNet * 100)}%"></i></span> ${netCell(netAt(r, ticket))}</td>
    <td class="num">${r.dStar ? usd(r.dStar) : '—'}</td></tr>`).join('');
  return `<table><thead><tr><th class="num">#</th><th>Protocol</th><th class="num">TVL</th>
    <th class="num">Implied EV (odds x launch)</th><th class="num">Odds</th><th class="num">Rank p10–p90</th>
    <th>Verdict</th><th class="num">Net @${usd(ticket)}</th><th class="num">D*</th></tr></thead>
    <tbody>${body}</tbody></table>`;
}
function controls() {
  const v = P.verdict_counts_7500;
  const counts = { ALL: 198, FARM: R.filter((r) => verdictAt(r, ticket) === 'FARM').length,
    THIN: R.filter((r) => verdictAt(r, ticket) === 'THIN').length,
    SKIP: R.filter((r) => verdictAt(r, ticket) === 'SKIP').length };
  return `<div class="controls">
    ${['ALL', 'FARM', 'THIN', 'SKIP'].map((k) => `<button class="chip ${filter === k ? 'on' : ''}" data-filter="${k}">${k} ${counts[k]}</button>`).join('')}
    <label class="small">ticket <select id="ticket">${[500, 2000, 5000, 7500, 10000]
      .map((t) => `<option ${t === ticket ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <label class="small">sort <select id="sort">${[['rank', 'implied EV'], ['net', 'net $'], ['odds', 'odds']]
      .map(([k, l]) => `<option value="${k}" ${k === sortKey ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <input id="q" placeholder="search" value="${esc(query)}" size="13">
    <button class="act" id="csv">CSV</button><button class="act" id="json">JSON</button>
    <span class="small">D* clears $20/$5-hr bar · THIN ${v.THIN} near-miss</span></div>`;
}
function decisionStrip() {
  const d = M.decision;
  return `<div class="two">
    <div class="panel"><h2>Farm these first (by net/hr @$7,500)</h2><table>${d.farm_first.map((r) =>
      `<tr><td><b>${esc(r.name)}</b></td><td class="num">${netCell(r.net_7500)}</td>
       <td class="num">${money(r.net_per_hour)}/hr</td><td class="num">D* ${r.d_star ? usd(r.d_star) : '—'}</td>
       <td class="num">odds ${pct(r.odds)}</td></tr>`).join('')}</table></div>
    <div class="panel"><h2>Do not farm — top implied, still SKIP</h2><table>${d.do_not_farm.map((r) =>
      `<tr><td><b>#${r.rank} ${esc(r.name)}</b></td><td class="num">${big(r.implied_usd / 1000)} EV</td>
       <td class="num">${netCell(r.net_7500)}</td><td class="small">${esc(r.reason)}</td></tr>`).join('')}</table></div>
  </div>`;
}
function viewBoard() {
  $('#app').innerHTML = `${kpis()}${bestStrip()}
    <div class="grid"><div><div class="panel"><h2>Board — ranked by expected implied value</h2>
      ${controls()}<div id="rows">${boardTable(boardRows(), 26)}</div>
      <div class="small">First 26 of ${boardRows().length} — filter, search or export for all 198.
      Rank p10–p90: 200 seeded bootstrap refits, rates recomputed per resample.
      Implied range shown is the launch 80% conformal range.</div></div>${decisionStrip()}</div>
      ${evidenceRail()}</div>`;
  wireControls();
}
function wireControls() {
  document.querySelectorAll('[data-filter]').forEach((b) => b.onclick = () => { filter = b.dataset.filter; render(); });
  const t = $('#ticket'); if (t) t.onchange = () => { ticket = +t.value; render(); };
  const s = $('#sort'); if (s) s.onchange = () => { sortKey = s.value; render(); };
  const q = $('#q'); if (q) q.oninput = () => { query = q.value;
    $('#rows').innerHTML = boardTable(boardRows(), 26); };
  const dl = (name, text, type) => { const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); };
  const csv = $('#csv'); if (csv) csv.onclick = () => dl('token-radar.csv',
    'rank,name,category,chain,tvl_k,launch_k,odds,implied_k,verdict,net_7500,d_star\n'
    + R.map((r) => [r.rank, JSON.stringify(r.name), JSON.stringify(r.cat), r.chain, r.tvlK,
      r.launchK, r.odds, r.impliedK, r.verdict, r.net7500, r.dStar ?? ''].join(',')).join('\n'), 'text/csv');
  const js = $('#json'); if (js) js.onclick = () => dl('token-radar.json', JSON.stringify(R, null, 1), 'application/json');
}
function scatterSvg(mark) {
  const pts = D.scatter, W = 560, H = 252, pad = 34;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const X = (v) => pad + (v - x0) / (x1 - x0) * (W - pad - 8);
  const Y = (v) => H - pad - (v - y0) / (y1 - y0) * (H - pad - 8);
  const c = M.curve;
  const line = [x0, x1].map((lx) => { const tvl = 10 ** lx;
    return `${X(lx)},${Y(Math.log10(Math.exp(c.a + c.b * Math.log(tvl))))}`; }).join(' ');
  const dots = pts.map((p) => `<circle cx="${X(p[0]).toFixed(1)}" cy="${Y(p[1]).toFixed(1)}" r="2.4" fill="#2b6cb0" opacity=".55"/>`).join('');
  const m = mark ? `<circle cx="${X(Math.log10(mark.tvlK * 1000))}" cy="${Y(Math.log10(mark.launchK * 1000))}" r="7" fill="none" stroke="#c0392b" stroke-width="2.5"/>
    <text x="${X(Math.log10(mark.tvlK * 1000)) + 10}" y="${Y(Math.log10(mark.launchK * 1000))}" font-size="13" font-weight="700" fill="#c0392b">${esc(mark.name)} implied</text>` : '';
  return `<svg class="scatter" viewBox="0 0 ${W} ${H}">${dots}
    <polyline points="${line}" fill="none" stroke="#14532d" stroke-width="2.5"/>${m}
    <text x="${pad}" y="${H - 10}" font-size="11">log10 TVL →</text>
    <text x="6" y="16" font-size="11">log10 mcap (128 trading protocols, curve R²=${c.r2})</text></svg>`;
}
function farmStepsHtml(r) {
  const t = r.dStar ?? 7500, chain = r.chain;
  const steps = [
    `Research ${r.name}: confirm no token recorded, read docs + points rules, note snapshot hints. $0.00, 15 min.`,
    `Fund a fresh wallet on ${chain} with ${usd(t)} + gas buffer via CEX withdrawal ($0.50). 20 min.`,
    `Deposit ${usd(t)} into ${r.name} in one transaction; screenshot the position.${t < 1000 ? ' Warning: under the $1,000 tier-1 floor.' : ''} 25 min.`,
    `Use the core product weekly so activity looks organic, not a passive park. 20 min.`,
    `Join official community channels; complete official quests tied to points. $0.00, 15 min.`,
    `Hold 12 weeks; check TVL/points weekly; top up only if dilution stays acceptable. 25 min total.`,
    `Watch official channels for a token announcement; ignore impersonator claim links. 20 min.`,
    `If announced, verify eligibility + claim window on the official site before signing. 15 min.`,
    `Claim; decide hold vs sell vs implied launch ${big(r.launchK)}. Expected gross @$7,500 is ${money(r.gross7500)}. 15 min.`,
    `Withdraw capital, log actual net vs expected ${money(r.net7500)} @$7,500, recycle into next FARM row. 10 min.`];
  return `<ol class="steps">${steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
    <div class="small">Total 180 min = 3.0h, the denominator behind net/hr. Full per-row steps in board.json.</div>`;
}
function viewDetail(slug) {
  const r = R.find((x) => x.slug === slug) || R.find((x) => x.name.startsWith('MetalX')) || R[0];
  const beta = M.odds.beta;
  const feats = [['intercept', 1, beta[0]], ['log(age+30)', Math.log(r.age + 30), beta[1]],
    ['log(TVL)', Math.log(r.tvlK * 1000), beta[2]],
    ['7d change (clamped)', Math.max(-0.5, Math.min(0.5, (r.ch ?? 0) / 100)), beta[3]],
    ['category rate', r.catRate, beta[4]], ['sibling rate', r.sibRate, beta[5]]];
  const logit = feats.reduce((s, [, v, b]) => s + v * b, 0);
  const pLog = 1 / (1 + Math.exp(-logit));
  const peers = R.filter((x) => x.cat === r.cat && x.slug !== r.slug)
    .sort((x, y) => Math.abs(Math.log(x.tvlK / r.tvlK)) - Math.abs(Math.log(y.tvlK / r.tvlK))).slice(0, 5);
  const top = R[0];
  const gross = r.gross7500, cost = gross - r.net7500;
  const wfBar = (label, val, max, cls) => `<div class="wf"><span style="width:150px">${label}</span>
    <div class="bar"><i class="${cls}" style="width:${Math.max(2, Math.abs(val) / max * 100)}%"></i></div><b>${money(val)}</b></div>`;
  $('#app').innerHTML = `${kpis()}
  <div class="panel"><h2>#${r.rank} ${esc(r.name)} — ${esc(r.cat)} · ${esc(r.chain)} · ${tag(r.verdict)}
    <span class="big">${money(r.net7500)} net @$7,500</span>
    <span class="small">(${money(r.net10000)} @$10,000 · D* ${r.dStar ? usd(r.dStar) : 'never clears ≤$10k'} · rank range ${r.rankLo}–${r.rankHi})</span></h2>
  <div class="two"><div>
    <h3>Receipt — where the number comes from</h3>
    <table class="receipt">
      <tr><td>TVL</td><td>${big(r.tvlK)}</td></tr>
      <tr><td>Implied launch mcap (curve)</td><td>${big(r.launchK)}</td></tr>
      <tr><td>Launch 80% range</td><td>${big(r.launchK * r.lo80)} – ${big(r.launchK * r.hi80)}</td></tr>
      <tr><td>Launch odds (blend)</td><td>${pct(r.odds)}</td></tr>
      <tr><td>Expected implied value</td><td>${big(r.impliedK)}</td></tr>
      <tr><td>Gross @$7,500</td><td>${money(gross)}</td></tr>
      <tr><td>Costs @$7,500 (CEX+gas+APR)</td><td>${money(-cost)}</td></tr>
      <tr><td>Net @$7,500 / per hour</td><td>${money(r.net7500)} / ${money(r.net7500 / 3)}</td></tr>
    </table>
    <h3>Farm waterfall @$7,500</h3>
    ${wfBar('expected gross', gross, gross, '')}${wfBar('all-in costs', -cost, gross, 'red')}
    ${wfBar('expected net', r.net7500, gross, r.net7500 >= 0 ? '' : 'red')}
    <h3>Odds build-up (logit contributions)</h3>
    <table class="ladder">${feats.map(([k, v, b]) => `<tr><td>${k}</td><td class="num">${v.toFixed(3)}</td>
      <td class="num">x ${b.toFixed(3)}</td><td class="num"><b>${(v * b >= 0 ? '+' : '') + (v * b).toFixed(3)}</b></td></tr>`).join('')}
      <tr><td><b>logit → logistic p → blend with category ${pct(r.catRate)}</b></td><td></td><td></td>
      <td class="num"><b>${logit.toFixed(2)} → ${pct(pLog)} → ${pct(r.odds)}</b></td></tr></table>
  </div><div>
    <h3>Pricing scatter — is the curve honest?</h3>${scatterSvg(r)}
    <h3>Peers in ${esc(r.cat)} (nearest TVL)</h3>
    <table>${peers.map((p) => `<tr><td><a href="#detail/${p.slug}">${esc(p.name)}</a></td>
      <td class="num">${big(p.tvlK)}</td><td class="num">odds ${pct(p.odds)}</td>
      <td>${tag(p.verdict)}</td><td class="num">${netCell(p.net7500)}</td></tr>`).join('') || '<tr><td>No same-category peers on board.</td></tr>'}</table>
    <h3>Five tickets</h3>
    <table><tr><th class="num">Ticket</th>${[500, 2000, 5000, 7500, 10000].map((t) => `<th class="num">${usd(t)}</th>`).join('')}</tr>
    <tr><td>Net</td>${[500, 2000, 5000, 7500, 10000].map((t) => `<td class="num">${netCell(netAt(r, t))}</td>`).join('')}</tr></table>
    <h3>What-if sandbox</h3>
    <div class="small">Odds x<span id="wo">1.0</span> <input type="range" id="oddsMul" min="0.2" max="2" step="0.1" value="1">
    Drop share <span id="wd">7%</span> <input type="range" id="dropShare" min="2" max="15" step="1" value="7">
    → net @$7,500 <b id="wnet">${money(r.net7500)}</b></div>
    <div class="panel" style="margin-top:8px"><b>#1 ${esc(top.name)} build-up:</b>
      implied EV ${big(top.impliedK)} = odds ${pct(top.odds)} x launch ${big(top.launchK)}, yet ${tag(top.verdict)}
      at $7,500 (${money(top.net7500)}) — biggest expected value is not the best farm; dilution decides.
      ${calibration()}</div>
  </div></div>
  <h3>How to farm ${esc(r.name)} — 10 steps, 180 minutes</h3>${farmStepsHtml(r)}</div>`;
  const upd = () => { const om = +$('#oddsMul').value, ds = +$('#dropShare').value;
    $('#wo').textContent = om.toFixed(1); $('#wd').textContent = ds + '%';
    $('#wnet').textContent = money(gross * om * ds / 7 - cost); };
  $('#oddsMul').oninput = upd; $('#dropShare').oninput = upd;
}
function viewFiltered() {
  const rows = R.filter((r) => r.verdict !== 'SKIP').sort((x, y) => y.net7500 - x.net7500);
  const f = P.farm_7500, all = P.net_positive_7500, t5 = P.top5_farm_7500;
  $('#app').innerHTML = `${kpis()}
  <div class="strip">
    <div class="card lead"><span>Farm all ${f.rows} FARM @$7,500 (${usd(f.capital_usd)} capital)</span>
      <b>${money(f.net_usd)} expected net</b><span>gross ${money(f.gross_usd)} · costs ${money(-f.costs_usd)} · ${f.roi_per_cycle_pct}%/cycle</span></div>
    <div class="card"><span>Top-5 FARM only (${usd(t5.capital_usd)})</span><b>${money(t5.net_usd)}</b>
      <span>${money(t5.net_per_1000_capital)} per $1k capital</span></div>
    <div class="card"><span>All ${all.rows} net-positive @$7,500 (${usd(all.capital_usd)})</span><b>${money(all.net_usd)}</b>
      <span>incl. ${P.near_miss.rows} near-miss THIN rows</span></div>
    <div class="card"><span>At $10,000 ticket</span><b>${P.farm_10000.rows} FARM · ${money(P.farm_10000.net_usd)}</b>
      <span>${usd(P.farm_10000.capital_usd)} capital</span></div>
    <div class="card"><span>Near-miss band</span><b>${P.near_miss.rows} THIN</b>
      <span>${P.near_miss.clears_above_10000} clear the bar only above $10,000</span></div>
    <div class="card"><span>Never farm</span><b>${P.verdict_counts_7500.SKIP} SKIP</b>
      <span>net under bar at every ticket ≤$25,000</span></div>
  </div>
  <div class="grid"><div class="panel"><h2>Farm list — FARM + THIN at $7,500, by net (${rows.length} rows)</h2>
    ${boardTable(rows, 24)}</div>
  <div><div class="panel"><h2>FARM count by ticket — the farmable set's shape</h2>
    <table>${P.ticket_ladder.map((t) => `<tr><td>${usd(t.ticket)}</td>
      <td><div class="bar"><i style="width:${t.farm_rows / 21 * 100}%"></i></div></td>
      <td class="num"><b>${t.farm_rows} FARM</b></td><td class="num">${money(t.net_usd)}</td>
      <td class="num small">on ${usd(t.capital_usd)}</td></tr>`).join('')}</table>
    <div class="small">Counts grow with ticket because gross scales with ticket/TVL while the
    $20 bar is fixed — shown so nobody mistakes a bigger ticket for a better protocol.</div></div>
    <div class="panel">${accounting()}</div></div></div>${decisionStrip()}`;
}
function viewModel() {
  const c = M.curve, h = M.odds.held;
  $('#app').innerHTML = `<div class="two">
   <div class="panel"><h2>Pricing model</h2>
    <p>Curve-only OLS: log(mcap) = ${c.a} + ${c.b}·log(TVL) on ${c.n} trading protocols, R²=${c.r2}.
    LOO mean abs log error ${c.loo_mae}. Walk-forward (train ${c.wf_train} oldest dated traders,
    test ${c.wf_test} youngest): mean ${c.wf_mae}, median x${c.wf_miss_multiple} miss vs flat-median
    x${c.flat_miss_multiple} — the curve is weak and still beats flat. Conformal ranges from LOO
    residuals (per category when n≥5): blind coverage 80% intervals ${M.ranges.blind_wf_coverage80},
    P25–P75 ${M.ranges.blind_wf_coverage50}.</p>
    ${ladderTable('Pricing ladder (LOO / WF)', M.ladders.value, ['loo', 'wf'])}${wfStrip()}${scatterSvg(null)}</div>
   <div class="panel"><h2>Odds model</h2>
    <p>O3a logistic (age, TVL, 7d change, shrunk category rate, sibling-brand rate) blended 50/50
    with the shrunk category rate. Held-out time split (fit oldest ${h.train}, test youngest ${h.test}):
    Brier ${h.brier}, log-loss ${h.log_loss}, AUC ${h.auc}. Refit every run; undated rows use median
    dated age. 19+ model variants were falsified across prior versions — this is the survivor, unchanged.</p>
    ${ladderTable('Odds ladder (Brier / AUC)', M.ladders.odds, ['brier', 'auc'])}${calibration()}
    <h3>Farm assumptions (all stated, all adjustable in detail sandbox)</h3>
    <p class="small">Gross = odds x 0.9 sybil survival x 0.8 realization x 7% drop share x launch x ticket/TVL.
    Costs = $0.50 CEX withdrawal + 4 transactions of gas on the first chain
    (Ethereum $0.078, Arbitrum $0.0045, Base $0.0015, other $0.005) + 5% APR x 12/52 x ticket.
    3.0h per farm. FARM = net ≥ $20 and ≥ $5/hr. THIN = clears the bar at some ticket ≤$25,000
    or net-positive at $10,000. Bootstrap rank ranges: 200 seeded refits with category/sibling
    rates recomputed per resample.</p></div></div>`;
}
function viewLedger() {
  const a = M.accounting;
  $('#app').innerHTML = `<div class="two">
   <div class="panel"><h2>Ledger — every one of 758 protocols accounted</h2>${accounting()}
    <table><tr><th>Reason</th><th class="num">Count</th><th>Largest excluded</th><th class="num">TVL</th></tr>
    ${a.off_list.map((o) => `<tr><td>${esc(o.reason)}</td><td class="num">${o.count}</td>
      <td>${esc(o.largest)}</td><td class="num">${big(o.largest_tvl_usd / 1000)}</td></tr>`).join('')}
    <tr><td><b>On board (ranked)</b></td><td class="num"><b>${a.board_rows}</b></td><td></td><td></td></tr></table>
    <p class="small">Eligibility: records no token (gecko_id and symbol both null), TVL ≥ $5M,
    category outside Bridge / Canonical Bridge / Liquid Staking / Liquid Restaking / Restaked BTC / CEX,
    no exchange name prefix, no version-marker ending, no wrapped/staked/staking word.
    Watchlist coverage ${a.watchlist_covered}/${a.watchlist}.</p></div>
   <div class="panel"><h2>NEVER RANKED — largest excluded, named</h2>
    <table>${D.excludedTop.map(([name, tvlM, reason]) => `<tr><td><b>${esc(name)}</b></td>
      <td class="num">$${tvlM.toLocaleString()}M TVL</td><td class="small">${esc(reason)}</td></tr>`).join('')}</table>
    <p class="small">Not missing data — each excluded by a stated rule, in precedence order:
    token → category → version → wrapped/staked → exchange → TVL floor. Full list in excluded.json.</p></div></div>`;
}
function viewLive() {
  $('#app').innerHTML = `<div class="panel"><h2>Live tokens — already trading, never ranked</h2>
   <p class="small">The 128 token-recording protocols fit the pricing curve; largest shown for scale.</p>
   <table><tr><th>#</th><th>Protocol</th><th>Symbol</th><th class="num">Mcap</th><th class="num">TVL</th><th>Category</th></tr>
   ${D.live.map(([name, sym, mcapM, tvlM, cat], i) => `<tr><td class="num">${i + 1}</td>
     <td><b>${esc(name)}</b></td><td>${esc(sym ?? '—')}</td>
     <td class="num">$${mcapM.toLocaleString()}M</td><td class="num">$${tvlM.toLocaleString()}M</td>
     <td>${esc(cat ?? '—')}</td></tr>`).join('')}</table></div>`;
}
function render() {
  header();
  const [route, arg] = location.hash.replace('#', '').split('/');
  if (route === 'detail') viewDetail(arg);
  else if (route === 'filtered') viewFiltered();
  else if (route === 'model') viewModel();
  else if (route === 'ledger') viewLedger();
  else if (route === 'live') viewLive();
  else viewBoard();
}
window.addEventListener('hashchange', render);
render();
