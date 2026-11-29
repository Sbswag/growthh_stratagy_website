#!/usr/bin/env python3
"""
Spectrum 2027 - Attendee Growth funnel model (Challenge A, Bengaluru).

Everything on the slides and in the app seed comes from this file, so the
arithmetic lives in exactly one place.

Run:  python3 analysis/model.py      -> writes analysis/model_output.json
"""
import json, random, statistics, os

random.seed(7)

# ---------------------------------------------------------------- constants
# FACT (sourced): Bengaluru Urban has ~1,106 colleges (AISHE 2021-22, The Hindu / Deccan Herald);
#                 avg Karnataka college enrolment ~413 (same report) -> floor pool ~457k students.
# ASSUMPTION: venue + safety capacity.
VENUE_PER_DAY = 15_000          # peak footfall/day the venue can safely take (assumption)
DAYS = 3
AVG_DAYS_PER_ATTENDEE = 1.5     # unique attendee comes ~1.5 of 3 days (assumption)
CAPACITY_UNIQUE = int(VENUE_PER_DAY * DAYS / AVG_DAYS_PER_ATTENDEE)   # 30,000
OVERLAP = 0.08                  # same person registered via 2+ channels (assumption)
LAST_EDITION_ATTENDEES = 14_000 # simulated stand-in for provided historical dataset

# Campaign plan.  reach = unique people exposed; reg = registration rate on reach
# show = show-up rate *before* the nurture engine; cost in rupees.
# `hist_*` are rates taken from the (simulated) last-edition data in the app seed.
BASE = [
 # id,  name,                          idea, reach,   reg,    show, cost,    wk0, wk1, nurture
 ("C8", "Returning attendee re-engage", 0,    14_000, 0.40,   0.62, 20_000,  4, 13, True),
 ("C1", "Ambassadors - Engineering",    1,   150_000, 0.056,  0.55, 130_000, 1, 13, True),
 ("C2", "Ambassadors - Degree & Mgmt",  1,   110_000, 0.036,  0.50, 70_000,  2, 13, True),
 ("C3", "Squad Pass referral loop",     2,    14_000, 0.30,   0.64, 90_000,  5, 13, True),
 ("C4", "Inter-college Qualifier Circuit", 3,  90_000, 0.07,   0.82, 220_000, 3, 12, False),
 ("C5", "Creator & meme-page collabs",  4,   800_000, 0.008,  0.36, 160_000, 3, 13, True),
 ("C6", "Tech-park & alumni communities", 4,  60_000, 0.035,  0.45, 60_000,  6, 13, True),
 ("C9", "Paid social retargeting (pilot)", 0, 400_000, 0.003,  0.31, 70_000,  2, 7,  True),
]
NURTURE_COST = 50_000          # idea 5 - WhatsApp show-up engine
NURTURE_UPLIFT_BASE = 0.09     # +9 pts show-up on nurture-eligible registrations
NURTURE_UPLIFT_STRETCH = 0.13
CONTINGENCY = 30_000

STRETCH_MULT = {  # reach multiplier, reg-rate multiplier, show delta, cost multiplier
 "C8": (1.4, 1.05, 0.00, 1.0),     # CRM list grows via last-3-editions DB + alumni
 "C1": (1.25, 1.10, 0.00, 1.35),   # ~155 colleges instead of ~125
 "C2": (1.20, 1.15, 0.00, 1.30),
 "C3": (1.40, 1.05, 0.02, 1.20),
 "C4": (1.35, 1.05, 0.00, 1.35),   # 24 -> 32 qualifier events
 "C5": (1.25, 1.20, 0.00, 1.15),   # fix landing flow + micro creators in-city
 "C6": (1.30, 1.12, 0.03, 1.30),
 "C9": (0.0, 1.0, 0.0, 0.0),       # killed
}

def run(plan, uplift, stretch=False):
    rows = []
    for (cid, name, idea, reach, reg, show, cost, w0, w1, nurt) in plan:
        if stretch:
            rm, gm, sd, cm = STRETCH_MULT[cid]
            reach, reg, show, cost = reach*rm, min(reg*gm, 0.5), show+sd, cost*cm
        regs = reach * reg
        pre = regs * show
        nu = regs * uplift if nurt else 0
        rows.append(dict(id=cid, name=name, idea=idea, reach=round(reach), reg_rate=reg,
                         regs=round(regs), show=show, attendees_gross=pre+nu,
                         nurture_gain=nu, cost=round(cost), wk0=w0, wk1=w1))
    gross_pre = sum(r["attendees_gross"] - r["nurture_gain"] for r in rows)
    gross_nu = sum(r["nurture_gain"] for r in rows)
    net_factor = 1 - OVERLAP
    for r in rows:
        r["attendees_net"] = r["attendees_gross"] * net_factor
    total = sum(r["attendees_net"] for r in rows)
    spend = sum(r["cost"] for r in rows) + NURTURE_COST * (1.4 if stretch else 1) + CONTINGENCY
    return dict(rows=rows,
                regs=sum(r["regs"] for r in rows),
                reach=sum(r["reach"] for r in rows),
                attendees_uncapped=total,
                attendees=min(total, CAPACITY_UNIQUE),
                nurture_net=gross_nu*net_factor,
                spend=spend)

def monte_carlo(n=20_000):
    out = []
    for _ in range(n):
        tot = 0
        up = random.triangular(0.03, 0.12, NURTURE_UPLIFT_BASE)
        for (cid, name, idea, reach, reg, show, cost, w0, w1, nurt) in BASE:
            r = reach * random.triangular(0.85, 1.15, 1.0)
            g = reg * random.triangular(0.70, 1.30, 1.0)
            s = min(max(show + random.triangular(-0.06, 0.05, 0.0), 0.1), 0.95)
            tot += r * g * (s + (up if nurt else 0))
        out.append(min(tot * (1 - random.triangular(0.04, 0.14, OVERLAP)), CAPACITY_UNIQUE))
    out.sort()
    q = lambda p: out[int(p * (len(out) - 1))]
    return dict(p10=q(.10), p50=q(.50), p90=q(.90),
                prob_ge_base_target=sum(x >= 22_000 for x in out) / n,
                prob_ge_18k=sum(x >= 18_000 for x in out) / n)

def pool():
    return {
     "fact_floor_students": 1106 * 413,
     "segments_assumed": {
       "Engineering & tech colleges": 240_000,
       "Degree / arts / commerce colleges": 225_000,
       "Management / law / design / health": 75_000,
       "Young professionals & alumni (22-28)": 150_000,
       "PU / Class 11-12 (deprioritised)": 100_000,
     }}

if __name__ == "__main__":
    base = run(BASE, NURTURE_UPLIFT_BASE)
    stretch = run(BASE, NURTURE_UPLIFT_STRETCH, stretch=True)
    mc = monte_carlo()
    res = dict(capacity_unique=CAPACITY_UNIQUE, overlap=OVERLAP,
               last_edition=LAST_EDITION_ATTENDEES, base=base, stretch=stretch,
               monte_carlo=mc, pool=pool(), nurture_cost=NURTURE_COST,
               contingency=CONTINGENCY)
    path = os.path.join(os.path.dirname(__file__), "model_output.json")
    json.dump(res, open(path, "w"), indent=1, default=float)

    for label, s in (("BASE", base), ("STRETCH", stretch)):
        print(f"\n== {label} ==")
        for r in s["rows"]:
            print(f'{r["id"]:3} {r["name"][:32]:32} reach {r["reach"]:>8,} regs {r["regs"]:>7,} '
                  f'show {r["show"]:.0%} att_net {r["attendees_net"]:>7,.0f} cost {r["cost"]:>8,}')
        print(f'reach {s["reach"]:,}  regs {s["regs"]:,}  attendees(uncapped) {s["attendees_uncapped"]:,.0f}'
              f'  capped {s["attendees"]:,.0f}  nurture gain {s["nurture_net"]:,.0f}')
        print(f'spend Rs {s["spend"]:,.0f}   blended cost/attendee Rs {s["spend"]/s["attendees"]:.1f}'
              f'   reg->show {s["attendees"]/s["regs"]:.1%}')
    print("\nMonte Carlo (base design):", {k: round(v, 3) for k, v in mc.items()})
    print("capacity ceiling:", CAPACITY_UNIQUE)
