// Exercises the chatbot against the seed data: grounded answers, follow-ups, calculations,
// unanswerable questions, confirm-to-create tasks, and changed-data re-analysis.
const fs = require('fs'), os = require('os'), path = require('path');
const Chat = require('../lib/chat'), A = require('../lib/analytics');
const db = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/seed.json')));
let n = 0;
const ask = async (q, sid = 't') => { const r = await Chat.handleChat(db, { message: q, sessionId: sid }); console.log(`\n#${++n} Q: ${q}\n[${r.mode}] ${r.reply}`); if (r.proposal) console.log('  -> proposal:', r.proposal.length); return r; };
(async () => {
  await ask('How are we doing overall?');
  await ask('Which campaign is underperforming?');
  await ask('Why is the creator one so bad?');
  await ask('and what if its registration rate hit 0.6%?');
  await ask('what was the show up rate last year for creators?');
  await ask('Move 30k from C9 to C4');
  await ask('How many registrations do we need per week to hit target?');
  await ask('What is the revenue from ticket sales?');
  await ask('Which college gave the most registrations?');
  await ask('calculate 2300 / 2521 * 100');
  await ask('What should we do next?');
  await ask('create tasks from this');
  const before = db.tasks.length;
  await ask('confirm');
  console.log('\nTasks before/after confirm:', before, db.tasks.length);
  await ask('show overdue tasks');
  // changed data: C2 recovers
  db.weekly.push({ campaignId: 'C2', week: 3, reach: 5800, registrations: 400, spend: 6000 });
  db.weekly = db.weekly.filter((w, i, a) => !(w.campaignId === 'C2' && w.week === 3 && w.registrations === 110));
  await ask('How is the degree campaign doing now?');
  await ask('asdf qwerty');
})();
