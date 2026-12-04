'use strict';
// Zero-dependency server: static files + JSON API + file-backed persistence (data/db.json).
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const A = require('./lib/analytics');
const Chat = require('./lib/chat');

// Load local .env if present (never overrides already-set env vars).
const ENV_PATH = path.join(__dirname, '.env');
if (fs.existsSync(ENV_PATH)) {
  for (const line of fs.readFileSync(ENV_PATH, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m || process.env[m[1]] !== undefined) continue;
    process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}

const PORT = process.env.PORT || 3000;
const SEED_PATH = path.join(__dirname, 'data', 'seed.json');
let DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
let DB_PATH = path.join(DATA_DIR, 'db.json');
let memoryOnly = false;
let ephemeral = !!process.env.VERCEL;

function ensureWritableDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const probe = path.join(dir, `.write-probe-${process.pid}`);
  fs.writeFileSync(probe, '');
  fs.unlinkSync(probe);
}

function initStorage() {
  try {
    ensureWritableDir(DATA_DIR);
  } catch (err) {
    ephemeral = true;
    const fallback = path.join(os.tmpdir(), 'spectrum-growth-center-data');
    try {
      ensureWritableDir(fallback);
      console.warn(`DATA_DIR (${DATA_DIR}) not writable (${err.code}); falling back to ${fallback}`);
      DATA_DIR = fallback;
      DB_PATH = path.join(DATA_DIR, 'db.json');
    } catch (err2) {
      console.warn(`Storage not writable (${err2.code}); running with in-memory state`);
      memoryOnly = true;
    }
  }
}

initStorage();

function normalizeDb(d) {
  if (!d || typeof d !== 'object') return null;
  if (!d.festival || !Array.isArray(d.campaigns) || !Array.isArray(d.weekly) || !Array.isArray(d.tasks)) return null;
  if (typeof d._rev !== 'number' || !Number.isFinite(d._rev)) d._rev = 0;
  return d;
}

function loadSeed() {
  return normalizeDb(JSON.parse(fs.readFileSync(SEED_PATH, 'utf8')));
}

function loadDb() {
  if (memoryOnly) return loadSeed();
  if (!fs.existsSync(DB_PATH)) fs.writeFileSync(DB_PATH, fs.readFileSync(SEED_PATH));
  return normalizeDb(JSON.parse(fs.readFileSync(DB_PATH, 'utf8'))) || loadSeed();
}
let db = loadDb();
function save(bump = true) {
  if (bump) db._rev = (db._rev || 0) + 1;
  if (memoryOnly) return;
  const tmp = DB_PATH + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
  fs.renameSync(tmp, DB_PATH);
}
function maybeSyncSnapshot(snapshot) {
  const valid = normalizeDb(snapshot);
  if (!valid) return false;
  if ((valid._rev || 0) > (db._rev || 0)) {
    db = JSON.parse(JSON.stringify(valid));
    save(false);
    return true;
  }
  return false;
}
function log(text) { db.activity = db.activity || []; db.activity.push({ at: new Date().toISOString(), text }); db.activity = db.activity.slice(-200); }

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
const send = (res, code, body, type = 'application/json') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
const readBody = req => {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') return Promise.resolve(req.body ? JSON.parse(req.body) : {});
    if (Buffer.isBuffer(req.body)) return Promise.resolve(req.body.length ? JSON.parse(req.body.toString('utf8')) : {});
    return Promise.resolve(req.body || {});
  }
  return new Promise((ok, no) => {
    let b = '';
    req.on('data', c => { b += c; if (b.length > 1e6) req.destroy(); });
    req.on('error', no);
    req.on('end', () => { try { ok(b ? JSON.parse(b) : {}); } catch (e) { no(e); } });
  });
};
const num = (v, d = 0) => { const x = Number(v); return Number.isFinite(x) ? x : d; };

function buildState() {
  return { tasks: db.tasks, campaigns: db.campaigns, weekly: db.weekly, historical: db.historical, activity: (db.activity || []).slice(-30).reverse(), festival: db.festival, today: Chat.today(db), llm: !!process.env.GEMINI_API_KEY, ephemeral, rev: db._rev || 0 };
}
function buildBootstrap() {
  return {
    overview: { ...A.overview(db), today: Chat.today(db) },
    state: buildState(),
    reallocation: A.recommendReallocation(db),
    ephemeral,
    snapshot: ephemeral ? db : undefined,
  };
}

async function api(req, res, url) {
  const m = req.method, p = url.pathname;
  if (m === 'GET' && p === '/api/health') return send(res, 200, { ok: true, llm: !!process.env.GEMINI_API_KEY, storage: memoryOnly ? 'memory' : DB_PATH, ephemeral });
  if ((m === 'GET' || m === 'POST') && p === '/api/bootstrap') {
    if (m === 'POST') {
      const b = await readBody(req);
      maybeSyncSnapshot(b.snapshot);
    }
    return send(res, 200, buildBootstrap());
  }
  if (m === 'POST' && p === '/api/action') {
    const b = await readBody(req);
    const method = String(b.method || '').toUpperCase();
    const targetPath = String(b.path || '');
    if (!['POST', 'PATCH', 'DELETE'].includes(method) || !targetPath.startsWith('/api/') || targetPath === '/api/action' || targetPath === '/api/bootstrap') {
      return send(res, 400, { error: 'invalid action' });
    }
    maybeSyncSnapshot(b.snapshot);
    let innerStatus = 200, innerBody = '{}';
    const innerReq = { method, url: targetPath, headers: { 'content-type': 'application/json' }, body: b.body ?? {} };
    const innerRes = { writeHead(code) { innerStatus = code; }, end(chunk) { innerBody = chunk ? String(chunk) : '{}'; } };
    await api(innerReq, innerRes, new URL(targetPath, 'http://x'));
    const parsed = JSON.parse(innerBody || '{}');
    if (innerStatus >= 400) return send(res, innerStatus, parsed);
    return send(res, innerStatus, { ...parsed, ...buildBootstrap() });
  }
  if (m === 'GET' && p === '/api/overview') return send(res, 200, { ...A.overview(db), today: Chat.today(db) });
  if (m === 'GET' && p === '/api/state') return send(res, 200, buildState());
  if (m === 'GET' && p === '/api/reallocation') return send(res, 200, A.recommendReallocation(db));
  if (m === 'POST' && p === '/api/reallocation/apply') {
    const re = A.recommendReallocation(db);
    if (re.pool <= 0 || !re.allocations.length) return send(res, 400, { error: 'nothing to reallocate' });
    for (const x of re.from) {
      const c = db.campaigns.find(k => k.id === x.id);
      if (!c) continue;
      c.budget = Math.max(0, c.budget - x.release);
      if (x.why === 'STOP') c.status = 'stopped';
      else c.freezeAppliedWeek = db.festival.weeksCompleted;
    }
    for (const a of re.allocations) {
      const c = db.campaigns.find(k => k.id === a.to);
      if (c) c.budget += a.add;
    }
    log(`Applied reallocation: released ${re.from.map(x => `${x.id} ₹${x.release}`).join(' + ')} → ${re.allocations.map(a => `${a.to} +₹${a.add}`).join(', ')}`);
    save();
    return send(res, 200, { ok: true, applied: re });
  }
  if (m === 'POST' && p === '/api/reset') { if (!memoryOnly) fs.writeFileSync(DB_PATH, fs.readFileSync(SEED_PATH)); db = loadDb(); db._rev = 0; save(false); Chat.sessions.clear(); return send(res, 200, { ok: true }); }

  if (m === 'POST' && p === '/api/weekly') { // log (or overwrite) a week of actuals for a campaign
    const b = await readBody(req);
    const c = db.campaigns.find(x => x.id === b.campaignId); if (!c) return send(res, 400, { error: 'unknown campaign' });
    const week = Math.round(num(b.week)); if (week < 1 || week > db.festival.totalPlanWeeks) return send(res, 400, { error: 'week out of range' });
    const row = { campaignId: c.id, week, reach: Math.max(0, num(b.reach)), registrations: Math.max(0, num(b.registrations)), spend: Math.max(0, num(b.spend)) };
    const i = db.weekly.findIndex(w => w.campaignId === c.id && w.week === week);
    if (i >= 0) db.weekly[i] = row; else db.weekly.push(row);
    if (week > db.festival.weeksCompleted) db.festival.weeksCompleted = week;
    if (c.status === 'planned') c.status = 'active';
    log(`Logged week ${week} for ${c.id}: reach ${row.reach}, regs ${row.registrations}, spend ${row.spend}`); save();
    return send(res, 200, { ok: true });
  }
  if (m === 'PATCH' && p.startsWith('/api/campaigns/')) {
    const c = db.campaigns.find(x => x.id === p.split('/').pop()); if (!c) return send(res, 404, { error: 'not found' });
    const b = await readBody(req), ch = [];
    for (const k of ['status', 'owner', 'notes']) if (b[k] !== undefined && b[k] !== c[k]) { ch.push(`${k}: ${c[k]} → ${b[k]}`); c[k] = String(b[k]); }
    if (b.budget !== undefined && num(b.budget) !== c.budget) { ch.push(`budget: ${c.budget} → ${num(b.budget)}`); c.budget = Math.max(0, num(b.budget)); }
    if (b.plan) for (const k of ['reach', 'regRate', 'showRate', 'startWeek', 'endWeek', 'upliftPts']) if (b.plan[k] !== undefined && num(b.plan[k]) !== c.plan[k]) { ch.push(`plan.${k}: ${c.plan[k]} → ${num(b.plan[k])}`); c.plan[k] = num(b.plan[k]); }
    if (ch.length) { log(`Campaign ${c.id} updated (${ch.join('; ')})`); save(); }
    return send(res, 200, { ok: true });
  }
  if (m === 'PATCH' && p === '/api/festival') {
    const b = await readBody(req);
    for (const k of ['weeksCompleted', 'capacityUnique', 'overlap']) if (b[k] !== undefined) db.festival[k] = num(b[k], db.festival[k]);
    if (b.targets) for (const k of ['base', 'stretch']) if (b.targets[k] !== undefined) db.festival.targets[k] = num(b.targets[k], db.festival.targets[k]);
    log('Festival settings updated'); save(); return send(res, 200, { ok: true });
  }
  if (m === 'POST' && p === '/api/tasks') {
    const b = await readBody(req); if (!b.title) return send(res, 400, { error: 'title required' });
    const list = Array.isArray(b.tasks) ? b.tasks : [b];
    const made = list.map(t => Chat.addTask(db, { title: String(t.title).slice(0, 300), campaignId: t.campaignId || null, owner: t.owner || 'Riya', due: t.due || Chat.today(db), priority: t.priority || 'medium' }));
    if (!Array.isArray(b.tasks) && b.createdBy !== 'ai-copilot') made[0].createdBy = 'user';
    save(); return send(res, 200, { ok: true, tasks: made });
  }
  if (m === 'POST' && p === '/api/tasks/bulk') { // used by chat confirm button
    const b = await readBody(req);
    const made = (b.tasks || []).map(t => Chat.addTask(db, t)); save(); return send(res, 200, { ok: true, tasks: made });
  }
  if ((m === 'PATCH' || m === 'DELETE') && p.startsWith('/api/tasks/')) {
    const id = p.split('/').pop(); const i = db.tasks.findIndex(t => t.id === id); if (i < 0) return send(res, 404, { error: 'not found' });
    if (m === 'DELETE') { const [t] = db.tasks.splice(i, 1); log(`Task ${t.id} deleted`); save(); return send(res, 200, { ok: true }); }
    const b = await readBody(req), t = db.tasks[i];
    for (const k of ['title', 'owner', 'due', 'status', 'priority', 'campaignId']) if (b[k] !== undefined) t[k] = b[k] === '' ? null : b[k];
    log(`Task ${t.id} updated (${Object.keys(b).join(', ')})`); save(); return send(res, 200, { ok: true });
  }
  if (m === 'POST' && p === '/api/chat') {
    const b = await readBody(req);
    if (!b.message || !String(b.message).trim()) return send(res, 400, { error: 'message required' });
    maybeSyncSnapshot(b.snapshot);
    const r = await Chat.handleChat(db, { message: String(b.message).slice(0, 1000), history: b.history, sessionId: b.sessionId || 'default', sessionState: b.sessionState });
    if (r.changed) save();
    return send(res, 200, { ...r, ...(r.changed && ephemeral ? { snapshot: db } : {}) });
  }
  return send(res, 404, { error: 'no such endpoint' });
}

async function handler(req, res) {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    let f = url.pathname === '/' ? '/index.html' : url.pathname;
    const fp = path.join(__dirname, 'public', path.normalize(f).replace(/^(\.\.[/\\])+/, ''));
    if (!fp.startsWith(path.join(__dirname, 'public')) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) return send(res, 404, 'not found', 'text/plain');
    send(res, 200, fs.readFileSync(fp), MIME[path.extname(fp)] || 'application/octet-stream');
  } catch (e) { console.error(e); send(res, 500, { error: String(e.message || e) }); }
}

if (require.main === module) {
  http.createServer(handler).listen(PORT, () => console.log(`Growth Center on http://localhost:${PORT}  (LLM mode: ${process.env.GEMINI_API_KEY ? 'Gemini' : 'local analyst'})`));
}

module.exports = handler;
