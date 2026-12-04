# One Seat Left

A static historical replay of Afghanistan v Bangladesh at the 2024 Men's T20 World Cup.

Run `npm start` and open http://127.0.0.1:4173. No dependencies or keys are needed to play. Run `npm test` for the rules checks. To repeat the supplied Chrome check, install Playwright with `npm install --no-save playwright`, start the local server, and run `node browser-check.mjs` with Chrome installed.

## Match record

| Checkpoint | Record |
| --- | --- |
| First four | Ball-by-ball at 9.4, Mahmudullah's boundary makes it 77/5, target 116. |
| Rain | At 11.4 and 81/7, rain reduces the chase to 19 overs, target 114. |
| Turning point | One run at 11.5 makes it 82/7. The next legal delivery at 11.6 is scoreless, completing 12.0 overs. Under the revised target, even a finish on 119 can no longer lift Bangladesh above Australia. |
| Second four | Ball-by-ball at 15.2, Litton Das moves Bangladesh from 94/8 to 98/8. |
| Result | Bangladesh all out for 105 in 17.5 overs. Afghanistan win by eight under DLS and take the semifinal spot. |

In the original chase, 116 in 73 legal balls, 119 in 75, and 121 in 77 would give Bangladesh the spot. In the rain-adjusted chase, Afghanistan's net-run-rate credit becomes 113 in 114 balls. Bangladesh could overtake Australia by finishing on 114 in 67 legal balls or 119 in 71. At the actual 11.5 score, reaching 119 without adding another legal ball would require a sequence of extra deliveries and a winning six. This replay uses the mathematical expiry at ball 72. Live coverage treated that route as effectively over when play resumed.

- [ICC match report](https://www.icc-cricket.com/news/live-semi-final-spot-on-the-line-as-afghanistan-meets-bangladesh-in-pivotal-super-eight-clash)
- [Ball-by-ball innings record](https://www.cricketworld.com/cricket/afghanistan-vs-bangladesh/match/commentary/72878)
- [Rain revision and live coverage](https://www.theguardian.com/sport/live/2024/jun/25/t20-world-cup-2024-live-score-afghanistan-vs-bangladesh-icc-cricket-afg-v-ban-scores-team-list-australia-qualify-latest-news-updates)
- [ICC playing conditions, clauses 16.6 and 16.10](https://images.icc-cricket.com/image/upload/prd/my7lr35p9gfrvsafsow6.pdf)
- [ICC Super Eight standings](https://www.icc-cricket.com/tournaments/t20cricketworldcup/standings)
- [Cricket Australia qualification scenarios](https://www.cricket.com.au/news/4044423/what-australia-need-to-reach-semi-finals-after-loss-india-group-one-1-afghanistan-bangladesh-t20-world-cup-scenarios-permutations)

## Explanation audit

The actual draft and independent reviews are recorded in `evaluator-results.json`. The client reads only cached, approved text from `dist/explanations.json` and uses rules-derived copy for entries without an approval. An optional API workflow is available through `npm run evaluate`. Use an OpenAI-compatible API base URL and model ID in `EVALUATOR_BASE_URL` and `EVALUATOR_MODEL`, with `EVALUATOR_API_KEY` if the endpoint requires it. The optional API workflow writes its own results and cache.
