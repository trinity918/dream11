# One Seat Left — development handover

Principles: *Multiple interfaces. One intelligence engine. One source of sporting truth.* /
*Complex intelligence underneath, simple and meaningful experiences on the surface.*

**Nothing is committed** (user approval required before commit/push/deploy). Base commit: `1745dd6`.

## Production constraints (user, mid-project)
- OpenAI is the only LLM provider; `OPENAI_API_KEY` is the only external credential, server-side on Vercel.
- Production = React build + `api/` serverless functions on Vercel. FastAPI (`backend/`) is an optional demo,
  excluded by `.vercelignore`. The labelled `mock` stand-in can only be enabled by callers passing
  `allowMock: true` (FastAPI worker, tests) — never by `api/chat.mjs` / `api/insights.mjs`.

## Stage status
| Stage | Status |
| --- | --- |
| 1 Pulse | Done. QA + UX reviewed twice; all critical/major fixed. |
| 2 Multi-page + navigation | Done. QA + UX reviewed; all major fixed. |
| 3 Engine | Done: `src/intelligence.mjs` (+ `server/explain.mjs`). |
| 4 FastAPI | Done: `backend/` (app, schemas, engine bridge, worker, tests). |
| 5 Architecture page | Done: `src/Solution.jsx` (#architecture / #solution). |
| Final review | QA: ACCEPT WITH MINOR. UX: ACCEPT WITH MINOR (after lab-picker fix, verified on `qa/snapshots/final2`). |

## Architecture decisions
- **One engine**: `src/intelligence.mjs` composes existing rules only (`replay.mjs` `state/cutoff/tiebreak/standingsBefore`, `fan-guide.mjs`, `notification-policy.mjs`). Per-total cutoffs and outcome groups are computed, never hardcoded.
- **Grounded Q&A**: `server/explain.mjs` — validate → checkpoint → facts → cache (key = everything the model sees + model/prompt/rules versions + normalised question) → coalesce → OpenAI picks one permitted label → validate → deterministic fallback. Used by `api/chat.mjs` (contract `{topic, source}` unchanged) and the FastAPI worker.
- **FastAPI bridge**: `backend/engine.py` keeps one warm `node backend/js_bridge.mjs` (NDJSON, ids, per-call timeout, concurrency, auto-restart, drain-on-close shutdown). Python holds no sporting logic. Parity tests compare API JSON with direct engine calls.
- **Client**: `src/ask.mjs` (shared ask logic), `src/floating.mjs` (anchored panels: clamp, outside click, Escape, Tab-out, close on anchor scroll-out), `src/Navigation.jsx` (wide strip ≥48rem×43.75rem; compact Contents trigger stacked in the masthead right slot → masthead pixel-identical), `src/pages.jsx` (Qualification, Fan Views, Scenario Lab, Endings), `src/RouteMap.jsx`.
- Pulse owns notification copy (scheduled updates no longer rewrite the replay paragraph). Pulse answer state lives in App (survives routes, cleared on team switch).
- Same masthead on every page; Pulse position identical everywhere. Result checkpoint on explorer pages is behind a spoiler reveal until reached.
- Declined: visible text label on Pulse indicator (would change indicator dimensions) → flat-line muted glyph, square count badge, tooltip, colour key in popover.

## Files
Modified: `src/main.jsx`, `src/ProactiveReplay.jsx`, `src/style.css`, `src/replay.mjs`, `src/proactive.mjs`, `src/fan-guide.mjs`, `src/Solution.jsx`, `api/chat.mjs`, `browser-check.mjs`, `proactive-browser-check.mjs`, `package.json`, `README.md`, `.gitignore`, `.vercelignore`.
Added: `src/intelligence.mjs`, `src/ask.mjs`, `src/floating.mjs`, `src/Navigation.jsx`, `src/pages.jsx`, `src/RouteMap.jsx`, `server/explain.mjs`, `intelligence.test.mjs`, `navigation-browser-check.mjs`, `backend/{app.py,schemas.py,engine.py,js_bridge.mjs,test_api.py,requirements.txt,.env.example,__init__.py}`, `HANDOVER.md`.
Untracked noise to leave alone or delete with user consent: `debug.log` (pre-existing Chrome log).

## Latest results (fresh build)
`npm test` 24/24 · `browser-check` 25/25 · `proactive-browser-check` 9/9 · `navigation-browser-check` 9/9 · `pytest backend` 14/14 = 81.
Geometry vs Stage 1 snapshot: compact sizes identical; wide sizes content +36px (strip), masthead identical.
Test edits (intentional): Tab-order assertions step through navigation with exact stop counts; headings renamed (#solution → "Intelligence architecture"); one copy assertion updated.

## Evidence
`qa/review/stage1-qa`, `stage1-ux`, `stage2-qa`, `stage2-ux` (final-qa / final-ux pending). Dev screenshots: `qa/stage2-dev/`.

## Commands
Build/preview `npm run build && npm start` (:4173). Suites: `PLAYWRIGHT_BUNDLED=1 npm run test:browser | test:proactive:browser | test:nav:browser`, `npm test`, `npm run test:api`. API: `npm run api` (Swagger :8000/docs; `INFERENCE_PROVIDER=mock` to demo caching).

## Since final review (user requests)
- Pulse demo cycle: red/orange every 5 s while idle, distinct content (red = latest real alert or labelled example; orange = real pre-match briefing / latest scheduled), on by default with a popover toggle; real state stays in `data-pulse-state`. Colours: red `#b3261e`, orange `#b34700` (AA on paper). Test: navigation-browser-check "demo cycle".
- OpenAI: no key on this machine, so real inference is UNVERIFIED. `npm run check:openai` runs the live paths once a key exists. Build guide model now `GUIDE_OPENAI_MODEL` (default `gpt-6-luna`, unconfirmed id).
- Latest: npm test 24 · layout 25 · proactive 9 · navigation 10 · pytest 14 = 82.

## Open minor items (accepted, not blocking)
- Fan Views: Australia "Cheer for" and "Why" are close in meaning at ball 72.
- 1920px: "Final result" chip wraps alone onto a second row.
- #architecture is long and lists module paths under every step (could fold into disclosures).
- "⊙ PULSE" kicker tag unexplained; "Timed replay" sits above "Ask about this moment" (from commit 9fd372b).
- /metrics counts client 404/422 as `workerErrors`; "Check the service" probes the visitor's own 127.0.0.1:8000 (optional, labelled).
- Requests without an Origin header reach /api/chat (rate-limited only).
- Study-page masthead now equals the replay masthead (deliberate; differs from Stage 1 study pages).

## Next steps
Await user approval, then commit (nothing committed yet). Real OpenAI inference and the Vercel deployment itself are unverified (no key used).

## Latest (problem-statement alignment)
- Added `scoringImpact` (event verdict per fan: good/mixed/bad/pride only) on Fan Views and `/impact`; `explanationPlan` (generate vs reuse over 52 recorded events: AUS/BAN 3, AFG 2; 1 model call) on How It Works and `GET /explanation-plan`; problem framing + "How Dream11 could measure it" (labelled proposal).
- Results: npm test 26 · layout 25 · proactive 9 · navigation 10 · pytest 15 = 85, all passing. Not yet independently reviewed by QA/UX agents.
