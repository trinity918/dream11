# One Seat Left

A one-minute React historical replay of Afghanistan v Bangladesh at the 2024 Men’s T20 World Cup. Vite builds the replay as a static site.

Use Node.js 22.12+ or 24 LTS. Run `npm ci`, `npm run build`, then `npm start` and open http://127.0.0.1:4173. Run `npm run dev` for the development server.

Run `npm test` for the qualification checks. With Chrome installed and the production preview running, run `npm run test:browser` for the five-step replay at 320, 390, and 1440 pixels. The check covers keyboard focus, Back and Restart, reduced motion, and the turning-point viewport. It saves screenshots to `qa/`.

## Vercel

The connected GitHub project uses the Vite preset, repository root, `npm ci`, `npm run build`, and the `dist` output directory. These settings are in `vercel.json`. A push to the configured production branch triggers deployment. To verify the public deployment, set `REPLAY_URL` to its URL and run `npm run test:browser`. The replay runs without an API key. Live question selection uses OPENAI_API_KEY on Vercel; local preview uses match facts.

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

At 82/7, moving from legal ball 71 to 72 closes Bangladesh’s qualification route while the match stays open. Switching among the three fans changes the explanation and preserves the checkpoint. Before the result, every question resolves to evidence available at that checkpoint. Unknown questions can be declined. The Solution page presents the cost comparison as an adjustable scenario. Replay navigation and keyboard focus must survive the round trip.

## Pulse demo

1. **Event only.** In the regular replay, make the opening call and choose **Next moment** twice. At 82/7, the Pulse mark appears automatically with the new stakes for Australia. Choose **Rewind one ball**, then **Play the next ball** to inspect the underlying change. Use **Restart**, choose Bangladesh or Afghanistan under **Following**, and repeat. Bangladesh gets its own explanation. Afghanistan’s objective is unchanged at this ball.
2. **Clock only.** On a fresh replay, open **Timed replay**, set the time between events, and choose **Play timed replay**. A pre-match briefing appears before the chase. Make the opening prediction when the replay reaches 77/5. A scheduled summary appears while the scoreboard and qualification state are fixed, before the next delivery. Playback pauses at ball 72. Resume it to see the result and, for Afghanistan fans, the sourced semifinal reminder. The result and the scheduled result check share one update.
3. **Quiet cases.** The single on ball 71 updates the score without a Pulse. The replay injects a duplicate of the ball-72 event and a timed summary during the cooldown after rain. They appear as suppressed decisions under **The Solution → Pulse diagnostics**. **Match updates** contains the selected fan’s reached updates. Its checkbox turns new updates and announcements off or on for the current page.

The JSON fixture covers the recorded chase from legal ball 58 to 107, including two legal leg-byes. It uses a score seed before ball 58, a separate rain revision after ball 70, and an official result. The simulator supplies relative clock offsets and a duplicate transport envelope. Those are synthetic. The ICC’s confirmed South Africa–Afghanistan schedule becomes available only after the result, with the time until that confirmation compressed for the replay. [Chase deliveries](https://www.cricketworld.com/cricket/afghanistan-vs-bangladesh/match/commentary/72878) · [ICC semifinal confirmation](https://www.icc-cricket.com/news/semi-final-schedule-confirmed-for-t20-world-cup)

### How the replay decides

The event adapter hands sequenced records to a pure match reducer. Events with missing sequence numbers, older timestamps or conflicting or invalid payloads leave the accepted state intact. The sender can retry a skipped sequence after the gap is filled. The qualification engine uses those snapshots to calculate routes and deadlines. The notification policy compares snapshots, evaluates clock-based schedules, applies cohort relevance, cooldown and deduplication, and lets critical qualification or result changes take priority.

The selected fan sees deterministic checkpoint facts immediately. For a compound target revision, `/api/insights` rebuilds the trigger from the checkpoint and fan, then asks OpenAI for a structured explanation plan on an eligible cache miss. The server validates the plan’s evidence IDs and order. The UI places the verified extra fact in the same history entry. The provider has one attempt with a 3.5-second deadline. It handles failures by retaining the existing facts. Verified results and concurrent requests are shared only within one warm server instance. An instance restart clears that cache. The replay ships with in-app delivery and works on static hosting through its deterministic copy.

For optional real enrichment, supply `OPENAI_API_KEY` to `npm run dev` or `npm start`. `PROACTIVE_OPENAI_MODEL` can override the default server model. On Vercel, set these on the server deployment. When measuring Pulse in a production preview, build first and set the key for the preview process so the existing question-guide build does not also make OpenAI calls. On PowerShell with script restrictions, use `npm.cmd` for these commands. **Pulse diagnostics** reports observed page-level outcomes, including source decisions, provider attempts, cache results, latency, and fallback reasons. The separate calculator keeps its illustrative inputs.

Run `npm test` for rules, stream, policy, and mocked-provider checks. With Chrome and the preview running, run `npm run test:browser` and `npm run test:proactive:browser`. The first checks the original experience, and the second exercises Pulse and saves review screenshots under `qa/proactive/`.
