import React, { useId, useState } from 'react';
import { RouteMap } from './RouteMap.jsx';
import { checkpoints, counterfactual, counterfactualStarts, impact, matchState, qualification, resolveCheckpoint,
  teams, transition } from './intelligence.mjs';
import { cutoff, state, winnerOfBangladeshChase } from './replay.mjs';

const fmt = value => (value > 0 ? '+' : value < 0 ? '−' : '') + Math.abs(value).toFixed(3);
const teamClass = team => team.toLowerCase();

// ── Shared pieces ──────────────────────────────────────────────────────────

function PageHeading({ title, deck }) {
  return (
    <div className="study-heading">
      <h1>{title}</h1>
      <p className="deck">{deck}</p>
    </div>
  );
}

// Checkpoint choice. The final result stays behind a reveal until the fan has
// reached it in the replay, so exploring never spoils the story.
function CheckpointPicker({ value, onChange, options = checkpoints, legend = 'Choose a moment' }) {
  const selectId = useId();
  return (
    <fieldset className="checkpoint-picker has-select">
      <legend>{legend}</legend>
      {/* Compact screens get one native select so the answer stays near the top. */}
      <label className="sr-only" htmlFor={selectId}>{legend}</label>
      <select id={selectId} className="checkpoint-select" value={value} onChange={e => onChange(e.target.value)}>
        {options.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select>
      <div className="choices">
        {options.map(item => (
          <button key={item.id} type="button" aria-pressed={value === item.id} onClick={() => onChange(item.id)}>{item.label}</button>
        ))}
      </div>
    </fieldset>
  );
}

function SpoilerGuard({ onReveal }) {
  return (
    <div className="spoiler-guard">
      <p><strong>This shows how the match ended.</strong> Finish the replay first, or reveal it now.</p>
      <button type="button" onClick={onReveal}>Reveal the result</button>
    </div>
  );
}

function useCheckpoint(initial, reached) {
  const [id, setId] = useState(initial);
  const [revealed, setRevealed] = useState(false);
  return { id, setId, locked: id === 'result' && !reached.has('result') && !revealed, reveal: () => setRevealed(true) };
}

function ScoreLine({ s }) {
  return (
    <div className="match">
      <strong>BAN {s.runs}/{s.wickets} · {s.overs} overs</strong>
      <span>Target {s.target} · {s.quotaOvers} overs{s.rainRevised ? ' (after rain)' : ''}</span>
      {s.matchOpen && <span>{s.runsNeeded} needed from {s.ballsLeft} balls</span>}
    </div>
  );
}

// ── 02 User Journey ──────────────────────────────────────────────────────

export function UserJourneyPage() {
  return <>
    <PageHeading title="User journey" deck="Australia have finished playing. You’re watching Bangladesh chase Afghanistan’s total. Do you want Bangladesh to score quickly?" />
    <ol className="flow">
      <li>
        <span className="flow-num" aria-hidden="true">01</span>
        <div><strong>Follow Australia</strong>
          <p>In <a href="#replay">Replay</a>, choose Australia under Following. When Bangladesh hit a four, do you cheer or worry? Australia need Bangladesh to win, but a fast enough chase could give Bangladesh the last semifinal place.</p>
        </div>
      </li>
      <li>
        <span className="flow-num" aria-hidden="true">02</span>
        <div><strong>See what the rain changes</strong>
          <p>Choose Next moment. Rain cuts the chase to 19 overs and sets a target of 114. Open the Pulse icon at the top to see why Bangladesh now have less time to overtake Australia on net run rate.</p>
        </div>
      </li>
      <li>
        <span className="flow-num" aria-hidden="true">03</span>
        <div><strong>Watch the score stay at 82/7</strong>
          <p>On ball 72, nobody scores. Bangladesh run out of time to qualify. Pulse alerts Australian fans because any Bangladesh win now sends Australia through. You can cheer the next four.</p>
        </div>
      </li>
      <li>
        <span className="flow-num" aria-hidden="true">04</span>
        <div><strong>Compare the same ball in Fan Views</strong>
          <p>In <a href="#intelligence">Fan Views</a>, Bangladesh fans learn their team can still win the match but can’t reach the semifinal. Afghanistan still need to defend the target, so their fans get no new alert.</p>
        </div>
      </li>
    </ol>
    <section className="shared-facts" aria-label="Pulse controls">
      <p className="event">Reading Pulse</p>
      <p>Red signals a change for your team. Orange marks a scheduled update during Timed replay. Open Pulse to switch off the demo colours, read your update history or mute notifications.</p>
    </section>
    <a className="study-back" href="#ball-71">Replay balls 71 and 72 →</a>
  </>;
}

// ── 03 Qualification Explorer ─────────────────────────────────────────────

function Verdicts({ q, s }) {
  const b = q.bangladesh;
  const qualifyCopy = !b.canQualify ? (q.decided ? `${q.qualifier} took the seat.` : 'Even a winning six now comes too late.')
    : b.needsExtrasOnly ? `Only by reaching ${b.sixTotal} before another legal ball is bowled.`
    : s.balls > b.lastQualifyingBallExactTarget ? `Only with a big final hit, by ball ${b.lastQualifyingBallWithSix}.`
    : `By winning by ball ${b.lastQualifyingBallExactTarget}, or up to ball ${b.lastQualifyingBallWithSix} with a bigger final hit.`;
  return (
    <div className="endings verdicts" aria-live="polite">
      <section>
        <p className="event">Can Bangladesh win the match?</p>
        <h2 className={b.canWinMatch ? 'australia' : 'bangladesh'}>{b.canWinMatch ? 'Yes' : 'No'}</h2>
        <p>{b.canWinMatch ? `${s.runsNeeded} runs needed from ${s.ballsLeft} balls.` : `${s.result.winner} won by ${s.result.margin} ${s.result.unit}.`}</p>
      </section>
      <section>
        <p className="event">Can Bangladesh reach the semifinal?</p>
        <h2 className={b.canQualify ? 'australia' : 'bangladesh'}>{b.canQualify ? 'Yes' : 'No'}</h2>
        <p>{qualifyCopy}</p>
      </section>
    </div>
  );
}

function CutoffTable({ q }) {
  const b = q.bangladesh;
  return (
    <table className="ledger">
      <caption>The last qualifying ball for each winning total</caption>
      <thead><tr><th scope="col">Winning total</th><th scope="col">Last qualifying ball</th><th scope="col">At this moment</th></tr></thead>
      <tbody>
        {b.cutoffsByTotal.map(({ total, lastBall }) => {
          const extra = total - q.target;
          const open = b.canWinMatch && lastBall !== null && lastBall >= q.balls;
          return (
            <tr key={total}>
              <th scope="row">{total} <span className="ledger-note">{extra === 0 ? 'exactly the target' : extra === 5 ? 'a six from one short' : `target + ${extra}`}</span></th>
              <td>{lastBall ? `Ball ${lastBall}` : 'None'}</td>
              <td className={open ? 'australia' : 'bangladesh'}>{q.decided ? '—' : open ? 'Still possible' : 'Gone'}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function RateTable({ title, rows }) {
  return (
    <section>
      <p className="event">{title}</p>
      <table className="ledger ledger-compact">
        <thead><tr><th scope="col">Team</th><th scope="col">Net run rate</th></tr></thead>
        <tbody>{rows.map((row, i) => (
          <tr key={row.team}><th scope="row" className={teamClass(row.team)}>{i === 0 ? '▲ ' : ''}{row.team}</th><td>{fmt(row.nrr)}</td></tr>
        ))}</tbody>
      </table>
    </section>
  );
}

export function QualificationPage({ team, reached }) {
  const cp = useCheckpoint('turn', reached);
  const view = resolveCheckpoint(cp.id);
  const q = qualification(cp.id);
  const s = matchState(cp.id);
  const test = q.boundaryTest;
  return <>
    <PageHeading title="Who can still qualify?" deck="How can Bangladesh win the match and still send Australia through?" />
    <CheckpointPicker value={cp.id} onChange={cp.setId} />
    {cp.locked ? <SpoilerGuard onReveal={cp.reveal} /> : <>
      <div className="spread ball-spread qual-spread">
        <div className="replay">
          <ScoreLine s={s} />
          <Verdicts q={q} s={s} />
          <p className="qual-intro">An Afghanistan win secures the last seat outright. A Bangladesh win leaves all three teams level on points. Then <em>net run rate</em> breaks the tie. Who goes through depends on <em>how many runs</em> Bangladesh finish with and how many balls they use.</p>
          <a className="primary" href="#ball-71">Step through balls 71 and 72 <span aria-hidden="true">→</span></a>
        </div>
        <RouteMap team={team} result={state(view.moment)} winner={view.moment.winner} />
      </div>

      <section className="solution-section">
        <h2>What each team needs</h2>
        <dl className="needs">
          {teams.map(name => (
            <div key={name} className={"needs-row needs-row--" + teamClass(name)}>
              <dt>{name}{name === team ? ' · your team' : ''}</dt>
              <dd>{impact(cp.id, name).interpretation.cheerFor}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="solution-section">
        <h2>The finishing line</h2>
        <p>A winning boundary counts in full. If Bangladesh need one run and hit six, they finish five runs above the target. Those extra runs can extend the qualification deadline.</p>
        <CutoffTable q={q} />
        <p className="ledger-footnote">For each total, a finish on the listed ball puts Bangladesh through. One legal ball later, Australia take the seat.</p>
      </section>

      <section className="solution-section">
        <h2>Net run rate, in plain words</h2>
        <p>Across the group, subtract the runs a team concedes per over from the runs it scores per over. A faster chase lifts that figure. Here’s where the three teams stood before this match.</p>
        <table className="ledger ledger-compact">
          <thead><tr><th scope="col">Team</th><th scope="col">Points</th><th scope="col">Net run rate</th></tr></thead>
          <tbody>{q.standingsBefore.map(row => (
            <tr key={row.team}><th scope="row" className={teamClass(row.team)}>{row.team}</th><td>{row.points}</td><td>{fmt(row.nrr)}</td></tr>
          ))}</tbody>
        </table>
        <p>Compare the same winning total of {test.atCutoff.total} one ball apart. The rankings use unrounded rates, even when the displayed figures look equal.</p>
        <div className="endings rate-compare">
          <RateTable title={`Winning on ball ${test.atCutoff.balls}`} rows={test.atCutoff.order} />
          {test.oneBallLater && <RateTable title={`Winning on ball ${test.oneBallLater.balls}`} rows={test.oneBallLater.order} />}
        </div>
        <details>
          <summary>The rules this page applies</summary>
          <ul className="plain-list">{q.constraints.map(rule => <li key={rule}>{rule}</li>)}</ul>
        </details>
      </section>
    </>}
  </>;
}

// ── 04 Fan Views ───────────────────────────────────────────────────────────

const notifyCopy = (result, kindLabel) => result.notify ? `Tells this fan: ${kindLabel[result.kind] ?? 'update'}.`
  : result.reason === 'irrelevant-to-fan' ? 'Stays quiet: nothing changed for this fan.'
  : 'Stays quiet: nothing meaningful changed.';
const kindLabel = { qualification: 'qualification update', revision: 'revised target', strategy: 'qualification timing', result: 'result' };

export function FanViewsPage({ team, reached }) {
  const cp = useCheckpoint('turn', reached);
  const index = checkpoints.findIndex(item => item.id === cp.id);
  const views = teams.map(name => impact(cp.id, name));
  const facts = views[0].facts;
  const change = index > 0 ? transition(checkpoints[index - 1].id, cp.id) : null;
  const closed = teams.filter(name => !facts.routes[name].open);
  return <>
    <PageHeading title="Three fans, one match" deck="Whether a boundary helps your team depends on who you support and when it happens." />
    <CheckpointPicker value={cp.id} onChange={cp.setId} />
    {cp.locked ? <SpoilerGuard onReveal={cp.reveal} /> : <>
      <section className="shared-facts" aria-label="The facts, identical for every fan">
        <p className="event">Match situation</p>
        <p><strong>Bangladesh {facts.score} after {facts.overs} overs.</strong> Target {facts.target}.{' '}
          {facts.matchOpen ? `${facts.runsNeeded} needed from ${facts.ballsLeft} balls.` : `${facts.result.winner} won by ${facts.result.margin} ${facts.result.unit}.`}{' '}
          {closed.length ? `Route closed: ${closed.join(', ')}.` : 'All three routes are open.'}</p>
        <p>{views[0].interpretation.timing}</p>
      </section>
      <p className="event fan-views-lead">What would a Bangladesh four mean here?</p>
      <div className="fan-views">
        {views.map(view => (
          <section key={view.team} className={"fan-view fan-view--" + teamClass(view.team)} aria-labelledby={`fan-${view.team}`}>
            <h2 id={`fan-${view.team}`}>{view.team}{view.team === team && <span className="fan-you"> · you</span>}</h2>
            <p className="fan-headline">{view.interpretation.headline}</p>
            <p className={'fan-verdict fan-verdict--' + view.interpretation.scoringEvent.verdict}>
              <span>A Bangladesh four now:</span> <strong>{view.interpretation.scoringEvent.label}</strong>
            </p>
            <p className="fan-verdict-reason">{view.interpretation.scoringEvent.reason}</p>
            <dl>
              <dt>Cheer for</dt><dd>{view.interpretation.cheerFor}</dd>
              <dt>Why</dt><dd>{view.interpretation.stakes}</dd>
              {change && <><dt>Pulse</dt><dd>{notifyCopy(change.notifications[view.team], kindLabel)}</dd></>}
            </dl>
          </section>
        ))}
      </div>
      <section className="solution-section">
        <h2>What changed</h2>
        <p>{change ? <>Since <strong>{checkpoints[index - 1].label}</strong>: {change.changes.length ? change.changes.join(' · ') + '.' : 'nothing in the qualification picture changed.'}</> : 'This is the first moment of the replay.'}</p>
        <p>To see how timing changes the answer, compare the fours on balls 58 and 92. Australia need Bangladesh to win both times. Only the first four carries a risk for Australia.</p>
      </section>
    </>}
  </>;
}

// ── 05 Scenario Lab ────────────────────────────────────────────────────────

// The original "Two endings" comparison, reused as the lab's opening study.
export function Endings({ embedded = false }) {
  const [score, setScore] = useState(116);
  const lastBall = cutoff(116, 120, score);
  const Title = embedded ? 'h2' : 'h1';
  return <>
    <div className="study-heading">
      <Title>Two endings</Title>
      <p className="deck">What if Bangladesh wins either way?</p>
    </div>
    <p>Start before the rain. Bangladesh reach the same winning total in both scenarios. What happens if the chase takes one more ball?</p>
    <fieldset><legend>Choose Bangladesh’s winning score</legend>
      <div className="choices">{[116,119,121].map(n => <button key={n} aria-pressed={score === n} onClick={() => setScore(n)}>{n} runs</button>)}</div>
    </fieldset>
    <div className="endings" aria-live="polite">{[lastBall,lastBall + 1].map((balls,i) =>
      <section key={i}><p className="event">{i ? 'One ball later' : 'Fast finish'}</p>
        <p>{score} runs in <strong>{balls} balls</strong></p>
        <h2>{winnerOfBangladeshChase(score,balls,116,120)}</h2><p>takes the semifinal seat</p>
      </section>)}</div>
    <p>That extra ball lowers Bangladesh’s scoring rate just enough for Australia to stay ahead on net run rate.</p>
    {!embedded && <p><a href="#lab">Build your own finish in the Scenario Lab</a></p>}
    <a className="study-back" href="#replay">Back to the replay</a>
  </>;
}

const startOptions = checkpoints.filter(item => counterfactualStarts.includes(item.id));

function defaultsFor(from) {
  const s = matchState(from);
  const q = qualification(from);
  return { target: String(s.target), quota: String(s.quota), runs: String(s.target),
    balls: String(Math.max(s.balls, q.bangladesh.lastQualifyingBallExactTarget)) };
}

function LabField({ name, label, hint, value, onChange, error }) {
  const id = useId();
  const described = [hint && id + '-hint', error && id + '-error'].filter(Boolean).join(' ') || undefined;
  return (
    <div className="lab-field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="number" inputMode="numeric" step="1" value={value} onChange={e => onChange(name, e.target.value)}
        aria-invalid={error ? 'true' : undefined} aria-describedby={described} />
      {hint && <span className="lab-hint" id={id + '-hint'}>{hint}</span>}
      {error && <span className="lab-error" id={id + '-error'}>{error}</span>}
    </div>
  );
}

export function ScenarioLab() {
  const [from, setFrom] = useState('first-four');
  const [winner, setWinner] = useState('Bangladesh');
  const [values, setValues] = useState(() => defaultsFor('first-four'));
  const start = matchState(from);
  // Every visible field must hold a whole number; a blank never silently falls back to a default.
  const toInt = text => (/^\d+$/.test(text.trim()) ? Number(text) : NaN);
  const input = { from, winner, target: toInt(values.target), quota: toInt(values.quota), runs: toInt(values.runs), balls: toInt(values.balls) };
  const outcome = counterfactual(input);
  const errors = Object.fromEntries((outcome.errors ?? []).map(error => [error.field, error.message]));
  const set = (name, value) => setValues(current => ({ ...current, [name]: value }));
  function chooseStart(id) {
    setFrom(id);
    setValues(defaultsFor(id));
  }
  return <>
    <PageHeading title="Scenario lab" deck="Can one extra delivery change who reaches the semifinal?" />
    <p className="hypothetical-banner"><strong>Hypothetical finishes.</strong> Try a different target, winning total or final ball using the same qualification rules as the replay.</p>
    <section className="solution-section lab-study"><Endings embedded /></section>
    <section className="solution-section">
      <h2>Build your own finish</h2>
      <CheckpointPicker legend="Start from" value={from} onChange={chooseStart} options={startOptions} />
      <p className="lab-start">Starting point: Bangladesh {start.runs}/{start.wickets} after {start.overs} overs, chasing {start.target} in {start.quotaOvers} overs.</p>
      <fieldset className="checkpoint-picker">
        <legend>Who wins the match?</legend>
        <div className="choices">{['Bangladesh', 'Afghanistan'].map(name => (
          <button key={name} type="button" aria-pressed={winner === name} onClick={() => setWinner(name)}>{name}</button>
        ))}</div>
      </fieldset>
      <fieldset className="lab-fields">
        <legend className="sr-only">Match details</legend>
        <LabField name="target" label="Target" value={values.target} onChange={set} error={errors.target} />
        <LabField name="quota" label="Legal balls available" hint="120 = 20 overs" value={values.quota} onChange={set} error={errors.quota} />
        {winner === 'Bangladesh' && <>
          <LabField name="runs" label="Winning total" value={values.runs} onChange={set} error={errors.runs} />
          <LabField name="balls" label="Winning ball" hint="Legal balls bowled" value={values.balls} onChange={set} error={errors.balls} />
        </>}
      </fieldset>
      <div className="lab-result" aria-live="polite">
        {outcome.valid ? <>
          <p className="event">Hypothetical result</p>
          <h2 className={teamClass(outcome.qualifier)}>{outcome.qualifier} take the seat</h2>
          <p>{outcome.explanation}</p>
          {outcome.order && <>
            <div className="endings rate-compare">
              <RateTable title={`Net run rate after winning on ball ${outcome.balls}`} rows={outcome.order} />
              <section>
                <p className="event">The margin</p>
                <p>{outcome.lastQualifyingBall ? <>For a total of {outcome.runs}, ball <strong>{outcome.lastQualifyingBall}</strong> is the last that sends Bangladesh through.</> : <>No finish on {outcome.runs} sends Bangladesh through.</>}</p>
                {outcome.oneBallLater && <p>One ball later (ball {outcome.oneBallLater.balls}): <strong>{outcome.oneBallLater.qualifier}</strong> take the seat.</p>}
              </section>
            </div>
          </>}
        </> : <p className="lab-invalid">Adjust the highlighted values to see a result.</p>}
      </div>
    </section>
  </>;
}
