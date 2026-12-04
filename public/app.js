'use strict';
const $ = (s, r = document) => r.querySelector(s);
const nf = x => x === null || x === undefined ? '–' : Math.round(x).toLocaleString('en-IN');
const inr = x => x === null || x === undefined ? '–' : (Math.abs(x) >= 100000 ? '₹' + (x / 100000).toFixed(2) + 'L' : '₹' + nf(x));
const pc = (x, d = 0) => x === null || x === undefined ? '–' : (x * 100).toFixed(d) + '%';
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const OWNERS = ['Riya', 'Aditi', 'Karan', 'Meera', 'Arjun', 'Sana'];
const DB_KEY = 'sgc_db_v1';
let OV = null, ST = null, RE = null, EPHEMERAL = false, CHAT_STATE = null, TAB = ({ dash: 1, camp: 1, tasks: 1, log: 1, set: 1 })[location.hash.slice(1)] ? location.hash.slice(1) : 'dash', OPEN = new Set(), SID = 'web-' + Math.random().toString(36).slice(2), HIST = [];

function getSavedSnapshot() {
  try { const raw = localStorage.getItem(DB_KEY); return raw ? JSON.parse(raw) : null; } catch { return null; }
}
function saveSnapshot(snap) {
  try { if (snap) localStorage.setItem(DB_KEY, JSON.stringify(snap)); } catch {}
}
function clearSnapshot() {
  try { localStorage.removeItem(DB_KEY); } catch {}
}

async function j(url, opt) {
  const r = await fetch(url, opt && { ...opt, headers: { 'content-type': 'application/json' }, body: opt.body && JSON.stringify(opt.body) });
  const text = await r.text();
  let d = {};
  try { d = text ? JSON.parse(text) : {}; } catch { throw new Error(r.ok ? 'Invalid JSON response' : `HTTP ${r.status}`); }
  if (!r.ok) throw new Error(d.error || r.status);
  return d;
}
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); setTimeout(() => el.classList.remove('on'), 2200); }
function applyBootstrap(d) {
  OV = d.overview; ST = d.state; RE = d.reallocation; EPHEMERAL = !!d.ephemeral;
  if (EPHEMERAL && d.snapshot) saveSnapshot(d.snapshot);
  document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('on', x.dataset.tab === TAB));
  render();
}
async function load() {
  const snap = getSavedSnapshot();
  const d = snap ? await j('/api/bootstrap', { method: 'POST', body: { snapshot: snap } }) : await j('/api/bootstrap');
  applyBootstrap(d);
}
async function mutate(method, path, body) {
  if (EPHEMERAL) {
    const d = await j('/api/action', { method: 'POST', body: { method, path, body, snapshot: getSavedSnapshot() } });
    if (path === '/api/reset') clearSnapshot();
    applyBootstrap(d);
    return d;
  }
  const d = await j(path, { method, body });
  await load();
  return d;
}

// ------------------------------------------------------------ shell
$('#tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; TAB = b.dataset.tab; history.replaceState(null, '', '#' + TAB); document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('on', x === b)); render(); });
$('#chatToggle').onclick = () => $('#chat').classList.toggle('hide');
$('#chatClose').onclick = () => $('#chat').classList.add('hide');

function render() {
  const f = OV.festival, open = ST.tasks.filter(t => t.status !== 'done'), od = open.filter(t => t.due < ST.today);
  $('#sub').textContent = `${f.city} · ${f.start} → ${f.end} · data through ${OV.asOf} (week ${OV.weeksCompleted}/${f.totalPlanWeeks}) · ${OV.weeksLeft} weeks to go`;
  $('#taskBadge').textContent = od.length ? od.length + ' overdue' : open.length;
  $('#mode').textContent = ST.llm ? 'Gemini + live data tools' : 'Local analyst · computes on live data';
  ({ dash, camp, tasks, log, set })[TAB]();
}

// ------------------------------------------------------------ charts (inline SVG, no deps)
function targetBar() {
  const T = OV.targets, p = OV.funnel.projectedAttendees, W = 760, max = T.capacity * 1.08, x = v => 20 + (W - 40) * v / max;
  const mark = (v, label, col, y = 0, dash) => `<line x1="${x(v)}" x2="${x(v)}" y1="26" y2="62" stroke="${col}" stroke-width="2" ${dash ? 'stroke-dasharray="4 3"' : ''}/><text x="${x(v)}" y="${20 - y}" text-anchor="middle" font-size="11" fill="${col}">${label}</text>`;
  const px = Math.min(x(p), W - 20);
  return `<svg viewBox="0 0 ${W} 84" width="100%"><rect x="20" y="34" width="${W - 40}" height="20" rx="10" fill="#ebe7da"/>
    <rect x="20" y="34" width="${Math.max(0, px - 20)}" height="20" rx="10" fill="url(#g)"/>
    <defs><linearGradient id="g"><stop offset="0" stop-color="#5a4bd1"/><stop offset="1" stop-color="#ff6b4a"/></linearGradient></defs>
    ${mark(T.lastEdition, 'Last ed. ' + nf(T.lastEdition), '#6c6a7d', 0, 1)}${mark(T.base, 'Base ' + nf(T.base), '#1f9d6b', 10)}${mark(T.stretch, 'Stretch ' + nf(T.stretch), '#d98a00', 0)}${mark(T.capacity, '', '#d8453a', 0, 1)}
    <text x="${px}" y="80" text-anchor="middle" font-size="12" font-weight="700" fill="#1d1b2e">Projected ${nf(p)}</text>
    <text x="${W - 20}" y="80" text-anchor="end" font-size="10.5" fill="#d8453a">venue ceiling ${nf(T.capacity)}</text></svg>`;
}
function funnelSvg() {
  const f = OV.funnel, rows = [['Reach', f.reach, '#9aa0d9'], ['Registrations', f.regs, '#5a4bd1'], ['Expected regs to date (plan)', f.expectedRegsToDate, '#c9c4ea']], W = 520, mx = f.reach;
  const w = v => Math.max(3, (W - 260) * Math.sqrt(v / mx));
  return `<svg viewBox="0 0 ${W} 120" width="100%">` + rows.map((r, i) => `<text x="0" y="${24 + i * 34}" font-size="12" fill="#6c6a7d">${r[0]}</text><rect x="170" y="${10 + i * 34}" width="${w(r[1])}" height="22" rx="5" fill="${r[2]}"/><text x="${176 + w(r[1])}" y="${26 + i * 34}" font-size="12" font-weight="600">${nf(r[1])}</text>`).join('') +
    `</svg><div class="small mut">Bars are sqrt-scaled so registrations stay visible. Reach→registration: <b>${pc(f.regRate, 2)}</b> actual. Projected attendees assume a blended <b>${pc(f.avgShowRate)}</b> show-up (assumption, not yet measured).</div>`;
}
function trendSvg() {
  const T = OV.trend, W = 520, H = 190, mx = Math.max(...T.map(t => t.expected)) * 1.05, x = i => 36 + (W - 50) * i / (T.length - 1), y = v => H - 24 - (H - 40) * v / mx;
  const pathOf = (k) => T.filter(t => t[k] !== null).map((t, i) => (i ? 'L' : 'M') + x(t.week - 1) + ' ' + y(t[k])).join(' ');
  const ticks = [0, .25, .5, .75, 1].map(q => `<line x1="36" x2="${W - 14}" y1="${y(mx * q / 1.05)}" y2="${y(mx * q / 1.05)}" stroke="#eee9dc"/><text x="30" y="${y(mx * q / 1.05) + 4}" font-size="10" text-anchor="end" fill="#6c6a7d">${nf(mx * q / 1.05 / 1000)}k</text>`).join('');
  const now = x(OV.weeksCompleted - 1);
  return `<svg viewBox="0 0 ${W} ${H}" width="100%">${ticks}<path d="${pathOf('expected')}" fill="none" stroke="#b9b4ee" stroke-width="2.5" stroke-dasharray="5 4"/><path d="${pathOf('actual')}" fill="none" stroke="#ff6b4a" stroke-width="3"/>
    <line x1="${now}" x2="${now}" y1="10" y2="${H - 24}" stroke="#1d1b2e" stroke-dasharray="2 3"/><text x="${now + 4}" y="20" font-size="10">now</text>
    ${T.map(t => `<text x="${x(t.week - 1)}" y="${H - 8}" font-size="10" text-anchor="middle" fill="#6c6a7d">W${t.week}</text>`).join('')}</svg>
    <div class="legend"><span><i style="background:#ff6b4a"></i>Actual cumulative registrations</span><span><i style="background:#b9b4ee"></i>Plan (back-loaded curve)</span></div>`;
}

// ------------------------------------------------------------ dashboard
function pill(d) { return `<span class="pill ${d.replace(' ', '')}">${d}</span>`; }
function paceBar(v) { if (v === null) return '<span class="mut">–</span>'; const c = v >= 1.1 ? '#1f9d6b' : v >= .85 ? '#5a4bd1' : v >= .5 ? '#d98a00' : '#d8453a'; return `<div class="bar"><i style="width:${Math.min(v, 1.5) / 1.5 * 100}%;background:${c}"></i></div><span class="small">${pc(v)}</span>`; }

function dash() {
  const f = OV.funnel, g = OV.gaps, B = OV.budget, open = ST.tasks.filter(t => t.status !== 'done'), od = open.filter(t => t.due < ST.today);
  const re = RE || { pool: 0, from: [], allocations: [] };
  const act = OV.campaigns.filter(m => ['SCALE', 'CHANGE', 'STOP'].includes(m.decision));
  $('#main').innerHTML = `
  <div class="grid kpis">
    <div class="card kpi"><div class="l">Projected attendees</div><div class="v">${nf(f.projectedAttendees)}</div><div class="s">${g.toBase <= 0 ? '+' + nf(-g.toBase) + ' vs base' : nf(g.toBase) + ' short of base'} · ${nf(g.toStretch)} to stretch</div></div>
    <div class="card kpi"><div class="l">Registrations</div><div class="v">${nf(f.regs)}</div><div class="s">${pc(f.regsPace)} of plan-to-date (${nf(f.expectedRegsToDate)})</div></div>
    <div class="card kpi"><div class="l">Reach → registration</div><div class="v">${pc(f.regRate, 2)}</div><div class="s">${nf(f.reach)} people reached</div></div>
    <div class="card kpi"><div class="l">Budget spent</div><div class="v">${inr(B.spent)}</div><div class="s">of ${inr(B.allocated)} · ${inr(B.remaining)} unspent</div></div>
    <div class="card kpi"><div class="l">Tasks</div><div class="v">${open.length}<span style="font-size:14px" class="${od.length ? 'over' : 'mut'}"> ${od.length} overdue</span></div><div class="s">across ${new Set(open.map(t => t.owner)).size} owners</div></div>
  </div>
  <h2>Targets vs projection</h2>
  <div class="card">${targetBar()}
    <div class="small mut">Projection confidence is <b>low–medium</b>: ${pc(f.planOnlyShare)} of projected registrations come from campaigns with no actuals yet. Without the show-up engine: <b>${nf(f.projectedAttendeesWithoutNurture)}</b> attendees.</div></div>
  <div class="grid two" style="margin-top:14px">
    <div><h2>Growth funnel (weeks 1–${OV.weeksCompleted})</h2><div class="card">${funnelSvg()}</div></div>
    <div><h2>Registrations: actual vs plan</h2><div class="card">${trendSvg()}</div></div>
  </div>
  <h2>Campaign performance <span class="mut small">· click a row to diagnose</span></h2>
  <div class="card" style="padding:4px 6px;overflow:auto">${campTable()}</div>
  <div class="grid two" style="margin-top:14px">
    <div><h2>Decisions: scale · change · stop</h2><div class="card">${act.length ? act.map(m => `<div class="reco"><div>${pill(m.decision)}</div><div class="t"><b>${esc(m.name)}</b><div class="small mut">${esc(m.reason)}</div></div><button class="btn sm sec" data-mk="${m.id}">+ Task</button></div>`).join('') : '<span class="mut">No action signals yet.</span>'}</div></div>
    <div><h2>Budget reallocation</h2><div class="card">${re.pool > 0 ? `<p style="margin-top:0">Release <b>${inr(re.pool)}</b> from ${re.from.map(x => `${x.id} (${inr(x.release)}, ${esc(x.why)})`).join(' + ')}.</p>${re.allocations.length ? '<p>Redeploy to ' + re.allocations.map(a => `<b>${a.to}</b> +${inr(a.add)}`).join(', ') + '.</p><button class="btn" id="applyRe">Apply reallocation</button> <span class="small mut">edits campaign budgets & logs it</span>' : '<p class="mut">No campaign currently qualifies for SCALE.</p>'}` : '<span class="mut">Nothing to release right now.</span>'}
      <div class="note" style="margin-top:12px">Thresholds — <b>SCALE</b>: regs pace ≥110% & cost index ≤1.15× · <b>CHANGE</b>: pace &lt;85% or spend pace &gt;150% · <b>STOP</b>: pace &lt;50%, cost index &gt;3×, ≥2 weeks, non-core bet. Cost index = spend pace ÷ registration pace.</div></div></div>
  </div>`;
  bindRows();
  document.querySelectorAll('[data-mk]').forEach(b => b.onclick = () => taskFromDecision(b.dataset.mk));
  const ap = $('#applyRe'); if (ap) ap.onclick = async () => {
    try { await mutate('POST', '/api/reallocation/apply'); toast('Reallocation applied'); } catch (e) { toast(e.message); }
  };
}
function campTable() {
  return `<table><thead><tr><th>Campaign</th><th>Status</th><th>Signal</th><th>Regs vs plan-to-date</th><th>Reg rate (plan)</th><th>Spend / budget</th><th>Cost idx</th><th>Proj. regs</th></tr></thead><tbody>` +
    OV.campaigns.map(m => `<tr class="row" data-id="${m.id}"><td><b>${m.id}</b> ${esc(m.name)}<div class="small mut">${esc(m.owner)} · ${m.rank ? 'strategy #' + m.rank : m.id === 'C9' ? 'pilot' : 'baseline'}</div></td><td>${m.status}</td><td>${pill(m.decision)}</td><td style="min-width:130px">${m.type === 'enabler' ? '<span class="mut small">enabler</span>' : paceBar(m.pace.regs)}</td>
      <td>${m.type === 'enabler' ? '–' : `${pc(m.regRate, 2)} <span class="mut small">(${pc(m.planRegRate, 2)})</span>`}</td><td>${inr(m.spent)} <span class="mut small">/ ${inr(m.budget)}</span></td><td class="${m.costRatio > 1.5 ? 'over' : ''}">${m.costRatio ? m.costRatio.toFixed(2) + '×' : '–'}</td><td>${m.type === 'enabler' ? '–' : nf(m.projRegs)}<div class="small mut">${esc(m.type === 'enabler' ? '' : m.confidence)}</div></td></tr>
      ${OPEN.has(m.id) ? `<tr class="detail"><td colspan="8">${detail(m)}</td></tr>` : ''}`).join('') + '</tbody></table>';
}
function detail(m) {
  if (!m.hasData) return `<b>${esc(m.name)}</b> — not started (planned week ${m.startWeek}). Plan: ${nf(m.planReach)} reach × ${pc(m.planRegRate, 1)} = ${nf(m.planRegs)} registrations at ${pc(m.showRate)} show-up. <i>Everything shown for it is assumption.</i> ${m.type === 'enabler' ? 'Blocker: WhatsApp Business API approval.' : ''}`;
  return `<b>Diagnosis:</b> ${esc(m.reason)}<ul>
    <li>Registrations ${nf(m.regs)} vs ${nf(m.expected.regs)} expected (${pc(m.pace.regs)}) · reach ${nf(m.reach)} vs ${nf(m.expected.reach)} (${pc(m.pace.reach)}) · spend ${inr(m.spent)} vs ${inr(m.expected.spend)} (${pc(m.pace.spend)})</li>
    <li>Bottleneck: <b>${esc(m.bottleneck || 'none detected')}</b>${m.tags.length ? ' · flags: ' + esc(m.tags.join(', ')) : ''}</li>
    <li class="mut">Cause is not in the data — treat as a hypothesis to test (landing page, creative, audience quality).</li></ul>
    <button class="btn sm sec" data-mk="${m.id}">+ Create task from this decision</button> <button class="btn sm sec" data-ask="Why is ${m.id} ${m.decision === 'SCALE' ? 'doing well' : 'underperforming'}?">Ask the analyst</button>`;
}
function bindRows() {
  document.querySelectorAll('tr.row').forEach(r => r.onclick = () => { const id = r.dataset.id; OPEN.has(id) ? OPEN.delete(id) : OPEN.add(id); render(); });
  document.querySelectorAll('[data-mk]').forEach(b => b.onclick = e => { e.stopPropagation(); taskFromDecision(b.dataset.mk); });
  document.querySelectorAll('[data-ask]').forEach(b => b.onclick = e => { e.stopPropagation(); $('#chat').classList.remove('hide'); say(b.dataset.ask); });
}
async function taskFromDecision(id) {
  const m = OV.campaigns.find(c => c.id === id); const d = new Date(ST.today + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 4);
  const verb = { SCALE: 'Scale', CHANGE: 'Fix', STOP: 'Pause', HOLD: 'Review', 'NOT STARTED': 'Launch' }[m.decision] || 'Review';
  try {
    await mutate('POST', '/api/tasks', { title: `${verb} ${m.name}: ${m.reason}`.slice(0, 200), campaignId: m.id, owner: m.owner, due: d.toISOString().slice(0, 10), priority: m.decision === 'STOP' || m.decision === 'CHANGE' ? 'high' : 'medium' });
    toast('Task created');
  } catch (e) { toast(e.message); }
}

// ------------------------------------------------------------ campaigns (editable)
function camp() {
  $('#main').innerHTML = `<h2>Campaign manager</h2><p class="mut small">Edits save immediately and flow into every chart, signal, projection and the analyst.</p>
  <div class="card" style="overflow:auto"><table><thead><tr><th>Campaign</th><th>Status</th><th>Owner</th><th>Budget ₹</th><th>Plan reach</th><th>Plan reg rate %</th><th>Plan show-up %</th><th>Weeks</th></tr></thead><tbody>` +
    ST.campaigns.map(c => `<tr><td><b>${c.id}</b> ${esc(c.name)}<div class="small mut">${esc(c.audience)}${c.core ? ' · core bet' : ''}</div></td>
    <td><select data-c="${c.id}" data-k="status">${['planned', 'active', 'paused', 'stopped'].map(s => `<option ${c.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></td>
    <td><select data-c="${c.id}" data-k="owner">${OWNERS.map(s => `<option ${c.owner === s ? 'selected' : ''}>${s}</option>`).join('')}</select></td>
    <td><input type="number" data-c="${c.id}" data-k="budget" value="${c.budget}"></td>
    ${c.type === 'enabler' ? `<td colspan="2" class="mut small">uplift pts: <input type="number" step="0.01" data-c="${c.id}" data-p="upliftPts" value="${c.plan.upliftPts}" style="width:70px"></td><td></td>` :
      `<td><input type="number" data-c="${c.id}" data-p="reach" value="${c.plan.reach}"></td><td><input type="number" step="0.1" data-c="${c.id}" data-p="regRate" data-pct="1" value="${(c.plan.regRate * 100).toFixed(2)}" style="width:80px"></td><td><input type="number" step="1" data-c="${c.id}" data-p="showRate" data-pct="1" value="${Math.round(c.plan.showRate * 100)}" style="width:70px"></td>`}
    <td class="small mut">${c.plan.startWeek}–${c.plan.endWeek}</td></tr>`).join('') + `</tbody></table></div>`;
  document.querySelectorAll('[data-c]').forEach(el => el.onchange = async () => {
    const body = el.dataset.p ? { plan: { [el.dataset.p]: el.dataset.pct ? el.value / 100 : el.value } } : { [el.dataset.k]: el.value };
    try { await mutate('PATCH', '/api/campaigns/' + el.dataset.c, body); toast('Saved'); } catch (e) { toast(e.message); }
  });
}

// ------------------------------------------------------------ tasks
function tasks() {
  const t0 = ST.today; let list = [...ST.tasks]; const fo = window._fo || '', fs = window._fs || '';
  if (fo) list = list.filter(t => t.owner === fo); if (fs) list = list.filter(t => t.status === fs);
  list.sort((a, b) => (a.status === 'done') - (b.status === 'done') || a.due.localeCompare(b.due));
  $('#main').innerHTML = `<h2>Execution tracker</h2>
  <div class="card"><form id="tf" class="form"><label>Task<input name="title" required style="width:300px"></label>
    <label>Campaign<select name="campaignId"><option value="">—</option>${ST.campaigns.map(c => `<option value="${c.id}">${c.id} ${esc(c.name)}</option>`).join('')}</select></label>
    <label>Owner<select name="owner">${OWNERS.map(o => `<option>${o}</option>`).join('')}</select></label>
    <label>Due<input type="date" name="due" value="${t0}"></label><label>Priority<select name="priority"><option>high</option><option selected>medium</option><option>low</option></select></label><button class="btn">Add task</button></form></div>
  <div class="form" style="margin:12px 0"><label>Owner<select id="fo"><option value="">All</option>${OWNERS.map(o => `<option ${fo === o ? 'selected' : ''}>${o}</option>`).join('')}</select></label><label>Status<select id="fs"><option value="">All</option>${['todo', 'in_progress', 'done'].map(o => `<option ${fs === o ? 'selected' : ''}>${o}</option>`).join('')}</select></label><span class="mut small">As of ${t0}</span></div>
  <div class="card" style="overflow:auto"><table><thead><tr><th>ID</th><th>Task</th><th>Campaign</th><th>Owner</th><th>Due</th><th>Priority</th><th>Status</th><th></th></tr></thead><tbody>` +
    list.map(t => { const o = t.status !== 'done' && t.due < t0; return `<tr><td>${t.id}${t.createdBy === 'ai-copilot' ? ' <span class="tag">✦ AI</span>' : ''}</td><td>${esc(t.title)}</td><td>${t.campaignId || '–'}</td>
    <td><select data-t="${t.id}" data-k="owner">${OWNERS.map(x => `<option ${t.owner === x ? 'selected' : ''}>${x}</option>`).join('')}</select></td>
    <td class="${o ? 'over' : ''}"><input type="date" data-t="${t.id}" data-k="due" value="${t.due}">${o ? ' overdue' : ''}</td><td>${t.priority}</td>
    <td><select data-t="${t.id}" data-k="status">${['todo', 'in_progress', 'done'].map(x => `<option ${t.status === x ? 'selected' : ''}>${x}</option>`).join('')}</select></td><td><button class="btn sm sec" data-del="${t.id}">✕</button></td></tr>`; }).join('') + `</tbody></table></div>`;
  $('#tf').onsubmit = async e => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); f.campaignId = f.campaignId || null; try { await mutate('POST', '/api/tasks', f); toast('Task added'); } catch (er) { toast(er.message); } };
  $('#fo').onchange = e => { window._fo = e.target.value; tasks(); }; $('#fs').onchange = e => { window._fs = e.target.value; tasks(); };
  document.querySelectorAll('[data-t]').forEach(el => el.onchange = async () => { try { await mutate('PATCH', '/api/tasks/' + el.dataset.t, { [el.dataset.k]: el.value }); toast('Saved'); } catch (e) { toast(e.message); } });
  document.querySelectorAll('[data-del]').forEach(el => el.onclick = async () => { try { await mutate('DELETE', '/api/tasks/' + el.dataset.del); } catch (e) { toast(e.message); } });
}

// ------------------------------------------------------------ log actuals
function log() {
  const wc = OV.weeksCompleted;
  $('#main').innerHTML = `<h2>Log weekly actuals</h2><p class="mut small">Entering a week updates funnel, pace, cost index, SCALE/CHANGE/STOP signals, projections and the analyst’s answers. Re-submitting a campaign-week overwrites it.</p>
  <div class="card"><form id="lf" class="form"><label>Campaign<select name="campaignId">${ST.campaigns.filter(c => c.type !== 'enabler').map(c => `<option value="${c.id}">${c.id} ${esc(c.name)}</option>`).join('')}</select></label>
  <label>Week<input type="number" name="week" min="1" max="${ST.festival.totalPlanWeeks}" value="${Math.min(wc + 1, ST.festival.totalPlanWeeks)}" style="width:70px"></label><label>Reach<input type="number" name="reach" value="0"></label><label>Registrations<input type="number" name="registrations" value="0"></label><label>Spend ₹<input type="number" name="spend" value="0"></label><button class="btn">Save week</button></form></div>
  <h2>History</h2><div class="card" style="overflow:auto"><table><thead><tr><th>Campaign</th><th>Week</th><th>Dates</th><th>Reach</th><th>Registrations</th><th>Reg rate</th><th>Spend</th></tr></thead><tbody>` +
    [...ST.weekly].sort((a, b) => b.week - a.week || a.campaignId.localeCompare(b.campaignId)).map(w => `<tr><td>${w.campaignId}</td><td>W${w.week}</td><td class="small mut">${wk(w.week)}</td><td>${nf(w.reach)}</td><td>${nf(w.registrations)}</td><td>${pc(w.reach ? w.registrations / w.reach : null, 2)}</td><td>${inr(w.spend)}</td></tr>`).join('') + `</tbody></table></div>
  <h2>Last edition (reference data)</h2><div class="card" style="overflow:auto"><div class="note" style="margin-bottom:8px">Simulated stand-in for the provided dataset — swap <code>historical</code> in <code>data/seed.json</code> with the real file.</div><table><thead><tr><th>Channel</th><th>Reach</th><th>Registrations</th><th>Attendees</th><th>Show-up</th><th>₹/attendee</th></tr></thead><tbody>` +
    ST.historical.map(h => `<tr><td>${esc(h.channel)}</td><td>${nf(h.reach)}</td><td>${nf(h.registrations)}</td><td>${nf(h.attendees)}</td><td>${pc(h.attendees / h.registrations)}</td><td>${h.spend ? '₹' + nf(h.spend / h.attendees) : '–'}</td></tr>`).join('') + `</tbody></table></div>`;
  $('#lf').onsubmit = async e => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); try { await mutate('POST', '/api/weekly', f); toast('Week saved — analytics updated'); } catch (er) { toast(er.message); } };
}
function wk(w) { const s = new Date(ST.festival.campaignStart + 'T00:00:00Z'); s.setUTCDate(s.getUTCDate() + (w - 1) * 7); const e = new Date(s); e.setUTCDate(e.getUTCDate() + 6); const f = d => d.toISOString().slice(5, 10); return f(s) + ' → ' + f(e); }

// ------------------------------------------------------------ settings
function set() {
  const f = ST.festival;
  $('#main').innerHTML = `<h2>Settings & audit trail</h2><div class="card"><form id="sf" class="form">
    <label>Weeks of data completed<input type="number" name="weeksCompleted" value="${f.weeksCompleted}" style="width:90px"></label>
    <label>Base target<input type="number" name="base" value="${f.targets.base}"></label><label>Stretch target<input type="number" name="stretch" value="${f.targets.stretch}"></label>
    <label>Venue unique ceiling<input type="number" name="capacityUnique" value="${f.capacityUnique}"></label><label>Channel overlap<input type="number" step="0.01" name="overlap" value="${f.overlap}" style="width:80px"></label>
    <button class="btn">Save</button> <button type="button" class="btn sec" id="reset">Reset demo data</button></form></div>
  <h2>Recent changes</h2><div class="card">${ST.activity.length ? ST.activity.map(a => `<div class="small"><span class="mut">${a.at.slice(0, 16).replace('T', ' ')}</span> ${esc(a.text)}</div>`).join('') : '<span class="mut">No changes yet.</span>'}</div>`;
  $('#sf').onsubmit = async e => { e.preventDefault(); const v = Object.fromEntries(new FormData(e.target)); try { await mutate('PATCH', '/api/festival', { weeksCompleted: v.weeksCompleted, capacityUnique: v.capacityUnique, overlap: v.overlap, targets: { base: v.base, stretch: v.stretch } }); toast('Saved'); } catch (er) { toast(er.message); } };
  $('#reset').onclick = async () => { if (confirm('Reset all data to the original seed?')) { try { await mutate('POST', '/api/reset'); toast('Reset'); } catch (er) { toast(er.message); } } };
}

// ------------------------------------------------------------ chat
const md = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<em>$1</em>').replace(/_\((.+?)\)_/g, '<em>($1)</em>');
function addMsg(who, html, extra) { const d = document.createElement('div'); d.className = 'm ' + who; d.innerHTML = html; if (extra) d.appendChild(extra); $('#msgs').appendChild(d); $('#msgs').scrollTop = 1e9; return d; }
async function say(text) {
  addMsg('u', esc(text)); HIST.push({ role: 'user', text });
  const wait = addMsg('a', '<span class="mut">analysing live data…</span>');
  try {
    const body = { message: text, sessionId: SID, history: HIST.slice(-8), sessionState: CHAT_STATE };
    if (EPHEMERAL) body.snapshot = getSavedSnapshot();
    const r = await j('/api/chat', { method: 'POST', body });
    wait.remove(); HIST.push({ role: 'model', text: r.reply });
    CHAT_STATE = r.sessionState || null;
    if (EPHEMERAL && r.snapshot) saveSnapshot(r.snapshot);
    let ex = null;
    if ((r.proposal && r.proposal.length && /confirm/i.test(r.reply)) || (r.proposal && r.proposal.length && r.mode === 'gemini')) {
      ex = document.createElement('div'); ex.className = 'prop';
      ex.innerHTML = `<button class="btn sm">Confirm & create ${r.proposal.length}</button><button class="btn sm sec">Cancel</button>`;
      const [ok, no] = ex.querySelectorAll('button');
      ok.onclick = () => { ex.remove(); say('confirm'); }; no.onclick = () => { ex.remove(); say('cancel'); };
    }
    const d = addMsg('a', md(r.reply), ex); const s = document.createElement('small'); s.textContent = (r.mode === 'gemini' ? 'LLM + tools: ' + (r.tools_used || []).join(', ') : 'computed from live app data') + (r.confidence ? ' · ' + r.confidence : ''); d.appendChild(s);
    if (r.changed) load();
  } catch (e) { wait.remove(); addMsg('a', 'Error: ' + esc(e.message)); }
}
$('#chatForm').onsubmit = e => { e.preventDefault(); const v = $('#chatIn').value.trim(); if (v) { $('#chatIn').value = ''; say(v); } };
$('#chips').innerHTML = ['How are we doing overall?', 'Which campaign is underperforming?', 'Why is the creator campaign weak?', 'Move 30k from C9 to C4', 'What should we do next?', 'Which college converts best?'].map(q => `<button>${q}</button>`).join('');
$('#chips').onclick = e => { if (e.target.tagName === 'BUTTON') say(e.target.textContent); };
addMsg('a', 'I answer from this app’s live campaign data — funnel, pace, budget, tasks and last-edition history. I’ll say so when the data can’t support an answer, and I only create tasks after you confirm.');
load().catch(e => { $('#sub').textContent = 'Failed to load data'; $('#main').innerHTML = `<div class="card"><b>Could not load Growth Center data:</b> ${esc(e.message)} <button class="btn sm" onclick="location.reload()">Retry</button></div>`; });
