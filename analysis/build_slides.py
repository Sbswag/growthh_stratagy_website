#!/usr/bin/env python3
"""Builds the 3-slide strategy PDF from analysis/model_output.json (single source of numbers).
   NAME="Your Name" python3 analysis/build_slides.py"""
import json, os, subprocess, html
HERE = os.path.dirname(os.path.abspath(__file__))
M = json.load(open(os.path.join(HERE, "model_output.json")))
NAME = os.environ.get("NAME", "Your Name")
B, S, MC = M["base"], M["stretch"], M["monte_carlo"]
f = lambda x: f"{round(x):,}"
pre = lambda r: (r["attendees_gross"] - r["nurture_gain"]) * (1 - M["overlap"])
bb = {r["id"]: r for r in B["rows"]}; ss = {r["id"]: r for r in S["rows"]}
grp = lambda ids, d: sum(pre(d[i]) for i in ids)
C = dict(
  can=(grp(["C1", "C2"], bb), grp(["C1", "C2"], ss)), qual=(pre(bb["C4"]), pre(ss["C4"])),
  squad=(pre(bb["C3"]), pre(ss["C3"])), show=(B["nurture_net"], S["nurture_net"]),
  cre=(grp(["C5", "C6"], bb), grp(["C5", "C6"], ss)), ret=(pre(bb["C8"]), pre(ss["C8"])), paid=(pre(bb["C9"]), 0))
assert round(sum(v[0] for v in C.values())) == round(B["attendees_uncapped"])
assert round(sum(v[1] for v in C.values())) == round(S["attendees_uncapped"])
cap_loss = S["attendees_uncapped"] - S["attendees"]

rows = ""
for cid in ["C8", "C1", "C2", "C3", "C4", "C5", "C6", "C9"]:
    b, s = bb[cid], ss[cid]
    tag = {"C8": "H", "C1": "H", "C2": "A", "C3": "A", "C4": "H", "C5": "H", "C6": "A", "C9": "H"}[cid]
    rows += f"<tr><td>{html.escape(b['name'])}</td><td>{f(b['reach'])}</td><td>{b['reg_rate']*100:.2g}%</td><td>{f(b['regs'])}</td><td>{b['show']*100:.0f}%</td><td><b>{f(pre(b))}</b></td><td>{f(b['cost']/1000)}k</td><td class='st'>{f(pre(s)) if pre(s) else '—'}</td><td class='tg'>{tag}</td></tr>"

CSS = """
@page{size:1280px 720px;margin:0}
*{box-sizing:border-box}html,body{margin:0}
body{font-family:Inter,"Segoe UI",Helvetica,Arial,sans-serif;color:#1d1b2e;font-size:12px;line-height:1.35}
.s{width:1280px;height:720px;position:relative;overflow:hidden;background:#fbf9f4;page-break-after:always;padding:0 28px}
.hd{margin:0 -28px;background:#1d1b2e;color:#fff;height:58px;display:flex;align-items:center;justify-content:space-between;padding:0 28px}
.hd h1{font-size:21px;margin:0;font-weight:750;letter-spacing:-.01em}.hd h1 i{font-style:normal;color:#ff9a7e;margin-right:8px}
.hd .nm{font-size:12px;color:#cfcbf3;text-align:right}.hd .nm b{color:#fff;font-size:14px}
.ft{position:absolute;bottom:8px;left:28px;right:28px;font-size:10px;color:#6c6a7d;display:flex;justify-content:space-between}
.card{background:#fff;border:1px solid #e6e1d6;border-radius:10px;padding:9px 12px}
.card h3{margin:0 0 6px;font-size:12.5px;text-transform:uppercase;letter-spacing:.05em;color:#3b2f8f}
table{width:100%;border-collapse:collapse;font-size:11px}
th{font-size:9.5px;text-transform:uppercase;letter-spacing:.04em;color:#6c6a7d;text-align:left;padding:3px 5px;border-bottom:1.5px solid #e6e1d6}
td{padding:3.5px 5px;border-bottom:1px solid #eee9dc;vertical-align:top}
tr.tot td{border-top:1.5px solid #1d1b2e;font-weight:700;background:#f4f1ff}
td.st{color:#b25400;font-weight:600}td.tg{font-size:9px;color:#6c6a7d}
.big{display:flex;gap:10px}.big .b{flex:1;border-radius:10px;padding:8px 12px;color:#fff}
.big .b .n{font-size:34px;font-weight:800;letter-spacing:-.02em;line-height:1}.big .b .l{font-size:11px;opacity:.92}
.g1{background:linear-gradient(135deg,#3b2f8f,#5a4bd1)}.g2{background:linear-gradient(135deg,#ff6b4a,#ff9a4a)}.g3{background:#6c6a7d}
.tagk{display:inline-block;font-size:9px;font-weight:700;border-radius:4px;padding:0 4px;background:#e5eefb;color:#2b6cb0;margin-right:3px}
.k{font-size:10px;color:#6c6a7d}
.pill{display:inline-block;border-radius:999px;padding:1px 8px;font-size:10px;font-weight:700}
.sc{background:#e3f5ec;color:#1f9d6b}.ch{background:#fff3d6;color:#b87400}.sp{background:#fde7e4;color:#d8453a}
.rk{width:24px;height:24px;border-radius:50%;background:#3b2f8f;color:#fff;display:inline-grid;place-items:center;font-weight:800;font-size:12px}
ul{margin:2px 0;padding-left:14px}li{margin:1px 0}
"""

# ---- slide 1
s1 = f"""
<section class="s"><div class="hd"><h1><i>1</i>How high can we aim?</h1><div class="nm"><b>{html.escape(NAME)}</b><br>RISA Growth APM · Challenge A: Attendee Growth · Spectrum 2027, Bengaluru (12–14 Feb 2027)</div></div>
<div style="display:grid;grid-template-columns:1.05fr 1.55fr;gap:10px;margin-top:10px">
 <div style="display:flex;flex-direction:column;gap:8px">
  <div class="big"><div class="b g1"><div class="n">{f(22000)}</div><div class="l"><b>Base case</b> · +57% vs last edition · ≈ P50 of simulation</div></div>
   <div class="b g2"><div class="n">{f(30000)}</div><div class="l"><b>Stretch</b> · +114% · fills the venue ceiling</div></div></div>
  <div class="card"><h3>Why Bengaluru</h3>
   Bengaluru Urban has the <b>most colleges of any district in India (1,106; AISHE 2021-22)</b> <span class="tagk">S</span> at ~413 students per college ⇒ a floor of ~<b>457k students</b> within one metro commute. Dense clusters ⇒ ambassadors and campus events reach many colleges per rupee; a large young-professional base adds a high-intent paid-pass segment.</div>
  <div class="card"><h3>Audiences → priority</h3>
   <table><tr><th>Segment</th><th>Size</th><th>Priority &amp; why</th></tr>
   <tr><td>Engineering / tech colleges</td><td>~240k</td><td><b>1</b> · clustered, ambassador culture, 59% show-up last ed.</td></tr>
   <tr><td>Degree, arts, commerce</td><td>~225k</td><td><b>2</b> · volume, but lowest reg. rate → fix onboarding</td></tr>
   <tr><td>Mgmt / law / design / health</td><td>~75k</td><td><b>2</b> · served by same ambassador playbook</td></tr>
   <tr><td>Young professionals &amp; alumni</td><td>~150k</td><td><b>3</b> · small pilot via tech parks; harder to reach</td></tr>
   <tr><td>PU / Class 11-12</td><td>~100k</td><td><b>Skip</b> · minors, consent, low ticket spend</td></tr></table>
   <div class="k" style="margin-top:3px">Segment sizes are assumptions <span class="tagk">A</span>; only the 457k floor is sourced.</div></div>
 </div>
 <div style="display:flex;flex-direction:column;gap:8px">
  <div class="card"><h3>Funnel model · reach → registrations → attendees (stretch in orange)</h3>
   <table><tr><th>Channel (campaign)</th><th>Reach</th><th>Reg %</th><th>Regs</th><th>Show-up</th><th>Attendees</th><th>Spend</th><th>Stretch</th><th>Src</th></tr>{rows}
   <tr><td>Show-up engine (WhatsApp nurture, +9 pts base / +13 stretch)</td><td></td><td></td><td></td><td></td><td><b>{f(B['nurture_net'])}</b></td><td>50k</td><td class="st">{f(S['nurture_net'])}</td><td class="tg">A</td></tr>
   <tr class="tot"><td>Total (after 8% cross-channel overlap)</td><td>{f(B['reach'])}</td><td>{B['regs']/B['reach']*100:.1f}%</td><td>{f(B['regs'])}</td><td>{B['attendees']/B['regs']*100:.0f}%</td><td>{f(B['attendees'])}</td><td>₹{f(B['spend']/1000)}k</td><td class="st">{f(S['attendees_uncapped'])}→<b>30,000</b></td><td></td></tr></table>
   <div class="k" style="margin-top:3px"><span class="tagk">H</span>rate anchored to last-edition data (illustrative dataset) <span class="tagk">A</span>assumption <span class="tagk">S</span>sourced. Reach is gross (people can be reached twice); the 8% overlap haircut de-dupes attendees.</div></div>
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
   <div class="card"><h3>Constraints &amp; unit economics</h3><ul>
    <li><b>Capacity:</b> 15,000/day × 3 days ÷ 1.5 days per unique attendee = <b>30,000</b>. Stretch demand is {f(S['attendees_uncapped'])}, so <b>{f(cap_loss)} are shed</b> by slot-based entry.</li>
    <li><b>Cost per attendee:</b> ₹{B['spend']/B['attendees']:.0f} base (₹9.0L) · ₹{S['spend']/S['attendees']:.0f} stretch (₹{S['spend']/100000:.1f}L, sponsor-funded +₹{(S['spend']-B['spend'])/100000:.1f}L).</li>
    <li><b>Stretch needs</b> {f(S['regs'])} regs (vs {f(B['regs'])}) at 57% show-up: ambassadors in ~155 colleges, 32 qualifiers, show-up +13 pts.</li></ul></div>
   <div class="card"><h3>Why believe the number</h3><ul>
    <li><b>20,000-run Monte Carlo</b> on reach ±15%, reg rate ±30%, show-up −6/+5 pts, uplift 3–12 pts, overlap 4–14%: <b>P10 {f(MC['p10'])} · P50 {f(MC['p50'])} · P90 {f(MC['p90'])}</b>. 22,000 sits at the median (P50), not the hope-case.</li>
    <li>Every rate is within range of last edition: campus reps 5.6% reg / 59% show; creators 0.79% / 37%; paid 0.27% / 31%; competitions 86% show; returning 61% show.</li>
    <li>Biggest swing factors: ambassador reg rate and the nurture uplift.</li></ul></div>
  </div>
 </div>
</div>
<div class="ft"><span>Last-edition (14,000 attendees) figures are an illustrative stand-in for the provided dataset. All calculations: analysis/model.py (README).</span><span>1 / 3</span></div></section>"""

# ---- slide 2
def idea(rank, title, concept, c, budget, test, ice):
    b, s = c
    return f"""<tr><td style="width:26px"><span class="rk">{rank}</span></td><td style="width:285px"><b>{title}</b><br>{concept}</td>
    <td style="width:92px"><b>+{f(b)}</b><br><span style="color:#b25400">stretch +{f(s)}</span><br><span class="k">{b/B['attendees']*100:.0f}% of base</span></td>
    <td style="width:230px">{budget}</td><td>{test}</td><td style="width:70px"><b>{ice}</b></td></tr>"""

ideas = "".join([
 idea(1, "Campus Ambassador Network", "125 engineering + ~100 degree/mgmt colleges, 1 lead + 2 deputies each. Rewards unlock on <i>attended</i> referrals, not sign-ups. Proven channel (5.6% reg, 59% show last ed.).",
      C["can"], "₹2.0L (kits, rewards) · 2 managers + analyst · W1–13", "Launch 40 colleges W1–2; A/B bootcamp vs deck onboarding. KPIs: regs/ambassador/wk, reg rate, active-ambassador %, referred show-up.", "I9·C8·E6<br>= 432"),
 idea(2, "Inter-college Qualifier Circuit", "24 campus qualifiers (hackathon, dance, band battle) → finals at fest. Teams bring supporters; 82–86% show-up is the best of any channel.",
      C["qual"], "₹2.2L (₹9k/event) · 1 lead + 20 club volunteers · W3–12", "First 4 events as pilot. KPIs: regs/event, supporter:competitor ratio, cost/reg, show-up ≥80%.", "I8·C8·E5<br>= 320"),
 idea(3, "Squad Pass referral loop", "Unlock early headliner reveal + priority lane when 5 friends register. Turns each registrant into an acquirer; WoM showed 79% show-up.",
      C["squad"], "₹0.9L (rewards, page) · 1 growth + 1 dev · W5–13", "A/B squad size 4 vs 6, merch vs priority lane. KPIs: squads formed, invites/squad, invite→reg ≥25%, K-factor ≥0.35.", "I7·C6·E7<br>= 294"),
 idea(4, "Show-up engine (WhatsApp)", "Registration is not attendance: 40% of regs don’t show. T-14/7/1 reminders, calendar add, slot booking, lineup drops, bring-a-friend nudge.",
      C["show"], "₹0.5L (API + templates) · 1 ops · build W6–9, run W10–14 · <i>needs API approval</i>", "10% holdout control. KPIs: show-up uplift vs control (target +9 pts), opt-in ≥60%, T-7 open ≥70%.", "I6·C6·E8<br>= 288"),
 idea(5, "Creators + community partners", "40 in-city micro-creators (&lt;50k) paid per registration + 6 tech-park / alumni communities for the pro segment.",
      C["cre"], "₹2.2L (₹1.6L creators, ₹0.6L communities) · 1 partnerships · W3–13", "6 creators × 1 week first. KPIs: reg rate ≥0.8%, in-city audience ≥60%, cost/reg ≤₹30.", "I5·C4·E7<br>= 140")])

s2 = f"""
<section class="s"><div class="hd"><h1><i>2</i>Where will we place our bets?</h1><div class="nm"><b>{html.escape(NAME)}</b><br>Prioritisation: ICE (Impact · Confidence · Ease, 1–10) — then checked for budget, dependencies and overlap</div></div>
<div class="card" style="margin-top:10px;padding:6px 10px"><table><tr><th></th><th>Idea &amp; why it works</th><th>Incremental attendees</th><th>Budget · resources · timeline</th><th>How we test it · KPIs</th><th>ICE</th></tr>{ideas}</table></div>
<div style="display:grid;grid-template-columns:1.25fr 1fr;gap:10px;margin-top:8px">
 <div class="card"><h3>How the bets add up</h3>
  <table><tr><th>Component</th><th>Base</th><th>Stretch</th></tr>
  <tr><td>Ideas 1–5 (above, incl. show-up uplift)</td><td>{f(sum(v[0] for k,v in C.items() if k in ('can','qual','squad','show','cre')))}</td><td>{f(sum(v[1] for k,v in C.items() if k in ('can','qual','squad','show','cre')))}</td></tr>
  <tr><td>Returning-attendee re-engagement (CRM, ₹20k; always-on baseline)</td><td>{f(C['ret'][0])}</td><td>{f(C['ret'][1])}</td></tr>
  <tr><td>Paid retargeting pilot (<b>killed</b> at stretch)</td><td>{f(C['paid'][0])}</td><td>0</td></tr>
  <tr><td>Venue-capacity cap</td><td>—</td><td>−{f(cap_loss)}</td></tr>
  <tr class="tot"><td>Projected attendees</td><td>{f(B['attendees'])}</td><td>{f(S['attendees'])}</td></tr></table>
  <div class="k" style="margin-top:4px"><b>Doubling down:</b> ideas 1–2 (≈ half of base, proven show-up). <b>Dependencies:</b> idea 3 needs the headliner reveal (T4); idea 4 needs WhatsApp API approval and a registration base. <b>Overlap:</b> an ambassador-referred student can also join a squad — hence the 8% de-dupe.</div></div>
 <div class="card" style="border-color:#f3c7bf;background:#fff8f6"><h3 style="color:#d8453a">What we deliberately avoid</h3><ul>
  <li><b>Broad paid social / retargeting:</b> 0.27% reg rate, 31% show-up, ₹360 per attendee last edition (≈7× ambassadors). Live pilot confirms (STOP signal, ₹94k released).</li>
  <li><b>Hoardings, radio, print:</b> typically ≥₹1.5L (assumed) with no attributable registrations across a 1,100-college sprawl.</li>
  <li><b>Celebrity-led paid influencers:</b> expensive reach, mostly non-Bengaluru audience.</li>
  <li><b>Schools / PU outreach:</b> minors, consent overhead, low spend.</li>
  <li><b>A native festival app:</b> 14 weeks is too short; registration page + WhatsApp does the job.</li></ul></div>
</div>
<div class="ft"><span>Contribution = incremental attendees from the funnel model, after 8% overlap. ICE scores are judgement; confidence reflects last-edition evidence.</span><span>2 / 3</span></div></section>"""

# ---- slide 3
def row3(idea_, crit, early, thr, act):
    return f"<tr><td style='width:120px'><b>{idea_}</b></td><td style='width:210px'>{crit}</td><td style='width:210px'>{early}</td><td style='width:290px'>{thr}</td><td>{act}</td></tr>"
sc, ch, sp = '<span class="pill sc">SCALE</span>', '<span class="pill ch">CHANGE</span>', '<span class="pill sp">STOP</span>'
s3 = f"""
<section class="s"><div class="hd"><h1><i>3</i>How will we know what’s working?</h1><div class="nm"><b>{html.escape(NAME)}</b><br>Weekly Monday review · every threshold is encoded in the Growth Center dashboard</div></div>
<div class="card" style="margin-top:10px;padding:6px 10px"><table><tr><th>Idea</th><th>Critical variable · biggest risk</th><th>Early (leading) signals</th><th>Thresholds</th><th>Action when it moves</th></tr>
{row3("1 Ambassadors", "Reg rate per reach, active-ambassador %. Risk: degree-college onboarding, ambassador churn.", "Week-2 regs/ambassador ≥12; reg rate ≥4% eng / 3% degree.", f"{sc} pace ≥110% &amp; cost idx ≤1.15×<br>{ch} pace &lt;85% or reg rate &lt;60% of plan<br>{sp} not used — core bet: fix, then replace people", "Scale: +30 colleges. Change: bootcamp, shorter referral link, swap inactive leads after 2 wks.")}
{row3("2 Qualifiers", "Regs/event, supporter ratio. Risk: club scheduling, exam clashes.", "Regs 7 days pre-event vs 250 target; supporters per team ≥1.2.", f"{sc} ≥300 regs/event &amp; ≤₹35/reg<br>{ch} &lt;150 regs/event<br>{sp} &lt;100 at 2 events in a row", "Scale: events 25–32. Change: prime-campus weekend slot, co-promote with club. Stop: fold ₹/event into ambassadors.")}
{row3("3 Squad Pass", "K-factor (new regs per registrant), invite→reg. Risk: weak reward, late headliner reveal.", "Squads formed ≥300 in first 5 days; invite→reg ≥25%.", f"{sc} K ≥0.35<br>{ch} K 0.1–0.35<br>{sp} K &lt;0.1 after 10 days", "Scale: unlock tier 2 reward. Change: swap reward (merch→priority lane), squad size 5→4. Stop: reallocate ₹0.9L.")}
{row3("4 Show-up engine", "Show-up uplift vs 10% holdout. Risk: WhatsApp API delay, opt-in &lt;50%.", "Opt-in ≥60% by W10; T-7 reminder open ≥70%.", f"{sc} uplift ≥+9 pts<br>{ch} +4 to +9 pts<br>{sp} API not live by 31 Dec → SMS/email fallback", "Change: add slot booking + friend nudge; shift reminders to evening. Escalate approval early (task T5).")}
{row3("5 Creators + communities", "In-city audience share, reg rate. Risk: non-city reach, front-loaded fees.", "In-city ≥60%; reg rate ≥0.8%; fees paid per registration.", f"{sc} ≥0.8% &amp; ≤₹30/reg<br>{ch} 0.3–0.8% or spend pace &gt;150%<br>{sp} &lt;0.3% &amp; cost idx &gt;3× for 2 wks", "Change: in-city filter, WhatsApp deep-link CTA, pay-per-reg. Stop: release unspent fees.")}
</table></div>
<div style="display:grid;grid-template-columns:1.1fr 1fr;gap:10px;margin-top:8px">
 <div class="card"><h3>Live example · week-3 data in the dashboard</h3>
  <table><tr><th>Campaign</th><th>Regs vs plan-to-date</th><th>Cost idx</th><th>Signal → action</th></tr>
  <tr><td>C4 Qualifiers</td><td>149%</td><td>0.73×</td><td>{sc} +₹59k; add events 4–12</td></tr>
  <tr><td>C1 Ambassadors-Eng</td><td>112%</td><td>1.13×</td><td>{sc} +₹35k; +30 colleges</td></tr>
  <tr><td>C2 Ambassadors-Degree</td><td>47%</td><td>2.57×</td><td>{ch} reg rate 1.9% vs 3.6% plan → onboarding fix</td></tr>
  <tr><td>C5 Creators</td><td>49%</td><td>7.24×</td><td>{ch} 31% audience in-city; freeze fees (1 wk data)</td></tr>
  <tr><td>C9 Paid pilot</td><td>38%</td><td>3.36×</td><td>{sp} release ₹40k</td></tr></table>
  <div class="k" style="margin-top:3px">Cost index = spend pace ÷ registration pace. Pace uses a back-loaded plan curve; &lt;2 weeks of data → never STOP, only CHANGE.</div></div>
 <div class="card"><h3>How the dashboard &amp; AI copilot close the loop</h3><ul>
  <li><b>Dashboard:</b> funnel, pace vs plan, cost index, projection with confidence; changing actuals, budgets or status recomputes every signal.</li>
  <li><b>Copilot (grounded in live data):</b> “which campaign is underperforming?”, “move ₹30k C9→C4” (simulated impact), “what if C2 reaches 3%?”.</li>
  <li><b>Insight → action:</b> proposes tasks with owner and due date; created <i>only after user confirms</i>; budget moves apply in one click and are logged.</li>
  <li><b>Honesty:</b> says “the data can’t answer” for revenue, college- or creator-level questions, and separates evidence from assumptions.</li></ul></div>
</div>
<div class="ft"><span>Weekly cadence: Monday 10-min scale / change / stop review. Decision rules evaluate on registrations (leading) because attendance is only observable on festival day.</span><span>3 / 3</span></div></section>"""

doc = f"<!doctype html><html><head><meta charset='utf-8'><style>{CSS}</style></head><body>{s1}{s2}{s3}</body></html>"
os.makedirs(os.path.join(HERE, "..", "deliverables"), exist_ok=True)
hp = os.path.join(HERE, "..", "deliverables", "slides.html"); open(hp, "w").write(doc)
pdf = os.path.join(HERE, "..", "deliverables", "Growth_Strategy_3_Slides.pdf")
subprocess.run(["google-chrome", "--headless=new", "--no-sandbox", "--disable-gpu", "--no-pdf-header-footer",
                f"--print-to-pdf={pdf}", "file://" + os.path.abspath(hp)], check=True, capture_output=True)
print("wrote", os.path.abspath(pdf))
