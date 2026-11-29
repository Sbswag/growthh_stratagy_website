'use strict';
/**
 * Pure analytics over the DB object. Nothing here is cached: every API call
 * recomputes from current data, so any edit (actuals, budget, status) flows through.
 */

const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const sum = (a, f) => a.reduce((s, x) => s + (f ? f(x) : x), 0);
const round = (x, d = 0) => (x === null || x === undefined || Number.isNaN(x)) ? null : Math.round(x * 10 ** d) / 10 ** d;

// Share of a campaign's plan that should be done by the end of `week` (back-loaded curve).
function planFraction(week, w0, w1, p) {
  const n = w1 - w0 + 1;
  const elapsed = clamp(week - w0 + 1, 0, n);
  return Math.pow(elapsed / n, p);
}
// Linear spend curve.
function spendFraction(week, w0, w1) {
  const n = w1 - w0 + 1;
  return clamp(week - w0 + 1, 0, n) / n;
}

function weekDates(festival, week) {
  const s = new Date(festival.campaignStart + 'T00:00:00Z');
  const a = new Date(s.getTime() + (week - 1) * 7 * 864e5);
  const b = new Date(a.getTime() + 6 * 864e5);
  const f = d => d.toISOString().slice(0, 10);
  return { from: f(a), to: f(b) };
}

function nurtureState(db) {
  const c = db.campaigns.find(x => x.type === 'enabler');
  if (!c) return { active: false, uplift: 0, campaign: null };
  const on = c.status !== 'stopped' && c.status !== 'paused';
  return { active: on, uplift: on ? (c.plan.upliftPts || 0) : 0, campaign: c };
}

function campaignMetrics(db, c) {
  const fest = db.festival, wc = fest.weeksCompleted, p = fest.curveExponent;
  const rows = db.weekly.filter(w => w.campaignId === c.id && w.week <= wc);
  const reach = sum(rows, r => r.reach), regs = sum(rows, r => r.registrations), spend = sum(rows, r => r.spend);
  const pl = c.plan;
  const enabler = c.type === 'enabler';
  const planRegs = enabler ? 0 : pl.reach * pl.regRate;
  const f = enabler ? 0 : planFraction(wc, pl.startWeek, pl.endWeek, p);
  const sf = spendFraction(wc, pl.startWeek, pl.endWeek);
  const exp = { reach: pl.reach * f, regs: planRegs * f, spend: c.budget * sf };
  const weeksActive = clamp(wc - pl.startWeek + 1, 0, pl.endWeek - pl.startWeek + 1);
  const hasData = rows.length > 0;
  const pace = {
    reach: exp.reach > 0 ? reach / exp.reach : null,
    regs: exp.regs > 0 ? regs / exp.regs : null,
    spend: exp.spend > 0 ? spend / exp.spend : null,
  };
  const regRate = reach > 0 ? regs / reach : null;
  const planCostPerReg = planRegs > 0 ? c.budget / planRegs : null;
  const costPerReg = regs > 0 ? spend / regs : null;
  // cost index vs plan-to-date: >1 means we pay more per registration than the plan implies *at this point in time*
  const costRatio = pace.regs && pace.spend !== null ? pace.spend / pace.regs : null;
  const convRatio = regRate !== null && pl.regRate > 0 ? regRate / pl.regRate : null;

  // Projection: shrink run-rate pace toward plan until we have 4+ weeks of data.
  let projRegs = planRegs, confidence = 'plan only (not started)';
  if (!enabler && hasData && pace.regs !== null) {
    const w = clamp(weeksActive / 4, 0, 1);
    projRegs = planRegs * (w * clamp(pace.regs, 0.15, 2.0) + (1 - w));
    confidence = weeksActive >= 4 ? 'high' : weeksActive >= 2 ? 'medium' : 'low (<2 weeks of data)';
  }
  if (c.status === 'stopped') {
    projRegs = regs; confidence = 'stopped - actuals only';
  }
  const showRate = pl.showRate;
  return {
    id: c.id, name: c.name, owner: c.owner, status: c.status, strategy: c.strategy, rank: c.rank, core: !!c.core,
    type: c.type || 'channel', audience: c.audience,
    budget: c.budget, spent: spend, spendPct: c.budget ? spend / c.budget : 0,
    reach, regs, regRate, planRegRate: pl.regRate, planRegs, planReach: pl.reach,
    expected: exp, pace, weeksActive, hasData,
    planCostPerReg, costPerReg, costRatio, convRatio,
    projRegs, confidence, showRate, nurtureEligible: !!c.nurtureEligible,
    startWeek: pl.startWeek, endWeek: pl.endWeek,
    freezeAppliedWeek: c.freezeAppliedWeek || null,
    evidence: c.evidence || null,
  };
}

function diagnose(m) {
  if (m.type === 'enabler') {
    const blocked = m.status === 'planned';
    return { bottleneck: null, decision: 'HOLD', reason: blocked ? 'Enabler campaign - starts week ' + m.startWeek + '; unblock WhatsApp API approval first.' : 'Enabler running.', tags: [] };
  }
  if (m.status === 'stopped') return { bottleneck: null, decision: 'STOPPED', reason: 'Already stopped.', tags: [] };
  if (!m.hasData || m.weeksActive < 1) return { bottleneck: null, decision: 'NOT STARTED', reason: 'No actuals yet; starts week ' + m.startWeek + '.', tags: [] };

  const tags = [];
  let bottleneck = null;
  if (m.pace.reach !== null && m.pace.reach >= 0.8 && m.convRatio !== null && m.convRatio < 0.6) { bottleneck = 'Reach -> Registration conversion'; }
  else if (m.pace.reach !== null && m.pace.reach < 0.6) { bottleneck = 'Reach / volume'; }
  if (m.pace.spend !== null && m.pace.spend > 1.5 && m.pace.regs !== null && m.pace.regs < 1) tags.push('overspending');
  if (m.pace.reach !== null && m.pace.reach > 2 && m.convRatio !== null && m.convRatio < 0.5) tags.push('reach is not converting');
  if (m.evidence && m.evidence.audienceInCityPct < 0.5) tags.push('only ' + Math.round(m.evidence.audienceInCityPct * 100) + '% audience in-city');

  const pr = m.pace.regs, cr = m.costRatio;
  let decision, reason;
  const early = m.weeksActive < 2;
  if (pr !== null && pr >= 1.1 && (cr === null || cr <= 1.15)) {
    decision = 'SCALE';
    reason = `Registrations ${pct(pr)} of plan-to-date at ${cr ? cr.toFixed(2) + 'x' : 'n/a'} the plan-to-date cost per registration.`;
  } else if (!early && !m.core && pr !== null && pr < 0.5 && cr !== null && cr > 3) {
    decision = 'STOP';
    reason = `Registrations only ${pct(pr)} of plan-to-date at ${cr.toFixed(1)}x the plan-to-date cost per registration after ${m.weeksActive} weeks.`;
  } else if ((pr !== null && pr < 0.85) || tags.includes('overspending')) {
    decision = 'CHANGE';
    reason = `Registrations ${pct(pr)} of plan-to-date` + (cr ? `, cost per registration ${cr.toFixed(1)}x plan-to-date` : '') + (early ? ' (only ' + m.weeksActive + ' week of data - fix and re-test, do not kill yet)' : '') + (m.core ? ' (core bet: fix, do not kill)' : '') + '.';
  } else {
    decision = 'HOLD';
    reason = `Registrations ${pct(pr)} of plan-to-date; within tolerance.`;
  }
  return { bottleneck, decision, reason, tags };
}
const pct = x => x === null ? 'n/a' : Math.round(x * 100) + '%';

function overview(db) {
  const fest = db.festival;
  const ms = db.campaigns.map(c => ({ ...campaignMetrics(db, c) }));
  ms.forEach(m => Object.assign(m, diagnose(m)));
  const nu = nurtureState(db);
  const channels = ms.filter(m => m.type !== 'enabler');
  const reach = sum(channels, m => m.reach), regs = sum(channels, m => m.regs), spent = sum(ms, m => m.spent);
  const expRegs = sum(channels, m => m.expected.regs);
  const projRegs = sum(channels, m => m.projRegs);
  const gross = sum(channels, m => m.projRegs * (m.showRate + (m.nurtureEligible ? nu.uplift : 0)));
  const projAtt = Math.min(gross * (1 - fest.overlap), fest.capacityUnique);
  const projAttUncapped = gross * (1 - fest.overlap);
  const projAttNoNurture = Math.min(sum(channels, m => m.projRegs * m.showRate) * (1 - fest.overlap), fest.capacityUnique);
  const totalBudget = sum(ms, m => m.budget);
  const weeksLeft = fest.totalPlanWeeks - fest.weeksCompleted;
  const regsNeeded = sum(channels, m => m.planRegs) - regs;
  const trend = [];
  for (let w = 1; w <= fest.totalPlanWeeks; w++) {
    const exp = sum(channels, m => m.planRegs * planFraction(w, m.startWeek, m.endWeek, fest.curveExponent));
    const act = w <= fest.weeksCompleted ? sum(db.weekly.filter(r => r.week <= w && channels.some(c => c.id === r.campaignId)), r => r.registrations) : null;
    trend.push({ week: w, expected: exp, actual: act });
  }
  return {
    trend,
    asOf: weekDates(fest, fest.weeksCompleted).to,
    weeksCompleted: fest.weeksCompleted, weeksLeft,
    festival: fest, campaigns: ms,
    funnel: {
      reach, regs, regRate: reach ? regs / reach : null,
      expectedRegsToDate: expRegs, regsPace: expRegs ? regs / expRegs : null,
      projectedRegs: projRegs,
      projectedAttendees: projAtt, projectedAttendeesUncapped: projAttUncapped,
      projectedAttendeesWithoutNurture: projAttNoNurture,
      nurtureActive: nu.active, nurtureUpliftPts: nu.uplift,
      avgShowRate: projRegs ? gross / projRegs : null,
      planOnlyShare: projRegs ? sum(channels.filter(m => !m.hasData), m => m.projRegs) / projRegs : null,
    },
    targets: { base: fest.targets.base, stretch: fest.targets.stretch, lastEdition: fest.targets.lastEdition, capacity: fest.capacityUnique },
    gaps: { toBase: fest.targets.base - projAtt, toStretch: fest.targets.stretch - projAtt },
    budget: { total: totalBudget + fest.contingency, allocated: totalBudget, contingency: fest.contingency, spent, remaining: totalBudget - spent },
    requiredRegsPerWeek: weeksLeft > 0 ? Math.max(regsNeeded, 0) / weeksLeft : null,
  };
}

// What if we move `amount` rupees of budget between campaigns? Uses current projected
// regs-per-rupee (plan efficiency blended with observed) as a marginal-return proxy.
function simulateReallocation(db, fromId, toId, amount) {
  const ov = overview(db);
  const by = Object.fromEntries(ov.campaigns.map(m => [m.id, m]));
  const from = by[fromId], to = by[toId];
  if (!from || !to) return { error: 'unknown campaign' };
  const eff = m => {
    const planEff = m.planRegs / m.budget;
    const obsEff = m.regs > 0 && m.spent > 0 ? m.regs / m.spent : null;
    const w = clamp(m.weeksActive / 4, 0, 1);
    return obsEff === null ? planEff : w * obsEff + (1 - w) * planEff;
  };
  const unspentFrom = from.budget - from.spent;
  const moved = Math.min(amount, unspentFrom);
  const lostRegs = moved * eff(from) * 0.8; // 0.8: unspent money was going to the weaker, later weeks
  const gainRegs = moved * eff(to) * 0.6;   // 0.6 diminishing-returns haircut on scaling a channel
  const nu = ov.funnel.avgShowRate || 0.55;
  const showTo = to.showRate + (to.nurtureEligible ? ov.funnel.nurtureUpliftPts : 0);
  const showFrom = from.showRate + (from.nurtureEligible ? ov.funnel.nurtureUpliftPts : 0);
  const dAtt = (gainRegs * showTo - lostRegs * showFrom) * (1 - db.festival.overlap);
  return { moved, unspentFrom, capped: moved < amount, lostRegs, gainRegs, deltaAttendees: dAtt, effFrom: eff(from), effTo: eff(to), assumptions: ['marginal return = blend of plan and observed regs per rupee', '20% haircut on money removed (late-weeks money is lower quality)', '40% haircut on money added (diminishing returns)'] };
}

function recommendReallocation(db) {
  const ov = overview(db);
  const stops = ov.campaigns.filter(m => m.decision === 'STOP');
  const scales = ov.campaigns.filter(m => m.decision === 'SCALE');
  const freeze = ov.campaigns.filter(m => m.decision === 'CHANGE' && m.pace.spend !== null && m.pace.spend > 1.5 && m.freezeAppliedWeek !== db.festival.weeksCompleted);
  const pool = sum(stops, m => m.budget - m.spent) + sum(freeze, m => Math.max(0, (m.budget - m.spent) * 0.5));
  const out = [];
  if (pool > 0 && scales.length) {
    const wsum = sum(scales, m => m.budget);
    for (const s of scales) {
      const add = Math.min(pool * s.budget / wsum, s.budget * 0.5);
      out.push({ to: s.id, name: s.name, add: Math.round(add / 1000) * 1000 });
    }
  }
  return { pool, from: [...stops.map(m => ({ id: m.id, name: m.name, release: m.budget - m.spent, why: 'STOP' })), ...freeze.map(m => ({ id: m.id, name: m.name, release: Math.round((m.budget - m.spent) * 0.5), why: 'freeze 50% of unspent until fixed' }))], allocations: out };
}

module.exports = { overview, campaignMetrics, diagnose, simulateReallocation, recommendReallocation, planFraction, weekDates, sum, round, clamp, pct };
