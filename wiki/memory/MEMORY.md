# Project Memory

One durable fact per bullet — decisions, preferences, constraints, gotchas.
Newest at the bottom. Curate in place: update what changed, delete what is
wrong, merge duplicates, flag contradictions with ⚠️. Use ⛔ for hard
"never do this" rules. When this file passes ~200 lines, consolidate detail
into topic files in this folder and keep a one-line pointer here.
Detail pages: `<topic>.md` next to this file. Journal: `log.md` (append-only).
Never store secrets, API keys, or tokens here.

## Facts
- Task: Audit the current VOW ProductOS preview without modifying code or deploying. Verify the live preview loads, inspect authentication UI, the five-step onboarding flow and first-goal completion gate, dashboard navigation, Proof of Progress UI… — Outcome: I’m starting the ProductOS QA run by loading the project’s accepted requirements and QA history, then I’ll exercise the live preview route-by-route without creating data, authorizing integrations, or triggering purchases. I’ll treat visible UI separately from any backend or device integration I cannot safely complete. The project wiki contains no accepted PRD cards, so I’m using the explicit audit scope in this task as the source of truth and the implementation only to discover available surfaces. The app is a single-page Vite application with authenticated internal views rather than separate URL routes; I’m now testing what the live preview actually exposes to an unauthenticated browser. T… #run-summary (qa-agent, 2026-12-19) <!-- productos-run:pqotjh2xxqf1mnksmy7yv39d -->
