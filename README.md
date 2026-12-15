# One Seat Left

A contextual sports-intelligence programme built around one historical match: Afghanistan v Bangladesh, Men’s T20 World Cup 2024, with one semifinal seat left for Australia, Afghanistan or Bangladesh.

**Multiple interfaces. One intelligence engine. One source of sporting truth.**

| Section | Route | What it does |
| --- | --- | --- |
| 01 Replay | `#replay` | The original five-moment replay, chair illustration, route map, timed replay and Pulse notifications. |
| 02 User Journey | `#journey` | Follow Australia through the rain revision and ball 72, then compare Pulse alerts for all three teams. |
| 03 Qualification | `#qualification` (legacy `#ball-71`, `#ball-72`) | Can Bangladesh win the match vs reach the semifinal, last qualifying ball for every winning total, net run rate in plain words. |
| 04 Fan Views | `#intelligence` | Identical facts, three fan interpretations, and what Pulse would tell each fan. |
| 05 Scenario Lab | `#lab` (legacy `#endings`) | Hypothetical finishes evaluated by the same rules, isolated from the replay. |
| 06 How It Works | `#architecture` (legacy `#solution`) | The pipeline, frontend session metrics, the optional FastAPI service and a labelled cost estimate. |

## Architecture

```
React pages ─┐                         ┌─ src/intelligence.mjs  match state · qualification · fan impact · transitions · counterfactuals
api/chat.mjs ┼─► one engine (ES modules)┤  src/replay.mjs        state · cutoff · tiebreak (unrounded NRR)
api/insights ┤                         ├─ src/notification-policy.mjs  semantic changes · relevance · cooldown · schedules
FastAPI ─────┘ (via warm Node worker)  └─ server/explain.mjs, server/insight-harness.mjs  cache · coalescing · OpenAI · validation · fallback
```

The model never decides sporting truth. It only chooses among verified facts (a question label, or an evidence ID and order from a strict JSON schema); the app renders the words and falls back to deterministic copy whenever the model is unavailable, slow or invalid.

## Run locally

Use Node.js 22.12+ or 24 LTS. `npm ci`, `npm run build`, then `npm start` and open http://127.0.0.1:4173 (`npm run dev` for the dev server).

## Deploy (production: Vercel only)

Production is the React build plus the serverless functions in `api/` on Vercel (`vercel.json`: Vite preset, `npm ci`, `npm run build`, output `dist`). Nothing in production depends on the FastAPI service; `backend/` is excluded by `.vercelignore`.

| Variable | Where | Required | Purpose |
| --- | --- | --- | --- |
| `OPENAI_API_KEY` | Vercel → Project → Environment Variables (server-side) | Only for live inference | The only external credential. Used by `api/chat.mjs`, `api/insights.mjs` and the build-time guide. Never bundled for the browser. |
| `CHAT_OPENAI_MODEL`, `PROACTIVE_OPENAI_MODEL`, `GUIDE_OPENAI_MODEL` | Vercel (optional) | No | Override the OpenAI models (defaults `gpt-4o-mini`, `gpt-5.4-mini`, `gpt-6-luna`; confirm your key can use them with `npm run check:openai`). |
| `INFERENCE_PROVIDER=none` | Vercel (optional) | No | Kill switch: deterministic answers only. |
| `VITE_FASTAPI_URL` | Build env (optional) | No | Where the How It Works page looks for the optional FastAPI demo (default `http://127.0.0.1:8000`). |

OpenAI is the only LLM provider. Without a key every page works with deterministic, verified copy. The labelled `mock` mode cannot be enabled on Vercel: only the FastAPI demo and the tests opt into it.

## Optional: standalone FastAPI demonstration service

```
pip install -r backend/requirements.txt
cp backend/.env.example backend/.env      # optional; INFERENCE_PROVIDER=mock demos caching at no cost
npm run api                               # = cd backend && python -m uvicorn app:app --port 8000
```

Swagger UI: http://127.0.0.1:8000/docs. FastAPI is a thin typed layer: `backend/engine.py` keeps one warm Node worker (`backend/js_bridge.mjs`) and talks NDJSON over stdin/stdout with request ids, per-call timeouts, concurrent requests, automatic restart after a crash and clean shutdown. The worker imports the same engine as the React app, so the rules exist once.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/health` | Service and worker availability |
| GET | `/matches` | Match and addressable checkpoints |
| GET | `/state/{checkpoint}` | Recorded match state |
| GET | `/qualification/{checkpoint}` | Win-the-match vs qualify, cutoffs, outcomes, NRR comparison |
| GET | `/impact/{checkpoint}?team=AUS` | Shared facts plus one cohort’s interpretation |
| GET | `/transition/{from_cp}/{to_cp}` | Semantic changes and per-cohort notification decisions |
| POST | `/explain` | Grounded answer (with `question`) or proactive update explanation (without) |
| POST | `/counterfactual` | Hypothetical finish, validated, isolated from the record |
| GET | `/metrics` | Actual counters for this process since start |

### Swagger walkthrough

Start the service with `INFERENCE_PROVIDER=mock` (or a real `OPENAI_API_KEY`), open `/docs`, then:

1. `GET /state/ball-71` → 82/7 after 71 legal balls, target 114 in 114.
2. `GET /qualification/ball-71` → `bangladesh.canWinMatch: true`, `canQualify: true`, `needsExtrasOnly: true` (only 119 without another legal ball).
3. `GET /qualification/ball-72` → `canWinMatch: true`, `canQualify: false`.
4. `GET /transition/ball-71/ball-72` → `route-closed:Bangladesh`, `preferred-outcome:Australia`; notifications: Australia and Bangladesh yes, Afghanistan no.
5. `GET /impact/ball-72?team=AUS`, `team=BAN`, `team=AFG` → identical `facts`, different `interpretation`.
6. `POST /explain` `{"checkpoint":"ball-72","team":"BAN","question":"Can we still qualify?"}` → `provider`, `outcome: verified`, `cache: miss`.
7. `POST /counterfactual` `{"from":"first-four","runs":116,"balls":73}` → Bangladesh; change `balls` to 74 → Australia. `{"runs":130,"balls":73}` → 422 with a field message.
8. Repeat step 6 (or reword only case/punctuation) → `cache: hit`. A different question or team → `miss`.
9. `GET /metrics` → endpoint counts, cache hits, coalesced requests, fallbacks; `llmAttempts` counts real OpenAI calls only.
10. Run the tests below.

## Verify OpenAI

`OPENAI_API_KEY=sk-... npm run check:openai` (or put the key in `backend/.env`) runs the real `/api/chat` and `/api/insights` code paths against OpenAI with at most four small requests, and reports provider, outcome, cache and latency without printing the key. A `provider-http-404` reason means the model id is not available to that key.

## Pulse demo colours

While no real update is active, the Pulse heartbeat alternates red (match alert) and orange (scheduled update) every 5 seconds so viewers can see both states. Red shows the fan's latest real alert or a labelled example; orange shows the real pre-match briefing or latest scheduled update. The demo never creates unread counts, announcements or history, never opens Pulse, and yields to real updates. Turn it off in the Pulse popover ("Demo colours"). `data-pulse-state` always reports the real state; `data-pulse-display` the colour shown.

## Tests

| Command | Covers |
| --- | --- |
| `npm test` | Rules, stream, notification policy, engine, explainer (cache keys, coalescing, fallbacks, provider modes) with mocked providers. |
| `npm run test:browser` | Original replay and layout: 16 viewports, all routes, keyboard order, reduced motion. |
| `npm run test:proactive:browser` | Pulse: delivery, suppression, popover geometry and dismissal, stale-response rejection. |
| `npm run test:nav:browser` | Navigation, routes, back/forward, compact menu, lab isolation, spoiler guard. |
| `npm run test:api` | FastAPI contracts, JavaScript parity, worker concurrency/timeout/restart/shutdown. |

Browser checks expect the preview on :4173 (`REPLAY_URL` overrides). Set `PLAYWRIGHT_BUNDLED=1` to use Playwright’s Chromium instead of system Chrome. No test makes a paid API call; real OpenAI behaviour is exercised only when you supply a key (`QA_ALLOW_LIVE_INFERENCE=1`).

## Match record

| Checkpoint | Record |
| --- | --- |
| First four | Ball-by-ball at 9.4, Mahmudullah's boundary makes it 77/5, target 116. |
| Rain | At 11.4 and 81/7, rain reduces the chase to 19 overs, target 114. |
| Turning point | One run at 11.5 makes it 82/7. The next legal delivery at 11.6 is scoreless, completing 12.0 overs. Under the revised target, even a finish on 119 can no longer lift Bangladesh above Australia. |
| Second four | Ball-by-ball at 15.2, Litton Das moves Bangladesh from 94/8 to 98/8. |
| Result | Bangladesh all out for 105 in 17.5 overs. Afghanistan win by eight under DLS and take the semifinal spot. |

In the original chase, 116 in 73 legal balls, 119 in 75, and 121 in 77 would give Bangladesh the spot. In the rain-adjusted chase, Afghanistan's net-run-rate credit becomes 113 in 114 balls. Bangladesh could overtake Australia by finishing on 114 in 67 legal balls or 119 in 71. At the actual 11.5 score, reaching 119 without adding another legal ball would require a sequence of extra deliveries and a winning six. This replay uses the mathematical expiry at ball 72. Live coverage treated that route as effectively over when play resumed.

The replay uses unrounded net run rates. Cricket Australia's live explainer lists 12.4 overs for a finish on 121 in the original chase. From the innings totals, 121 in 12.5 gives Bangladesh approximately −0.331022, still ahead of Australia's −0.331169. Both round to −0.331 at three decimal places.

- [ICC match report](https://www.icc-cricket.com/news/live-semi-final-spot-on-the-line-as-afghanistan-meets-bangladesh-in-pivotal-super-eight-clash)
- [Ball-by-ball innings record](https://www.cricketworld.com/cricket/afghanistan-vs-bangladesh/match/commentary/72878)
- [Rain revision and live coverage](https://www.theguardian.com/sport/live/2024/jun/25/t20-world-cup-2024-live-score-afghanistan-vs-bangladesh-icc-cricket-afg-v-ban-scores-team-list-australia-qualify-latest-news-updates)
- [ICC playing conditions, clauses 16.5.3, 16.6 and 16.10](https://images.icc-cricket.com/image/upload/prd/my7lr35p9gfrvsafsow6.pdf)
- [ICC Super Eight standings](https://www.icc-cricket.com/tournaments/t20cricketworldcup/standings)
- [Cricket Australia qualification scenarios](https://www.cricket.com.au/news/4044423/what-australia-need-to-reach-semi-finals-after-loss-india-group-one-1-afghanistan-bangladesh-t20-world-cup-scenarios-permutations)

## Explanation audit

The actual drafts, revised explanations, and independent model verdicts are in `evaluator-results.json`. Vite bundles the approved text from `src/explanations.json`. The replay computes its own fallback from the match rules.

To repeat the process using an OpenAI-compatible API, set `EVALUATOR_BASE_URL` and `EVALUATOR_MODEL`, and set `EVALUATOR_API_KEY` if the endpoint requires it. Run `npm run evaluate` before building. The script overwrites the audit and approved copy with the new run.

## Demo acceptance cases

At 82/7, moving from legal ball 71 to 72 closes Bangladesh’s qualification route while the match stays open. Switching among the three fans changes the explanation and preserves the checkpoint. Before the result, every question resolves to evidence available at that checkpoint. Unknown questions can be declined. The How It Works page presents the cost comparison as an adjustable scenario. Replay navigation and keyboard focus must survive the round trip.

## Pulse demo

1. **Event only.** In the regular replay, make the opening call and choose **Next moment** twice. At 82/7, the Pulse mark appears automatically with the new stakes for Australia. Choose **Rewind one ball**, then **Play the next ball** to inspect the underlying change. Use **Restart**, choose Bangladesh or Afghanistan under **Following**, and repeat. Bangladesh gets its own explanation. Afghanistan’s objective is unchanged at this ball.
2. **Clock only.** On a fresh replay, open **Timed replay**, set the time between events, and choose **Play timed replay**. A pre-match briefing appears before the chase. Make the opening prediction when the replay reaches 77/5. A scheduled summary appears while the scoreboard and qualification state are fixed, before the next delivery. Playback pauses at ball 72. Resume it to see the result and, for Afghanistan fans, the sourced semifinal reminder. The result and the scheduled result check share one update.
3. **Quiet cases.** The single on ball 71 updates the score without a Pulse. The replay injects a duplicate of the ball-72 event and a timed summary during the cooldown after rain. They appear as suppressed decisions under **How It Works → Pulse diagnostics**. The Pulse popover (the heartbeat in the masthead) holds the selected fan’s reached updates; its checkbox turns new updates and announcements off or on. Pulse never opens itself.

The JSON fixture covers the recorded chase from legal ball 58 to 107, including two legal leg-byes. It uses a score seed before ball 58, a separate rain revision after ball 70, and an official result. The simulator supplies relative clock offsets and a duplicate transport envelope. Those are synthetic. The ICC’s confirmed South Africa–Afghanistan schedule becomes available only after the result, with the time until that confirmation compressed for the replay. [Chase deliveries](https://www.cricketworld.com/cricket/afghanistan-vs-bangladesh/match/commentary/72878) · [ICC semifinal confirmation](https://www.icc-cricket.com/news/semi-final-schedule-confirmed-for-t20-world-cup)

### How the replay decides

The event adapter hands sequenced records to a pure match reducer. Events with missing sequence numbers, older timestamps or conflicting or invalid payloads leave the accepted state intact. The sender can retry a skipped sequence after the gap is filled. The qualification engine uses those snapshots to calculate routes and deadlines. The notification policy compares snapshots, evaluates clock-based schedules, applies cohort relevance, cooldown and deduplication, and lets critical qualification or result changes take priority.

The selected fan sees deterministic checkpoint facts immediately. For a compound target revision, `/api/insights` rebuilds the trigger from the checkpoint and fan, then asks OpenAI for a structured explanation plan on an eligible cache miss. The server validates the plan’s evidence IDs and order. The UI places the verified extra fact in the same history entry. The provider has one attempt with a 3.5-second deadline. It handles failures by retaining the existing facts. Verified results and concurrent requests are shared only within one warm server instance. An instance restart clears that cache. The replay ships with in-app delivery and works on static hosting through its deterministic copy.

For optional real enrichment, supply `OPENAI_API_KEY` to `npm run dev` or `npm start`. `PROACTIVE_OPENAI_MODEL` can override the default server model. On Vercel, set these on the server deployment. When measuring Pulse in a production preview, build first and set the key for the preview process so the existing question-guide build does not also make OpenAI calls. On PowerShell with script restrictions, use `npm.cmd` for these commands. **Pulse diagnostics** reports observed page-level outcomes, including source decisions, provider attempts, cache results, latency, and fallback reasons. The separate calculator keeps its illustrative inputs.

Run `npm test` for rules, stream, policy, and mocked-provider checks. With Chrome and the preview running, run `npm run test:browser` and `npm run test:proactive:browser`. The first checks the original experience, and the second exercises Pulse and saves review screenshots under `qa/proactive/`.
