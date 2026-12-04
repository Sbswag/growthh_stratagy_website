'use strict';
/**
 * Embedded AI Growth Analyst.
 *
 * Two modes share the SAME tool layer (all numbers come from lib/analytics.js over the live DB):
 *   1. LLM mode   - if GEMINI_API_KEY is set, Gemini does function-calling against the tools below.
 *   2. Local mode - a deterministic analyst (intent + entity parsing, conversation memory, calculators,
 *                   answerability check). No key needed; this is what runs by default.
 * In both modes nothing is hardcoded: answers are computed from current campaign data.
 */
const A = require('./analytics');

const nf = x => x === null || x === undefined ? 'n/a' : Math.round(x).toLocaleString('en-IN');
const inr = x => x === null || x === undefined ? 'n/a' : (Math.abs(x) >= 100000 ? '₹' + (x / 100000).toFixed(2) + 'L' : '₹' + nf(x));
const pc = (x, d = 0) => x === null || x === undefined ? 'n/a' : (x * 100).toFixed(d) + '%';

// ---------------------------------------------------------------- tool layer
function today(db) {
  const d = new Date(A.weekDates(db.festival, db.festival.weeksCompleted).to + 'T00:00:00Z');
  return new Date(d.getTime() + 864e5).toISOString().slice(0, 10);
}
function tools(db) {
  const ov = () => A.overview(db);
  return {
    get_overview() {
      const o = ov();
      return {
        as_of: o.asOf, weeks_completed: o.weeksCompleted, weeks_left: o.weeksLeft,
        targets: o.targets, funnel: o.funnel, gaps: o.gaps, budget: o.budget, required_regs_per_week: o.requiredRegsPerWeek,
        campaigns: o.campaigns.map(slim),
      };
    },
    get_campaign({ id }) {
      const m = ov().campaigns.find(c => c.id === String(id).toUpperCase());
      return m ? slim(m, true) : { error: 'unknown campaign id ' + id };
    },
    get_tasks({ status, owner, campaignId, overdue } = {}) {
      const t0 = today(db);
      let ts = db.tasks.map(t => ({ ...t, overdue: t.status !== 'done' && t.due < t0 }));
      if (status) ts = ts.filter(t => t.status === status);
      if (owner) ts = ts.filter(t => t.owner.toLowerCase() === String(owner).toLowerCase());
      if (campaignId) ts = ts.filter(t => t.campaignId === campaignId);
      if (overdue) ts = ts.filter(t => t.overdue);
      return { today: t0, tasks: ts };
    },
    get_history() {
      const h = db.historical.map(r => ({ ...r, show_rate: r.registrations ? r.attendees / r.registrations : null, reg_rate: r.reach ? r.registrations / r.reach : null, cost_per_attendee: r.attendees ? r.spend / r.attendees : null }));
      return { last_edition_attendees: db.festival.targets.lastEdition, channels: h, source: 'simulated stand-in for provided dataset' };
    },
    calculate({ expression }) {
      if (!/^[0-9+\-*/().,%\s^e]+$/i.test(expression)) return { error: 'only arithmetic allowed' };
      try { const v = Function('"use strict";return (' + expression.replace(/,/g, '').replace(/\^/g, '**') + ')')(); return { expression, value: v }; } catch (e) { return { error: String(e) }; }
    },
    simulate_reallocation({ from, to, amount }) { return A.simulateReallocation(db, String(from).toUpperCase(), String(to).toUpperCase(), Number(amount)); },
    recommend_reallocation() { return A.recommendReallocation(db); },
    what_if_reg_rate({ id, reg_rate }) {
      const m = ov().campaigns.find(c => c.id === String(id).toUpperCase());
      if (!m) return { error: 'unknown campaign' };
      const o = ov();
      const remainingReach = Math.max(m.planReach - m.reach, 0);
      const newRegs = m.regs + remainingReach * reg_rate;
      const dRegs = newRegs - m.projRegs;
      const show = m.showRate + (m.nurtureEligible ? o.funnel.nurtureUpliftPts : 0);
      return { campaign: m.id, assumed_reg_rate_on_remaining_reach: reg_rate, planned_reach_remaining: remainingReach, projected_regs_now: m.projRegs, projected_regs_if: newRegs, delta_attendees: dRegs * show * (1 - db.festival.overlap), assumption: 'plan reach is delivered; show rate = plan show rate (+nurture uplift if active)' };
    },
    propose_tasks({ tasks }) { return { proposal: tasks }; },
  };
}
function slim(m, full) {
  const o = { id: m.id, name: m.name, status: m.status, owner: m.owner, decision: m.decision, reason: m.reason, bottleneck: m.bottleneck, flags: m.tags, core_bet: m.core,
    reach: m.reach, regs: m.regs, reg_rate: m.regRate, plan_reg_rate: m.planRegRate, spent: m.spent, budget: m.budget,
    pace_regs: m.pace.regs, pace_reach: m.pace.reach, pace_spend: m.pace.spend, cost_index_vs_plan: m.costRatio,
    weeks_active: m.weeksActive, projected_regs: m.projRegs, projection_confidence: m.confidence };
  if (full) { Object.assign(o, { expected_to_date: m.expected, plan: { reach: m.planReach, regs: m.planRegs, show_rate: m.showRate }, cost_per_reg: m.costPerReg, evidence: m.evidence, audience: m.audience }); }
  return o;
}

// ---------------------------------------------------------------- entity parsing
const ALIAS = {
  C1: ['engineering', 'eng ', 'tech colleges', 'c1'], C2: ['degree', 'management', 'mgmt', 'c2'], C3: ['squad', 'referral loop', 'c3'],
  C4: ['qualifier', 'competition', 'circuit', 'c4'], C5: ['creator', 'meme', 'influencer', 'instagram', 'c5'], C6: ['tech-park', 'tech park', 'techpark', 'professionals', 'c6'],
  C7: ['nurture', 'whatsapp', 'show-up engine', 'showup engine', 'c7'], C8: ['returning', 're-engage', 'reengage', 'last year attendees', 'c8'], C9: ['paid', 'retarget', 'meta ads', 'c9'],
};
function findCampaigns(q) {
  const s = ' ' + q.toLowerCase() + ' ';
  const hit = new Set();
  for (const [id, al] of Object.entries(ALIAS)) for (const a of al) { if (a.startsWith('c') && a.length === 2 ? new RegExp('\\b' + a + '\\b').test(s) : s.includes(a)) hit.add(id); }
  if (/ambassador|campus rep/.test(s) && !hit.has('C1') && !hit.has('C2')) { hit.add('C1'); hit.add('C2'); }
  return [...hit];
}
function parseMoney(txt) {
  const m = txt.toLowerCase().match(/(?:₹|rs\.?|inr)?\s*([\d,.]+)\s*(k|l|lakh|lakhs)?/);
  if (!m) return null;
  let v = parseFloat(m[1].replace(/,/g, '')); if (Number.isNaN(v)) return null;
  if (m[2] === 'k') v *= 1000; else if (m[2]) v *= 100000;
  return v;
}

// ---------------------------------------------------------------- unanswerable detection
const UNSUPPORTED = [
  [/revenue|profit|ticket (price|sales|revenue)|sponsor|roi in rupees|earning/, 'revenue, ticket price or sponsorship figures'],
  [/nps|sentiment|satisf|feedback|review|survey/, 'sentiment / satisfaction data'],
  [/gender|male|female|demograph|age group|income/, 'demographic breakdowns'],
  [/which college|college[- ]wise|per college|by college|each college|college name/, 'college-level registrations (data is per campaign, not per college)'],
  [/creator[- ]wise|which creator|individual creator|per creator|follower/, 'creator-level performance'],
  [/footfall|gate|entry data|day[- ]wise attendance|crowd|queue/, 'on-ground footfall (the festival has not happened; attendees are projections)'],
  [/weather|rain|competitor fest|other fests|clash/, 'external factors like weather or competing events'],
  [/click|ctr|impression|cpm|cpc|bounce|session|funnel drop on (the )?(page|website)|device/, 'web/ads analytics (clicks, CTR, impressions, page drop-off)'],
  [/merch|food|stall|accommodation|volunteer/, 'festival operations data (merch, food, stalls, volunteers)'],
];
function unanswerable(q) {
  const s = q.toLowerCase();
  for (const [re, what] of UNSUPPORTED) if (re.test(s)) return what;
  return null;
}

// ---------------------------------------------------------------- local analyst
function dataMenu() {
  return 'What I *can* see: campaign plans and budgets, weekly reach / registrations / spend actuals (weeks 1–' + 'N), last-edition channel history, tasks, owners and due dates.';
}

function localAnswer(db, message, S) {
  const T = tools(db);
  const q = message.trim();
  const ql = q.toLowerCase();
  const ids = findCampaigns(q);
  const ov = A.overview(db);
  const by = Object.fromEntries(ov.campaigns.map(m => [m.id, m]));
  const out = (reply, extra = {}) => ({ reply, ...extra });
  const mention = ids[0];
  const pronoun = /\b(it|that one|this one|that campaign|its|them)\b/.test(ql);
  const subject = mention || (pronoun || /^(why|and|what about|how about)/.test(ql) ? S.lastCampaign : null);

  // --- confirm / cancel a pending task proposal
  if (S.pending && /^(yes|y|confirm|confirmed|do it|go ahead|create (them|those|these|it)|add (them|those|these|it)|ok(ay)?|sure|approve)\b/.test(ql)) {
    const created = S.pending.map(t => addTask(db, t));
    S.pending = null;
    return out(`Done — created ${created.length} task${created.length > 1 ? 's' : ''}:\n` + created.map(t => `• **${t.id}** ${t.title} — ${t.owner}, due ${t.due}`).join('\n') + '\n\nThey now appear in the Tasks tab, and the overdue / open-task counts are updated.', { changed: true });
  }
  if (S.pending && /^(no|cancel|never ?mind|don'?t|skip|discard)\b/.test(ql)) { S.pending = null; return out('Okay — discarded the proposed tasks. Nothing was changed.'); }

  // --- unanswerable
  const un = unanswerable(q);
  if (un && !/task|owner|due/.test(ql)) {
    return Object.assign(proposal(S, [{ title: 'Source missing data: ' + un, owner: 'Arjun', campaignId: null, priority: 'medium', dueInDays: 7 }], db,
      `I can’t answer that from the data in this app — it doesn’t contain ${un}. I’d only be guessing, so I won’t.\n\n${dataMenu().replace('N', String(db.festival.weeksCompleted))}\n\nTo make it answerable we’d need an export covering ${un}. Want me to add a task for that? Nothing is saved until you confirm.`), { confidence: 'insufficient data' });
  }

  // --- create task intent (explicit)
  if (/\b(create|add|make|log|set up|open)\b.*\b(task|action|todo|to-do|tasks|actions)\b/.test(ql) || /\b(turn|convert).*(into|to) (tasks|actions)/.test(ql)) {
    const m = q.match(/task(?:s)?(?: to| for| called| titled|:)?\s+(.+)$/i);
    let props = [];
    if (m && m[1] && m[1].length > 6 && !/^(from|based|for (these|that|those|the)|these|those|that)/i.test(m[1])) {
      const cid = ids[0] || S.lastCampaign || null;
      props = [{ title: m[1].replace(/[.?!]+$/, '').replace(/^./, c => c.toUpperCase()), campaignId: cid, owner: cid && by[cid] ? by[cid].owner : 'Riya', priority: 'medium', dueInDays: 5 }];
    } else if (S.lastRecs && S.lastRecs.length) props = S.lastRecs;
    else props = recommendTasks(db, ov, by);
    return proposal(S, props, db, 'Here’s what I’d add. Nothing is saved until you confirm.');
  }

  // --- reallocation / money moves
  const mv = ql.match(/(?:move|shift|reallocate|transfer|redirect)\s+(?:₹|rs\.?)?\s*([\d.,]+\s*(?:k|l|lakh)?)\s*(?:from)?\s*(.*?)\s*(?:to|into)\s+(.*)$/);
  if (mv && findCampaigns(mv[2]).length && findCampaigns(mv[3]).length) {
    const amt = parseMoney(mv[1]); const from = findCampaigns(mv[2])[0], to = findCampaigns(mv[3])[0];
    const r = T.simulate_reallocation({ from, to, amount: amt });
    S.lastCampaign = to;
    return out(`**Simulation: move ${inr(amt)} from ${by[from].name} (${from}) to ${by[to].name} (${to})**\n` +
      (r.capped ? `• Only ${inr(r.unspentFrom)} is unspent in ${from}, so I capped the move at ${inr(r.moved)}.\n` : '') +
      `• Registrations lost in ${from}: ~${nf(r.lostRegs)}; gained in ${to}: ~${nf(r.gainRegs)}\n• **Net effect on attendees: ${r.deltaAttendees >= 0 ? '+' : ''}${nf(r.deltaAttendees)}**\n\n` +
      `*Evidence:* observed regs-per-rupee ${r.effFrom.toFixed(4)} (${from}) vs ${r.effTo.toFixed(4)} (${to}). *Assumptions:* ${r.assumptions.join('; ')}. ` +
      (by[to].weeksActive < 2 ? `Caution: ${to} has under 2 weeks of data, so its efficiency is mostly plan-based.` : ''));
  }

  // --- what-if reg rate
  const wi = ql.match(/(?:if|what if|suppose).*?(\d+(?:\.\d+)?)\s*%/);
  if (wi && subject && /(reg|conversion|rate|convert)/.test(ql)) {
    const r = T.what_if_reg_rate({ id: subject, reg_rate: parseFloat(wi[1]) / 100 });
    S.lastCampaign = subject;
    return out(`**What-if: ${subject} registration rate = ${wi[1]}% on its remaining planned reach**\n• Remaining planned reach: ${nf(r.planned_reach_remaining)}\n• Projected registrations: ${nf(r.projected_regs_now)} now → **${nf(r.projected_regs_if)}**\n• Effect on festival attendees: **${r.delta_attendees >= 0 ? '+' : ''}${nf(r.delta_attendees)}**\n\n*Assumption:* ${r.assumption}. Current observed rate is ${pc(by[subject].regRate, 2)} vs plan ${pc(by[subject].planRegRate, 2)}.` +
      (parseFloat(wi[1]) / 100 < by[subject].planRegRate ? `\n\nNote: ${wi[1]}% is still below the ${pc(by[subject].planRegRate, 2)} plan rate, so the projection *falls* versus today’s plan-weighted estimate — but it is far above the ${pc(by[subject].regRate, 2)} actually observed so far.` : ''));
  }

  // --- required run-rate
  if (/(per week|weekly|run[- ]?rate|need(ed)? (to|per)|required)/.test(ql) && /(reg|attend|target|hit|reach)/.test(ql) && !subject) {
    const f = ov.funnel, need = ov.targets.base * 1 / f.avgShowRate / (1 - db.festival.overlap);
    return out(`To land the **${nf(ov.targets.base)}** base target at the current blended show-up rate (${pc(f.avgShowRate)}) and ${pc(db.festival.overlap)} channel overlap, we need about **${nf(need)} registrations in total**. We have ${nf(f.regs)} so far (${pc(f.regsPace)} of plan-to-date), which leaves ~${nf(Math.max(need - f.regs, 0))} over ${ov.weeksLeft} weeks ≈ **${nf(Math.max(need - f.regs, 0) / ov.weeksLeft)} per week** on average (the plan is back-loaded, so early weeks can run lower and late weeks higher). For the stretch target (${nf(ov.targets.stretch)}) the need is ~${nf(ov.targets.stretch / f.avgShowRate / (1 - db.festival.overlap))} registrations — beyond that the venue ceiling (${nf(ov.targets.capacity)}) binds anyway.\n\n*Assumption:* show-up rate and overlap are plan parameters, not measured for this edition yet.`);
  }

  // --- arithmetic
  const ar = q.match(/(?:calculate|compute|what is|what's|=)\s*([0-9+\-*/().,%\s]+)\??$/i);
  if (ar && /[+\-*/]/.test(ar[1]) && /\d/.test(ar[1])) {
    const r = T.calculate({ expression: ar[1].replace(/%/g, '/100') });
    if (!r.error) return out(`${ar[1].trim()} = **${Number.isInteger(r.value) ? nf(r.value) : r.value.toFixed(4)}**`);
  }

  // --- history / benchmarks
  if (/(last (year|edition)|historical|history|previous|benchmark|2026 edition|prior)/.test(ql)) {
    const h = T.get_history();
    const lines = h.channels.map(r => `• ${r.channel}: ${nf(r.registrations)} regs → ${nf(r.attendees)} attended (${pc(r.show_rate)} show-up)` + (r.reg_rate ? `, reg rate ${pc(r.reg_rate, 2)}` : '') + (r.spend ? `, ₹${nf(r.cost_per_attendee)}/attendee` : ''));
    let cmp = '';
    if (subject && by[subject] && by[subject].type !== 'enabler') cmp = `\n\nFor ${subject} the plan assumes a ${pc(by[subject].showRate)} show-up rate and ${pc(by[subject].planRegRate, 2)} registration rate.`;
    return out(`**Last edition: ${nf(h.last_edition_attendees)} attendees** (simulated stand-in for the provided dataset)\n${lines.join('\n')}${cmp}\n\nThis year’s base target (${nf(ov.targets.base)}) is ${pc(ov.targets.base / h.last_edition_attendees - 1)} above last edition.`);
  }

  // --- tasks
  if (/\b(task|tasks|overdue|owner|due|deadline|blocked|action items?|to-?do)\b/.test(ql) && !/create|add |make /.test(ql)) {
    const od = /overdue|late|behind/.test(ql);
    const ownerM = ql.match(/\b(riya|karan|meera|arjun|sana|aditi)\b/);
    const r = T.get_tasks({ overdue: od || undefined, owner: ownerM && ownerM[1], campaignId: mention });
    const open = r.tasks.filter(t => t.status !== 'done');
    const list = (od || ownerM || mention ? r.tasks : open).map(t => `• **${t.id}** ${t.title} — ${t.owner}, due ${t.due}, ${t.status.replace('_', ' ')}${t.overdue ? ' ⚠ overdue' : ''}`);
    const blockers = open.filter(t => /whatsapp/i.test(t.title)).length ? '\n\nDependency to watch: the WhatsApp Business API approval gates the show-up engine (Idea 5), which is worth ~' + nf(ov.funnel.projectedAttendees - ov.funnel.projectedAttendeesWithoutNurture) + ' projected attendees.' : '';
    return out(`As of ${r.today}: ${open.length} open task(s), ${r.tasks.filter(t => t.overdue).length} overdue.\n${list.join('\n') || '• none match'}${blockers}`);
  }

  // --- budget
  if (/(budget|spend|spent|burn|overspend|money|cost|cac|cpa|per attendee|per registration)/.test(ql)) {
    if (subject && by[subject]) {
      const m = by[subject]; S.lastCampaign = subject;
      return out(`**${m.name} (${m.id}) — spend**\n• Spent ${inr(m.spent)} of ${inr(m.budget)} (${pc(m.spendPct)}); plan-to-date spend is ${inr(m.expected.spend)} → spend pace ${pc(m.pace.spend)}\n• Cost per registration: ${m.costPerReg ? '₹' + nf(m.costPerReg) : 'n/a'} actual vs ₹${nf(m.planCostPerReg)} full-plan average (index vs plan-to-date: ${m.costRatio ? m.costRatio.toFixed(2) + 'x' : 'n/a'})\n• Registrations pace ${pc(m.pace.regs)}\n\nDecision signal: **${m.decision}** — ${m.reason}`);
    }
    const rows = ov.campaigns.filter(m => m.spent > 0).sort((a, b) => (b.costRatio || 0) - (a.costRatio || 0));
    return out(`**Budget:** ${inr(ov.budget.spent)} spent of ${inr(ov.budget.allocated)} allocated (+${inr(ov.budget.contingency)} contingency); ${inr(ov.budget.remaining)} unspent.\n` +
      rows.map(m => `• ${m.id} ${m.name}: ${inr(m.spent)} (${pc(m.spendPct)} of its budget), cost index ${m.costRatio ? m.costRatio.toFixed(2) + 'x' : 'n/a'} vs plan-to-date, regs pace ${pc(m.pace.regs)}`).join('\n') +
      `\n\n*Reading the index:* >1.0x means we pay more per registration than the plan implies at this point; the worst offender is **${rows[0].name}**.`);
  }

  // --- explicit bottleneck / funnel
  if (/(bottleneck|funnel|leak|drop[- ]?off|conversion)/.test(ql) && !mention) {
    const f = ov.funnel;
    const bn = ov.campaigns.filter(m => m.bottleneck).map(m => `• **${m.name}** — ${m.bottleneck}: registration rate ${pc(m.regRate, 2)} vs plan ${pc(m.planRegRate, 2)}, reach pace ${pc(m.pace.reach)}`);
    return out(`**Funnel to date (weeks 1–${ov.weeksCompleted}):** reach ${nf(f.reach)} → registrations ${nf(f.regs)} (${pc(f.regRate, 2)}) → projected attendees ${nf(f.projectedAttendees)} (blended show-up ${pc(f.avgShowRate)}, *assumed* — no attendance has happened yet).\n\n**Where it leaks:**\n${bn.join('\n') || '• no campaign flagged'}\n\nNote the biggest leak is *reach→registration*, not reach: ${nf(ov.campaigns.filter(m => m.bottleneck).reduce((s, m) => s + m.reach, 0))} people reached by flagged campaigns have converted at far below plan.`);
  }

  // --- single campaign detail / why
  if (subject && by[subject] && (!/(best|worst|rank|compare|which|overall|all campaigns)/.test(ql))) {
    const m = by[subject]; S.lastCampaign = subject;
    if (m.type === 'enabler') return out(`**${m.name}** is an enabler (it adds show-up uplift rather than registrations). Status: ${m.status}, starts week ${m.startWeek}. If it runs, it adds ~${nf(ov.funnel.projectedAttendees - ov.funnel.projectedAttendeesWithoutNurture)} projected attendees (uplift ${pc(ov.funnel.nurtureUpliftPts)} on eligible registrations — *an assumption*; no pilot measured yet). Blocker: ${db.tasks.filter(t => t.campaignId === 'C7' && t.status !== 'done').map(t => t.id + ' ' + t.title + ' (due ' + t.due + ')').join('; ') || 'none'}.`);
    if (!m.hasData) return out(`**${m.name}** has no actuals yet (status ${m.status}, planned start week ${m.startWeek}). Plan: ${nf(m.planReach)} reach × ${pc(m.planRegRate, 1)} = ${nf(m.planRegs)} registrations. Anything I say about its performance would be an assumption.`);
    const ev = [];
    ev.push(`Registrations ${nf(m.regs)} vs ${nf(m.expected.regs)} expected to date (${pc(m.pace.regs)})`);
    ev.push(`Reach ${nf(m.reach)} vs ${nf(m.expected.reach)} expected (${pc(m.pace.reach)})`);
    ev.push(`Registration rate ${pc(m.regRate, 2)} vs plan ${pc(m.planRegRate, 2)}`);
    ev.push(`Spend ${inr(m.spent)} vs ${inr(m.expected.spend)} expected (${pc(m.pace.spend)})`);
    if (m.evidence) ev.push(`Only ${pc(m.evidence.audienceInCityPct)} of its audience is in-city (${m.evidence.source})`);
    const notInData = /why/.test(ql) ? '\n\n**Not in the data:** I can see *that* conversion is low, not *why* (landing page friction, creative, or audience quality aren’t tracked). Those are hypotheses to test, not findings.' : '';
    return out(`**${m.name} (${m.id}) → ${m.decision}**\n${m.reason}\n\n*Evidence (actuals):*\n${ev.map(e => '• ' + e).join('\n')}\n\n*Diagnosis:* ${m.bottleneck ? 'bottleneck is **' + m.bottleneck + '**' : 'no structural bottleneck detected'}${m.tags.length ? '; flags: ' + m.tags.join(', ') : ''}.\n*Projection (assumption-based):* ${nf(m.projRegs)} registrations by festival; confidence ${m.confidence}.${notInData}`,
      { focus: m.id });
  }

  // --- best / worst / rank / scale / stop
  if (/(best|worst|underperform|perform|rank|compare|which (campaign|channel)|scale|stop|pause|kill|double down|winning|losing|working)/.test(ql)) {
    const live = ov.campaigns.filter(m => m.hasData && m.type !== 'enabler').sort((a, b) => (b.pace.regs || 0) - (a.pace.regs || 0));
    const lines = live.map(m => `• **${m.id} ${m.name}** — ${m.decision}: regs pace ${pc(m.pace.regs)}, cost index ${m.costRatio ? m.costRatio.toFixed(2) + 'x' : 'n/a'}${m.weeksActive < 2 ? ' (only ' + m.weeksActive + ' wk of data)' : ''}`);
    const pending = ov.campaigns.filter(m => !m.hasData && m.type !== 'enabler').map(m => m.id).join(', ');
    const re = A.recommendReallocation(db);
    S.lastRecs = recommendTasks(db, ov, by);
    S.lastCampaign = live[0] && live[0].id;
    const under = live.filter(m => ['CHANGE', 'STOP'].includes(m.decision)).map(m => m.id + ' ' + m.name);
    return out((/(underperform|worst|losing|bad)/.test(ql) ? `**Underperforming now:** ${under.join('; ') || 'none'}.\n\n` : '') + `**Campaign ranking by registration pace vs plan-to-date**\n${lines.join('\n')}\n\nNot started (no evidence yet): ${pending}.\n\n**Scale:** ${live.filter(m => m.decision === 'SCALE').map(m => m.id).join(', ') || 'none'} · **Change:** ${live.filter(m => m.decision === 'CHANGE').map(m => m.id).join(', ') || 'none'} · **Stop:** ${live.filter(m => m.decision === 'STOP').map(m => m.id).join(', ') || 'none'}\n` +
      (re.pool > 0 ? `\nFreeing ${inr(re.pool)} (${re.from.map(f => f.id + ' ' + inr(f.release)).join(', ')}) could fund: ${re.allocations.map(a => a.to + ' +' + inr(a.add)).join(', ') || 'no scale candidates'}.\n` : '') +
      `\nWant me to turn this into tasks? Say “create tasks from this”.`);
  }

  // --- overview / status / forecast
  if (/(how are we|on track|status|summary|overview|forecast|project|target|gap|stretch|overall|where do we stand|health|attendee|registr)/.test(ql) || /^(hi|hello|hey|help)\b/.test(ql)) {
    const f = ov.funnel, g = ov.gaps;
    const verdict = g.toBase <= 0 ? `projected to **meet the base target** (+${nf(-g.toBase)} headroom)` : `**${nf(g.toBase)} short** of the base target`;
    const risks = ov.campaigns.filter(m => ['CHANGE', 'STOP'].includes(m.decision)).map(m => `${m.id} (${m.decision})`);
    S.lastRecs = recommendTasks(db, ov, by);
    return out(`**As of ${ov.asOf} (week ${ov.weeksCompleted} of ${db.festival.totalPlanWeeks}):**\n• Funnel so far: reach ${nf(f.reach)} → ${nf(f.regs)} registrations (${pc(f.regRate, 2)}); pace ${pc(f.regsPace)} of plan-to-date\n• Projected attendees: **${nf(f.projectedAttendees)}** vs base ${nf(ov.targets.base)} / stretch ${nf(ov.targets.stretch)} / venue ceiling ${nf(ov.targets.capacity)} → ${verdict}; ${nf(g.toStretch)} short of stretch\n• Spend ${inr(ov.budget.spent)} of ${inr(ov.budget.allocated)}\n• Needs attention: ${risks.join(', ') || 'none'}\n\n**Confidence is low-to-medium:** ${pc(f.planOnlyShare)} of projected registrations come from campaigns with no actuals yet (plan-only), and show-up rates are assumptions until this edition’s data exists. Without the WhatsApp show-up engine the projection falls to ${nf(f.projectedAttendeesWithoutNurture)}.\n\nAsk me about any campaign, the biggest bottleneck, budget moves, or say “what should we do next?”.`);
  }

  // --- recommendations
  if (/(recommend|should we|what (should|do)|next step|priorit|advice|suggest|action plan)/.test(ql)) {
    const props = recommendTasks(db, ov, by);
    S.lastRecs = props;
    const normProps = props.map(p => normTask(db, p));
    S.pending = normProps;
    const re = A.recommendReallocation(db);
    return out(`**What I’d do this week, in order:**\n` + props.map((p, i) => `${i + 1}. ${p.title} *(${p.campaignId || 'all'}, ${p.owner}, ${p.priority})*${p.why ? ' — ' + p.why : ''}`).join('\n') +
      (re.pool > 0 ? `\n\nBudget: release ${inr(re.pool)} from ${re.from.map(f => f.id).join(' + ')}; re-deploy to ${re.allocations.map(a => a.to + ' +' + inr(a.add)).join(', ')} once those channels confirm pace for a second week.` : '') +
      `\n\nEvidence is limited to ${ov.weeksCompleted} weeks and ${ov.campaigns.filter(m => m.hasData).length} live campaigns, so treat C5 verdicts as provisional.\nSay “create tasks from this” (or press Confirm) to add these tasks.`, { proposal: normProps });
  }

  // --- fallback
  return out(`I’m not sure what you’re asking, and I’d rather not guess. I answer from this app’s live data: funnel & projections, campaign diagnosis (scale/change/stop), budget & cost index, last-edition history, tasks, and what-ifs (e.g. “move 30k from C9 to C4”, “what if C2 registration rate hits 3%”).\n\nTry: “Which campaign is underperforming and why?”, “How far are we from the base target?”, “What should we do next?”`);
}

function recommendTasks(db, ov, by) {
  const props = [];
  const add = (campaignId, title, priority, why, days = 3) => props.push({ title, campaignId, owner: campaignId && by[campaignId] ? by[campaignId].owner : 'Riya', priority, why, dueInDays: days });
  for (const m of ov.campaigns) {
    if (m.decision === 'STOP') add(m.id, `Pause ${m.name} and release ₹${nf(m.budget - m.spent)} unspent budget`, 'high', m.reason, 2);
    if (m.decision === 'CHANGE' && m.bottleneck === 'Reach -> Registration conversion') add(m.id, m.id === 'C5' ? 'Fix creator CTA: WhatsApp deep-link registration + in-city audience filter; freeze new creator payments' : `Fix ${m.name} onboarding/CTA to lift registration rate from ${pc(m.regRate, 1)} toward ${pc(m.planRegRate, 1)}`, 'high', m.reason, 4);
    if (m.decision === 'SCALE') add(m.id, `Scale ${m.name}: add capacity (events/ambassadors) funded from released budget`, 'medium', m.reason, 7);
  }
  if (db.tasks.some(t => t.status !== 'done' && /whatsapp/i.test(t.title) && t.due >= today(db))) add('C7', 'Escalate WhatsApp Business API approval (gates show-up engine)', 'medium', 'Idea 5 is worth the most per rupee but cannot launch without it', 3);
  const od = db.tasks.filter(t => t.status !== 'done' && t.due < today(db));
  if (od.length) add(od[0].campaignId, `Unblock overdue task ${od[0].id}: ${od[0].title}`, 'high', `${od.length} task(s) overdue`, 1);
  const rank = { high: 0, medium: 1, low: 2 };
  return props.sort((a, b) => rank[a.priority] - rank[b.priority]).slice(0, 5);
}

function proposal(S, props, db, lead) {
  const t0 = new Date(today(db) + 'T00:00:00Z');
  const norm = props.map(p => ({ title: p.title, campaignId: p.campaignId || null, owner: p.owner || 'Riya', priority: p.priority || 'medium', due: p.due || new Date(t0.getTime() + (p.dueInDays || 5) * 864e5).toISOString().slice(0, 10) }));
  S.pending = norm;
  return { reply: lead + '\n' + norm.map((t, i) => `${i + 1}. ${t.title} — ${t.owner}, due ${t.due}, ${t.priority}`).join('\n') + '\n\nReply **confirm** (or press the button) to create them, or **cancel**.', proposal: norm };
}

function addTask(db, t) {
  const n = db.tasks.reduce((m, x) => Math.max(m, parseInt(String(x.id).slice(1)) || 0), 0) + 1;
  const task = { id: 'T' + n, title: t.title, campaignId: t.campaignId || null, owner: t.owner || 'Riya', due: t.due, status: 'todo', priority: t.priority || 'medium', createdBy: 'ai-copilot' };
  db.tasks.push(task);
  (db.activity = db.activity || []).push({ at: new Date().toISOString(), text: `Task ${task.id} created via copilot: ${task.title}` });
  return task;
}

// ---------------------------------------------------------------- Gemini mode
const DECL = [
  { name: 'get_overview', description: 'Festival-level funnel, targets, gaps, budget and per-campaign diagnosis from live data.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'get_campaign', description: 'Full metrics and diagnosis for one campaign id (C1..C9).', parameters: { type: 'OBJECT', properties: { id: { type: 'STRING' } }, required: ['id'] } },
  { name: 'get_tasks', description: 'List tasks, optionally filtered.', parameters: { type: 'OBJECT', properties: { status: { type: 'STRING' }, owner: { type: 'STRING' }, campaignId: { type: 'STRING' }, overdue: { type: 'BOOLEAN' } } } },
  { name: 'get_history', description: 'Last-edition channel history (reach, registrations, attendees, show-up).', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'calculate', description: 'Evaluate an arithmetic expression exactly. Use for ALL math.', parameters: { type: 'OBJECT', properties: { expression: { type: 'STRING' } }, required: ['expression'] } },
  { name: 'simulate_reallocation', description: 'Estimate attendee impact of moving budget between campaigns.', parameters: { type: 'OBJECT', properties: { from: { type: 'STRING' }, to: { type: 'STRING' }, amount: { type: 'NUMBER' } }, required: ['from', 'to', 'amount'] } },
  { name: 'recommend_reallocation', description: 'Rule-based budget release/redeploy recommendation.', parameters: { type: 'OBJECT', properties: {} } },
  { name: 'what_if_reg_rate', description: 'Project impact if a campaign registration rate changes on remaining planned reach.', parameters: { type: 'OBJECT', properties: { id: { type: 'STRING' }, reg_rate: { type: 'NUMBER', description: 'fraction, e.g. 0.03' } }, required: ['id', 'reg_rate'] } },
  { name: 'propose_tasks', description: 'Propose tasks for the user to confirm. Does NOT save them.', parameters: { type: 'OBJECT', properties: { tasks: { type: 'ARRAY', items: { type: 'OBJECT', properties: { title: { type: 'STRING' }, campaignId: { type: 'STRING' }, owner: { type: 'STRING' }, priority: { type: 'STRING' }, dueInDays: { type: 'NUMBER' } }, required: ['title'] } } }, required: ['tasks'] } },
];
const SYSTEM = `You are the Growth Analyst copilot inside a college-festival growth command center (Spectrum 2027, Bengaluru, Challenge A: attendee growth).
Rules:
1. Answer ONLY from tool results. Call tools before stating any number. Use the calculate tool for arithmetic.
2. Separate EVIDENCE (actuals from tools) from ASSUMPTIONS (plan show-up rates, projections, uplift). Label them.
3. If the data cannot answer (revenue, ticket prices, demographics, per-college or per-creator stats, web analytics, sentiment, on-ground footfall, external factors), say so plainly, say what data would be needed, and do not guess.
4. Never invent causes. Low conversion is an observation; reasons are hypotheses unless a tool returns evidence.
5. For recommendations give scale/change/stop with the numbers behind them. To create work, call propose_tasks; never claim a task was created - the user must confirm.
6. Be concise: short paragraphs or bullets. Currency is INR. Mention data confidence when weeks_active < 2.`;

async function geminiAnswer(db, message, history, S) {
  const key = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const T = tools(db);
  const contents = [];
  for (const h of (history || []).slice(-8)) contents.push({ role: h.role === 'user' ? 'user' : 'model', parts: [{ text: h.text }] });
  contents.push({ role: 'user', parts: [{ text: message }] });
  let proposalOut = null; const used = [];
  for (let i = 0; i < 6; i++) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: SYSTEM }] }, contents, tools: [{ functionDeclarations: DECL }], generationConfig: { temperature: 0.2 } }),
    });
    if (!res.ok) throw new Error('Gemini HTTP ' + res.status + ' ' + (await res.text()).slice(0, 200));
    const data = await res.json();
    const parts = data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts || [];
    const calls = parts.filter(p => p.functionCall);
    if (!calls.length) {
      const text = parts.filter(p => !p.thought && p.text).map(p => p.text).join('').trim();
      if (proposalOut) { S.pending = proposalOut.map(t => normTask(db, t)); }
      return { reply: text || 'I could not produce an answer.', proposal: S.pending || null, tools_used: used, mode: 'gemini' };
    }
    contents.push({ role: 'model', parts });
    const resp = [];
    for (const c of calls) {
      const fn = T[c.functionCall.name]; used.push(c.functionCall.name);
      let r; try { r = fn ? fn(c.functionCall.args || {}) : { error: 'unknown tool' }; } catch (e) { r = { error: String(e) }; }
      if (c.functionCall.name === 'propose_tasks' && r.proposal) proposalOut = r.proposal;
      resp.push({ functionResponse: { name: c.functionCall.name, response: { result: r } } });
    }
    contents.push({ role: 'user', parts: resp });
  }
  throw new Error('tool loop limit');
}
function normTask(db, p) {
  const t0 = new Date(today(db) + 'T00:00:00Z');
  return { title: p.title, campaignId: p.campaignId || null, owner: p.owner || 'Riya', priority: p.priority || 'medium', due: p.due || new Date(t0.getTime() + (p.dueInDays || 5) * 864e5).toISOString().slice(0, 10) };
}

const sessions = new Map();
function snapshotSession(S) {
  return {
    pending: Array.isArray(S.pending) ? S.pending : null,
    lastRecs: Array.isArray(S.lastRecs) ? S.lastRecs : null,
    lastCampaign: S.lastCampaign || null,
  };
}
async function handleChat(db, { message, history, sessionId, sessionState }) {
  let S = sessions.get(sessionId);
  if (!S) { S = {}; sessions.set(sessionId, S); }
  if (sessionState && typeof sessionState === 'object') {
    S.pending = Array.isArray(sessionState.pending) ? sessionState.pending : null;
    S.lastRecs = Array.isArray(sessionState.lastRecs) ? sessionState.lastRecs : null;
    S.lastCampaign = sessionState.lastCampaign || null;
  }
  const withSession = r => ({ ...r, sessionState: snapshotSession(S) });
  // typed confirm/cancel is always handled locally so persistence is deterministic
  if (S.pending && /^(yes|y|confirm|confirmed|do it|go ahead|create (them|those|these|it)|add (them|those|these|it)|ok(ay)?|sure|approve|no|cancel|never ?mind|skip|discard)\b/i.test(message.trim())) {
    return withSession({ ...localAnswer(db, message, S), mode: 'local' });
  }
  if (process.env.GEMINI_API_KEY) {
    try { return withSession(await geminiAnswer(db, message, history, S)); }
    catch (e) { const r = localAnswer(db, message, S); r.reply += `\n\n_(LLM mode unavailable: ${String(e.message).slice(0, 80)} — answered by the local analyst.)_`; return withSession({ ...r, mode: 'local-fallback' }); }
  }
  const r = localAnswer(db, message, S); return withSession({ ...r, mode: 'local' });
}

module.exports = { handleChat, addTask, tools, today, sessions };
