'use strict';
// Verifies analytics consistency, reallocation idempotency, direct chat confirm, and HTTP handler routes.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const A = require('../lib/analytics');
const Chat = require('../lib/chat');

const seed = () => JSON.parse(fs.readFileSync(path.join(__dirname, '../data/seed.json'), 'utf8'));

function invoke(handler, method, url, body) {
  return new Promise((resolve, reject) => {
    const raw = body !== undefined ? JSON.stringify(body) : '';
    const req = Readable.from(raw ? [Buffer.from(raw)] : []);
    req.method = method;
    req.url = url;
    req.headers = { 'content-type': 'application/json' };
    let status = 200;
    const headers = {};
    const chunks = [];
    const res = {
      writeHead(code, h) { status = code; Object.assign(headers, h || {}); },
      end(chunk) {
        if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        resolve({ status, headers, body: Buffer.concat(chunks).toString('utf8') });
      },
    };
    Promise.resolve(handler(req, res)).catch(reject);
  });
}

(async () => {
  // 1. Direct confirm right after "What should we do next?"
  const db1 = seed();
  const r1 = await Chat.handleChat(db1, { message: 'What should we do next?', sessionId: 'direct-confirm' });
  assert(Array.isArray(r1.proposal) && r1.proposal.length > 0, 'expected proposal on recommendations');
  const before = db1.tasks.length;
  const r2 = await Chat.handleChat(db1, { message: 'confirm', sessionId: 'direct-confirm' });
  assert.strictEqual(r2.changed, true, 'expected direct confirm to create tasks');
  assert.strictEqual(db1.tasks.length, before + r1.proposal.length);

  // 2. Reallocation recommendation should not infinitely re-freeze in the same week
  const db2 = seed();
  const rec1 = A.recommendReallocation(db2);
  assert(rec1.pool > 0 && rec1.allocations.length > 0, 'expected initial reallocation pool');
  for (const x of rec1.from) {
    const c = db2.campaigns.find(k => k.id === x.id);
    c.budget -= x.release;
    if (x.why === 'STOP') c.status = 'stopped';
    else c.freezeAppliedWeek = db2.festival.weeksCompleted;
  }
  for (const a of rec1.allocations) db2.campaigns.find(k => k.id === a.to).budget += a.add;
  const rec2 = A.recommendReallocation(db2);
  assert.strictEqual(rec2.pool, 0, 'expected pool to be 0 right after applying reallocation');

  // 3. HTTP handler route checks (in-process)
  const handler = require('../server');
  const h = await invoke(handler, 'GET', '/api/health');
  assert.strictEqual(h.status, 200);
  const html = await invoke(handler, 'GET', '/');
  assert.strictEqual(html.status, 200);
  assert(html.body.includes('Spectrum 2027'));
  const ov = await invoke(handler, 'GET', '/api/overview');
  assert.strictEqual(ov.status, 200);
  assert.strictEqual(JSON.parse(ov.body).weeksCompleted, 3);
  const apply = await invoke(handler, 'POST', '/api/reallocation/apply', {});
  assert.strictEqual(apply.status, 200);
  const apply2 = await invoke(handler, 'POST', '/api/reallocation/apply', {});
  assert.strictEqual(apply2.status, 400);
  const reset = await invoke(handler, 'POST', '/api/reset', {});
  assert.strictEqual(reset.status, 200);

  // 4. Vercel api/[...route].js catch-all adapter check
  const vercelHandler = require('../api/[...route]');
  const vh = await invoke(vercelHandler, 'GET', '/api/overview');
  assert.strictEqual(vh.status, 200);
  assert.strictEqual(JSON.parse(vh.body).weeksCompleted, 3);
  const vhRoute = await invoke(vercelHandler, 'GET', '/api/[...route]?route=overview');
  assert.strictEqual(vhRoute.status, 200);
  assert.strictEqual(JSON.parse(vhRoute.body).weeksCompleted, 3);

  // 5. Atomic bootstrap / action & stateless chat session sync (Vercel multi-instance simulation)
  const boot = await invoke(vercelHandler, 'GET', '/api/bootstrap');
  assert.strictEqual(boot.status, 200);
  const bootJson = JSON.parse(boot.body);
  assert(bootJson.overview && bootJson.state && bootJson.reallocation);

  const act1 = await invoke(vercelHandler, 'POST', '/api/action', {
    method: 'POST',
    path: '/api/tasks',
    body: { title: 'Verify serverless sync task', owner: 'Riya', priority: 'high' },
  });
  assert.strictEqual(act1.status, 200);
  const act1Json = JSON.parse(act1.body);
  const createdTask = act1Json.tasks[0];
  assert(act1Json.state.tasks.some(t => t.id === createdTask.id));

  // Simulate another serverless instance only having seed data, hydrated via snapshot on delete
  const staleSnap = JSON.parse(JSON.stringify(act1Json.state));
  const reset2 = await invoke(handler, 'POST', '/api/reset', {});
  assert.strictEqual(reset2.status, 200);
  const syncSeed = seed();
  syncSeed.tasks = staleSnap.tasks;
  syncSeed._rev = act1Json.state.rev;
  const act2 = await invoke(vercelHandler, 'POST', '/api/action', {
    method: 'DELETE',
    path: '/api/tasks/' + createdTask.id,
    snapshot: syncSeed,
  });
  assert.strictEqual(act2.status, 200);
  assert(!JSON.parse(act2.body).state.tasks.some(t => t.id === createdTask.id));

  // Simulate two different serverless instances for chat confirm via sessionState
  const c1 = await invoke(vercelHandler, 'POST', '/api/chat', { message: 'What should we do next?', sessionId: 'vercel-s1' });
  assert.strictEqual(c1.status, 200);
  const c1Json = JSON.parse(c1.body);
  assert(c1Json.sessionState && Array.isArray(c1Json.sessionState.pending) && c1Json.sessionState.pending.length > 0);
  Chat.sessions.clear(); // wipe server memory as if hitting a new Vercel lambda
  const c2 = await invoke(vercelHandler, 'POST', '/api/chat', {
    message: 'confirm',
    sessionId: 'vercel-s1',
    sessionState: c1Json.sessionState,
  });
  assert.strictEqual(c2.status, 200);
  const c2Json = JSON.parse(c2.body);
  assert.strictEqual(c2Json.changed, true);
  assert.strictEqual(c2Json.sessionState.pending, null);
  await invoke(handler, 'POST', '/api/reset', {});
  console.log('ALL API & ANALYTICS TESTS PASSED');
})();
