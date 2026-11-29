# Spectrum 2027 — Growth Center (Challenge A: Attendee Growth, Bengaluru)

Submission for the RISA Growth APM assignment. Three parts:

| Deliverable | Where |
|---|---|
| 3-slide strategy PDF | `deliverables/Growth_Strategy_3_Slides.pdf` (rebuild: `NAME="Your Name" python3 analysis/build_slides.py`) |
| Working product (dashboard + campaign/task manager + embedded AI analyst) | **Live demo:** https://growth-center-xi.vercel.app · local: `node server.js` → http://localhost:3000 |
| This README | research, assumptions, calculations, framework, setup, limitations |

> **Read this first — data honesty.** The PDF links the "Attendee Growth Dataset" but the file itself was not included in the text I worked from. I therefore built a **simulated stand-in** with the same shape (channel · reach · registrations · attendees · spend) in `data/seed.json → historical`, plus simulated weekly actuals, tasks and owners. Everything is labelled as such in the app and slides. **Swap in the real dataset** by replacing `historical` (and, if it has campaign data, `campaigns`/`weekly`) in `data/seed.json`, then `POST /api/reset` (or delete `data/db.json`). Nothing else changes: every answer is computed from the live DB.

---

## 1. Choices

* **City: Bengaluru.** Bengaluru Urban has the most colleges of any district in India (1,106 in AISHE 2021-22), so one metro holds the densest reachable student audience. Dense clusters make ambassador networks and campus qualifiers cheap per college.
* **Challenge A (attendees).** Targets are *unique attendees on festival day*, not registrations, because show-up is the leakiest stage.
* **Festival:** "Spectrum 2027", 12–14 Feb 2027 (3 days). Campaign started 9 Nov 2026 (week 1); app data is through week 3 (29 Nov).

## 2. Sourced facts vs assumptions

| Item | Value | Status |
|---|---|---|
| Colleges in Bengaluru Urban | 1,106 | **Sourced** — AISHE 2021-22 via [The Hindu](https://inkl.com/news/ger-in-higher-education-up-by-0-2-in-karnataka-aishe), [Deccan Herald](https://www.deccanherald.com/india/karnataka/state-s-gross-enrolment-ratio-up-by-0-2-in-2021-22-2867728) |
| Avg enrolment per college | ~413 (Karnataka-wide) | **Sourced** (same reports; AISHE 2023-24 gives 433, [Deccan Herald](https://www.deccanherald.com/education/karnataka-continues-to-record-highest-college-density-in-india-past-5-years-aishe-report-4067791)) |
| Student pool floor | 1,106 × 413 ≈ **457k** | Derived from the two sourced numbers (uses a Karnataka-wide average for one district) |
| Segment sizes (eng 240k, degree 225k, mgmt/law 75k, pros 150k, PU 100k) | — | **Assumption** |
| Last-edition attendees 14,000 and channel history | — | **Simulated stand-in for the provided dataset** |
| Venue 15,000/day, 1.5 days per unique attendee | ceiling 30,000 | **Assumption** |
| Cross-channel overlap 8% | — | **Assumption** |
| Show-up uplift from WhatsApp nurture | +9 pts (+13 stretch) | **Assumption** — to be measured with a 10% holdout |
| Budget ₹9.0L | — | **Assumption** ("limited budget") |

## 3. The model (all in `analysis/model.py`)

Per campaign: `registrations = reach × reg_rate`; `attendees = registrations × (show_rate + uplift if nurture-eligible)`; then `net = Σ attendees × (1 − 8% overlap)`, `capped = min(net, 30,000)`.

* Capacity: `15,000/day × 3 days ÷ 1.5 days per unique attendee = 30,000`.
* **Base case 22,461 (target 22,000)**, 38,160 registrations, 58.9% overall show-up, ₹9.0L → **₹40 per attendee**.
* **Stretch 33,341 uncapped → 30,000 (venue-capped)**, 53,009 registrations, ₹10.5L → ₹35 per attendee. The stretch is the point where demand exceeds the venue, so the real constraint becomes slot-based entry, not marketing.
* **Monte Carlo (20,000 runs, seed 7)** on the base design: reach ±15%, reg rate ±30%, show-up −6/+5 pts, uplift 3–12 pts, overlap 4–14% → **P10 20,035 · P50 21,856 · P90 23,781**. The 22,000 target is ≈ the median, so it is not a hope-case; P(≥ 22,000) ≈ 46%.
* Plan rates are checked against last-edition history: campus reps 5.6% reg / 59% show (plan 5.6% / 55%), creators 0.79% / 37% (plan 0.8% / 36%), paid 0.27% / 31% (plan 0.3% / 31%), competitions 86% show (plan 82%), returning 61% (plan 62%), referral 79% (plan 64%). Where history existed I kept the plan at or below it.

**Contribution by idea (base → stretch, attendees):** ambassadors 6,072 → 8,358 · qualifiers 4,753 → 6,737 · squad pass 2,473 → 3,749 · show-up engine 2,638 → 5,272 · creators + communities 2,989 → 4,530 · returning-attendee baseline 3,194 → 4,696 · paid pilot ~342 → 0 (killed). Base sums to 22,461; stretch sums to 33,341 before the 30,000 venue cap. Exact figures are in `analysis/model_output.json`; the slides are generated from that file.

## 4. Prioritisation framework

**ICE** (Impact · Confidence · Ease, 1–10) → then sanity-checked on rupees per attendee, dependencies and overlap.

| Rank | Idea | I·C·E | Why it sits here |
|---|---|---|---|
| 1 | Campus Ambassador Network | 9·8·6 = 432 | Largest contribution, proven channel |
| 2 | Inter-college Qualifier Circuit | 8·8·5 = 320 | Best show-up (82–86%), logistics-heavy |
| 3 | Squad Pass referral loop | 7·6·7 = 294 | Viral loop, depends on headliner reveal |
| 4 | Show-up engine (WhatsApp) | 6·6·8 = 288 | Cheapest per attendee but depends on registrations and API approval |
| 5 | Creators + community partners | 5·4·7 = 140 | Weak history (0.79% reg, 37% show) — only in-city, pay-per-registration |

**Deliberately avoided:** broad paid social/retargeting (history: ₹360 per attendee; live pilot flagged STOP), hoardings/radio/print, celebrity-led paid influencers, school/PU outreach (minors/consent), a native app. ICE scores are judgement calls; confidence reflects last-edition evidence.

## 5. The product

**Stack:** zero-dependency Node.js (v18+; tested on 22) + vanilla JS/SVG front end. Persistence is a JSON file (`data/db.json`, atomic writes). No build step.

* **Measure:** funnel (reach → registrations → projected attendees), targets vs projection with venue ceiling, plan-vs-actual registration curve, per-campaign pace/spend/cost index/projection with confidence.
* **Diagnose:** bottleneck detection (reach→registration vs volume vs cost), flags (overspend, non-converting reach, in-city audience share), click-to-expand evidence.
* **Decide:** rule-based SCALE / CHANGE / STOP and a budget-reallocation recommendation (one-click apply, logged).
* **Manage:** edit campaign status/owner/budget/plan; log weekly actuals; add/assign/complete/delete tasks; audit trail. Every edit recomputes all analytics (verified: logging C2 week 3 as 400 regs flips C2 from CHANGE to SCALE).

**Definitions (identical in app, chatbot, slides):**
* *Plan-to-date* = plan total × `(weeks elapsed / active weeks)^1.3` (back-loaded curve). Spend plan is linear.
* *Pace* = actual ÷ plan-to-date. *Cost index* = spend pace ÷ registration pace (1.0 = on plan, >1 = paying more than planned *at this point in time*).
* SCALE: reg pace ≥110% and cost index ≤1.15. CHANGE: pace <85% or spend pace >150%. STOP: pace <50%, cost index >3×, ≥2 weeks of data and not a core bet. With <2 weeks of data a campaign can never be stopped.
* *Projection:* `plan × (w·pace + (1−w))`, `w = min(weeks active/4, 1)` — shrinks toward plan until there are four weeks of data, and the UI says so ("confidence low/medium"). Attendees apply plan show-up rates (an assumption until the festival happens).

### Embedded AI analyst

Two modes share one tool layer (`lib/chat.js` → `lib/analytics.js`), so numbers are always computed from the live DB:

1. **Local analyst (default, no key).** Intent + entity parsing, conversation memory ("it", "and what about…"), calculators (required run-rate, what-if registration rate, budget-move simulation, arithmetic), history lookups, task queries, and an answerability check that refuses revenue / ticket price / college-level / creator-level / web-analytics / sentiment / footfall questions and says what data would be needed.
2. **Gemini mode.** Set `GEMINI_API_KEY` (free via Google AI Studio). Gemini calls the same tools through function-calling with a grounding prompt (evidence vs assumption, no invented causes, use `calculate` for math). If the call fails it falls back to the local analyst.

**Insight → action:** the copilot proposes tasks (owner, due date, priority); nothing is saved until you press Confirm or type "confirm". Created tasks appear in the Tasks tab tagged "✦ AI".

**Workflow to demo:** *"How are we doing overall?"* → *"Which campaign is underperforming?"* → *"Why is the creator one weak?"* → *"and what if its reg rate hit 0.6%?"* → *"Move 30k from C9 to C4"* → *"What should we do next?"* → *"create tasks from this"* → *confirm* → Tasks tab. Then: *"What was ticket revenue?"* and *"Which college converts best?"* (both correctly refused). `node tests/chat_test.js` runs this script plus a changed-data check.

## 6. Setup

```bash
node -v                      # 18+ (tested on v22.15.1)
npm start                    # or: node server.js → http://localhost:3000
npm test                     # runs chat + analytics/API verification tests

# optional Gemini LLM mode (macOS/Linux)
GEMINI_API_KEY=... node server.js

# optional Gemini LLM mode (Windows PowerShell)
$env:GEMINI_API_KEY="..."; node server.js
# or copy .env.example to .env and add GEMINI_API_KEY=...

# regenerate data / slides
python3 analysis/model.py && python3 analysis/make_seed.py
NAME="Your Name" python3 analysis/build_slides.py     # needs Chrome/Chromium on PATH
```
Environment: `PORT`, `DATA_DIR` (where `db.json` lives), `GEMINI_API_KEY`, `GEMINI_MODEL` (default `gemini-2.5-flash`). Local `.env` files are loaded automatically without extra dependencies. Reset demo data anytime from Settings → *Reset demo data*.

**Deploy:**
* **Persistent Node host (Render, Railway, Fly):** set `DATA_DIR` to a mounted disk path so `db.json` survives restarts.
* **Vercel:** live at **https://growth-center-xi.vercel.app** via `api/[...route].js` + `vercel.json`. Because Vercel's serverless filesystem is read-only/ephemeral, `server.js` automatically falls back to `/tmp` (note: state resets on cold starts unless you swap `loadDb`/`save` in `server.js` for a persistent store such as [Supabase](https://supabase.com/)).

## 7. Tools, plans, sources — reused, modified, verified

### Tools & plans used
| Tool / Library | Plan / License | Link | Purpose |
|---|---|---|---|
| Node.js (v18+ / v22) | Open-source (Free) | [nodejs.org](https://nodejs.org/) | Zero-dependency HTTP server, analytics engine, test runner |
| Vanilla HTML / CSS / JS + inline SVG | Open web standards (Free) | — | Multi-tab dashboard, campaign/task manager, SVG charts (no UI library) |
| Python 3 (stdlib) | Open-source (Free) | [python.org](https://www.python.org/) | Funnel + Monte Carlo model (`analysis/model.py`), seed & slide HTML builders |
| Google AI Studio / Gemini API | Free tier (optional) | [aistudio.google.com](https://aistudio.google.com/) | Optional `gemini-2.5-flash` function-calling mode for the analyst |
| Headless Chrome / Chromium | Free | [chromium.org](https://www.chromium.org/) | HTML → 3-slide PDF export (`deliverables/Growth_Strategy_3_Slides.pdf`) |
| VS Code & GitHub | Free tier | [code.visualstudio.com](https://code.visualstudio.com/) · [github.com](https://github.com/) | Code editor and version control |
| Vercel | Hobby (Free tier) | [vercel.com](https://vercel.com/) | Production hosting for static frontend + Node.js API |
| AI pair-programming (Claude, Antigravity) | Free / assistant-assisted | — | Initial drafting, bug fixes, test verification, documentation |

### Data sources linked
* AISHE 2021-22 Karnataka / Bengaluru Urban college counts & enrolment: [The Hindu (Inkl)](https://inkl.com/news/ger-in-higher-education-up-by-0-2-in-karnataka-aishe) · [Deccan Herald (2021-22)](https://www.deccanherald.com/india/karnataka/state-s-gross-enrolment-ratio-up-by-0-2-in-2021-22-2867728)
* AISHE 2023-24 Karnataka college density & enrolment: [Deccan Herald (2023-24)](https://www.deccanherald.com/education/karnataka-continues-to-record-highest-college-density-in-india-past-5-years-aishe-report-4067791)
* Historical & weekly campaign records: simulated stand-in dataset in `data/seed.json` (clearly labelled as simulated in the UI, slides, and analyst).

### What was reused, modified, and verified
* **Reused:** Built from scratch without third-party UI templates, CSS frameworks, or charting libraries; reused Node.js/Python standard libraries and public AISHE benchmarks.
* **Modified:** Added atomic budget reallocation (`POST /api/reallocation/apply` with `freezeAppliedWeek` guard so frozen campaigns are not repeatedly halved in the same week), direct UI proposal confirmation after recommendation replies, automatic `.env` loading, read-only filesystem fallback (`os.tmpdir()`), and Vercel serverless routing (`api/[...route].js`, `vercel.json`).
* **Verified:** Verified `analysis/model.py` base (`22,461`) and stretch (`33,341` uncapped) attendee totals; ran `npm test` (`tests/chat_test.js` and `tests/api_test.js`) covering overview/funnel/reallocation math, task persistence, direct confirmation flow, unanswerable refusal, and in-process HTTP route checks.

## 8. Known limitations

* **Last-edition data and weekly actuals are simulated** (see top). Segment sizes, venue capacity, overlap and nurture uplift are assumptions.
* **Gemini mode was implemented to the public REST function-calling spec but not exercised live** in my environment (no API key/network); the local analyst is what has been tested end-to-end. Treat Gemini mode as needing a quick smoke test.
* The local analyst is rule-based: unfamiliar phrasing can miss, and it will say so rather than guess. LLM mode handles open phrasing better.
* Projections use shrinkage toward plan and plan show-up rates; early weeks (especially <2 weeks per campaign) are low-confidence by design.
* Reallocation simulation uses a transparent marginal-return heuristic (blend of plan/observed regs-per-rupee with a 20%/40% haircut), not a fitted response curve.
* Single-user JSON storage: no authentication, no concurrent-write protection beyond atomic file replacement.
* AISHE enrolment average is Karnataka-wide; Bengaluru-specific enrolment would be better.
