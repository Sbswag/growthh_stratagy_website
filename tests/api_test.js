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

  // 4. Vercel api/index.js rewrite adapter check
  const vercelHandler = require('../api/index');
  const vh = await invoke(vercelHandler, 'GET', '/api/index.js?__path=overview');
  assert.strictEqual(vh.status, 200);
  assert.strictEqual(JSON.parse(vh.body).weeksCompleted, 3);
  console.log('ALL API & ANALYTICS TESTS PASSED');
})();
