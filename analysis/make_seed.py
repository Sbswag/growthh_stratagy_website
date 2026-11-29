#!/usr/bin/env python3
"""
Builds data/seed.json for the Growth Center app.

DATA PROVENANCE (also in README):
  * SOURCED FACTS   : Bengaluru Urban college count / average enrolment (AISHE) - see `facts`.
  * SIMULATED       : last-edition history, weekly actuals, tasks, owners. The RISA "Attendee
                      Growth Dataset" link was not included in the PDF text I received, so
                      `historical` below is a stand-in with the same shape (channel, reach,
                      registrations, attendees). Replace data/seed.json -> historical with the
                      real dataset to retrain/re-ground the chatbot.
  * ASSUMPTIONS     : plan parameters from analysis/model.py.
"""
import json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import model as M

OUT = os.path.join(os.path.dirname(__file__), "..", "data", "seed.json")

OWNERS = {"C1": "Riya", "C2": "Aditi", "C3": "Karan", "C4": "Meera", "C5": "Arjun",
          "C6": "Sana", "C7": "Karan", "C8": "Sana", "C9": "Arjun"}
AUDIENCE = {"C1": "Engineering & tech students", "C2": "Degree / mgmt / law students",
            "C3": "Existing registrants' friends", "C4": "Competitors + supporters",
            "C5": "Gen-Z social audience (city + non-city)", "C6": "Young professionals & alumni",
            "C7": "All registrants", "C8": "Last edition attendees", "C9": "Lookalike / retarget"}
STATUS = {"C1": "active", "C2": "active", "C3": "planned", "C4": "active", "C5": "active",
          "C6": "planned", "C7": "planned", "C8": "planned", "C9": "active"}
IDEA_RANK = {"C1": 1, "C2": 1, "C4": 2, "C3": 3, "C7": 4, "C5": 5, "C6": 5, "C8": 0, "C9": 0}
CORE = {"C1", "C2", "C3", "C4", "C7", "C8"}   # protected from auto "STOP" - fix, don't kill

stretch = M.run(M.BASE, M.NURTURE_UPLIFT_STRETCH, stretch=True)
st = {r["id"]: r for r in stretch["rows"]}

campaigns = []
for (cid, name, idea, reach, reg, show, cost, w0, w1, nurt) in M.BASE:
    campaigns.append(dict(
        id=cid, name=name, strategy=idea, rank=IDEA_RANK[cid], owner=OWNERS[cid],
        audience=AUDIENCE[cid], status=STATUS[cid], core=cid in CORE,
        plan=dict(reach=reach, regRate=reg, showRate=show, startWeek=w0, endWeek=w1),
        budget=cost, nurtureEligible=nurt,
        stretch=dict(reach=st[cid]["reach"], regRate=round(st[cid]["reg_rate"], 4),
                     showRate=round(st[cid]["show"], 3), budget=st[cid]["cost"]),
        notes=""))
campaigns.append(dict(
    id="C7", name="Show-up engine (WhatsApp nurture)", strategy=5, rank=4, owner="Karan",
    audience=AUDIENCE["C7"], status="planned", core=True, type="enabler",
    plan=dict(reach=0, regRate=0, showRate=0, startWeek=10, endWeek=14,
              upliftPts=M.NURTURE_UPLIFT_BASE),
    budget=M.NURTURE_COST, nurtureEligible=False,
    stretch=dict(reach=0, regRate=0, showRate=0, budget=int(M.NURTURE_COST * 1.4),
                 upliftPts=M.NURTURE_UPLIFT_STRETCH),
    notes="Enabler: lifts show-up of nurture-eligible registrations. Needs WhatsApp Business API approval (T5)."))
# C5 evidence: audience geography (simulated analytics export)
for c in campaigns:
    if c["id"] == "C5":
        c["evidence"] = {"audienceInCityPct": 0.31, "source": "simulated creator insights export"}

# weekly actuals through week 3 (week 1 = 9 Nov 2026) - SIMULATED
W = lambda cid, wk, reach, regs, spend: dict(campaignId=cid, week=wk, reach=reach, registrations=regs, spend=spend)
weekly = [
 W("C1", 1, 6000, 280, 12000), W("C1", 2, 8500, 450, 13000), W("C1", 3, 11500, 670, 13000),
 W("C2", 2, 3800, 70, 8000),   W("C2", 3, 5800, 110, 6000),
 W("C4", 3, 3900, 470, 24000),
 W("C5", 3, 118000, 140, 52000),
 W("C9", 2, 70000, 40, 14000), W("C9", 3, 90000, 70, 16000),
]

# last-edition history (Feb 2026) - SIMULATED stand-in for the provided dataset
H = lambda ch, reach, regs, att, spend: dict(channel=ch, reach=reach, registrations=regs, attendees=att, spend=spend)
historical = [
 H("Campus reps", 70000, 3900, 2300, 120000),
 H("Instagram / creators", 520000, 4100, 1500, 180000),
 H("College competitions", None, 2900, 2500, 150000),
 H("Paid ads", 300000, 800, 250, 90000),
 H("Walk-ins / organic", None, 4600, 4000, 0),
 H("Returning / alumni", None, 2300, 1400, 10000),
 H("Word of mouth / referral", None, 2600, 2050, 0),
]
assert sum(h["attendees"] for h in historical) == M.LAST_EDITION_ATTENDEES

tasks = [
 dict(id="T1", title="Finalise qualifier calendar for events 4-12 with college clubs", campaignId="C4", owner="Meera", due="2026-11-25", status="in_progress", priority="high"),
 dict(id="T2", title="Draft ambassador onboarding deck + referral-code sheet", campaignId="C1", owner="Riya", due="2026-12-02", status="in_progress", priority="medium"),
 dict(id="T3", title="Build Squad Pass referral page (5-friend unlock)", campaignId="C3", owner="Karan", due="2026-12-12", status="todo", priority="high"),
 dict(id="T4", title="Lock headliner reveal date and teaser calendar", campaignId="C3", owner="Karan", due="2026-12-10", status="todo", priority="high"),
 dict(id="T5", title="Apply for WhatsApp Business API + approve 3 message templates", campaignId="C7", owner="Karan", due="2026-12-15", status="todo", priority="high"),
 dict(id="T6", title="Export last-edition attendee list (consent-cleaned) for re-engagement", campaignId="C8", owner="Sana", due="2026-12-18", status="todo", priority="medium"),
 dict(id="T7", title="Shortlist 6 tech-park / alumni community partners", campaignId="C6", owner="Sana", due="2026-12-20", status="todo", priority="medium"),
 dict(id="T8", title="Set up UTM + referral-code tracking on registration page", campaignId=None, owner="Arjun", due="2026-11-27", status="done", priority="high"),
]

seed = dict(
  festival=dict(name="Spectrum 2027", city="Bengaluru", campaignStart="2026-11-09",
                start="2027-02-12", end="2027-02-14", weeksCompleted=3, totalPlanWeeks=14,
                targets=dict(base=22000, stretch=30000, lastEdition=M.LAST_EDITION_ATTENDEES),
                capacityUnique=M.CAPACITY_UNIQUE, overlap=M.OVERLAP, curveExponent=1.3,
                budgetTotal=900000, contingency=M.CONTINGENCY),
  facts=dict(bengaluruUrbanColleges=1106, avgCollegeEnrolment=413,
             source="AISHE 2021-22 via The Hindu / Deccan Herald; avg enrolment is Karnataka-wide"),
  campaigns=campaigns, weekly=weekly, historical=historical, tasks=tasks, activity=[],
)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump(seed, open(OUT, "w"), indent=1)
print("wrote", os.path.abspath(OUT), "campaigns:", len(campaigns), "weekly rows:", len(weekly))
