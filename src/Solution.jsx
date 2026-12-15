import React, { useState } from 'react';
import { explanationPlan, matchState, qualification, resolveCheckpoint, teams } from './intelligence.mjs';
import { decideNotification } from './notification-policy.mjs';

// Intelligence Architecture (#architecture, legacy #solution).
// Every number on this page is either measured in this browser tab, fetched
// from a running FastAPI process, or explicitly labelled as an estimate.

const fields = [
  ['Viewers', 1000], ['Score updates', 100], ['Meaningful changes', 5],
  ['Active fan groups', 3], ['USD per generation', 0.001]
];

const fastapiUrl = (import.meta.env?.VITE_FASTAPI_URL || 'http://127.0.0.1:8000').replace(/\/$/, '');

const flow = [
  ['Recorded event stream', 'src/event-stream.mjs', 'Reads the recorded deliveries, rain revision and result in order. A repeated or out-of-order record leaves the score intact.'],
  ['Match state engine', 'intelligence.mjs · matchState', 'Tracks the score, wickets, legal balls and target using the match record up to this moment.'],
  ['Qualification engine', 'replay.mjs · state, cutoff, tiebreak', 'Applies the tournament rules and compares unrounded net run rates to find the last qualifying ball for each winning total.'],
  ['Semantic change detector', 'notification-policy.mjs · semanticChanges', 'Compares the possibilities before and after each event. A single can leave every route open. A scoreless ball can close one.'],
  ['Fan impact engine', 'intelligence.mjs · impact', 'Finds the finishes that would send your team through. For Australia, the question is whether every Bangladesh win helps or only a slower one.'],
  ['Notification policy', 'notification-policy.mjs · decideNotification', 'Decides who needs an update and when. A qualification change can override the 60-second cooldown. The replay clock also schedules briefings and reminders.'],
  ['Context builder', 'proactive.mjs · buildModelContext, server/explain.mjs', 'Gives the model the fan’s team and the verified facts available at that point in the match.'],
  ['Inference harness', 'server/insight-harness.mjs, server/explain.mjs', 'Reuses verified answers where possible. When it asks the model to select evidence, it checks the selection against the permitted facts.'],
  ['Personalised response', 'Pulse · Ask · pages · APIs', 'Explains what changed, how it affects your team and which outcome to watch for next.'],
];

const examples = [
  {id: 'rain', label: 'Rain revision'},
  {id: 'ball-71', label: 'Ball 71'},
  {id: 'turn', label: 'Ball 72'}
];

function ArchitectureDiagram() {
  const [checkpoint, setCheckpoint] = useState('turn');
  const {frame} = resolveCheckpoint(checkpoint);
  const previous = frame.previous.match;
  const match = matchState(checkpoint);
  const route = qualification(checkpoint).bangladesh;
  const decisions = ['Bangladesh', 'Australia', 'Afghanistan'].map(team => ({
    team, ...decideNotification(frame, team)
  }));
  const {changes} = decisions[0];
  const revision = changes.includes('target-revised');
  const closure = changes.includes('route-closed:Bangladesh');
  const deadline = route.lastQualifyingBallWithSix;
  const explanations = {
    Bangladesh: closure ? 'A match win is still possible. The semifinal is out of reach.'
      : revision ? `The last qualifying finish moves up to ball ${deadline}.` : 'They need extras and a winning six without another legal ball.',
    Australia: closure ? 'Any Bangladesh win now sends Australia through.'
      : revision ? 'Bangladesh have less time to overtake Australia.' : 'A fast enough Bangladesh win could still knock Australia out.',
    Afghanistan: revision ? `Defend the revised target of ${match.target} in ${match.quotaOvers} overs.`
      : 'The task is the same. Defend the target to qualify.'
  };
  const assisted = decisions.filter(item => item.route === 'openai').map(item => item.team);
  return <section className="solution-section architecture-map" aria-labelledby="flow-title">
    <div className="map-heading">
      <h2 id="flow-title">From ball to explanation</h2>
      <div className="choices" role="group" aria-label="Trace a recorded event">
        {examples.map(({id, label}) => <button type="button" key={id}
          aria-pressed={id === checkpoint} onClick={() => setCheckpoint(id)}>{label}</button>)}
      </div>
    </div>
    <figure className="inference-map" aria-labelledby="flow-title" aria-live="polite" aria-atomic="true">
      <ol className="map-process">
        <li>
          <svg className="map-symbol" viewBox="0 0 64 64" aria-hidden="true">
            <g transform="rotate(35 32 32)">
              <circle cx="32" cy="32" r="25" fill="var(--ban)" stroke="var(--ink)" strokeWidth="2" />
              <path d="M32 7v50 M28 8v48 M36 8v48" stroke="var(--paper)" strokeWidth="1.5" strokeDasharray="3 2" />
              <path d="M16 26q1-7 7-10" fill="none" stroke="var(--paper)" strokeWidth="2" strokeLinecap="round" />
            </g>
          </svg>
          <div><strong>Event stream</strong>
            <span>{revision ? `Target ${previous.target} → ${match.target}` : match.event}</span></div>
        </li>
        <li>
          <span className="map-score" aria-hidden="true">{match.runs}/{match.wickets}</span>
          <div><strong>Match state</strong>
            <span><span className="sr-only">{match.runs} for {match.wickets}. </span>{match.runsNeeded} needed from {match.ballsLeft} balls</span></div>
        </li>
        <li>
          <svg className="map-symbol" viewBox="0 0 64 64" aria-hidden="true">
            <g stroke="var(--ink)" strokeWidth="2" fill="#d3ac6c" strokeLinejoin="round">
              <path d="M15 14h6v41h-6zM29 14h6v41h-6zM43 14h6v41h-6z" />
              <path d="M16 9h15v5H16zM33 9h15v5H33z" />
              <path d="M8 55h48M12 59h40" />
            </g>
          </svg>
          <div><strong>Qualification rules</strong>
            <span>Latest finish · {route.sixTotal} by ball {deadline} with a six</span></div>
        </li>
      </ol>
      <div className="map-verdict">
        <strong>Change detector</strong>
        <span>{revision ? 'Rain shortens the chase and moves the qualification deadline.'
          : closure ? `Still ${match.runs}/${match.wickets}, but Bangladesh’s last qualifying ball has passed.`
          : 'The score changes. All three teams can still qualify.'}</span>
      </div>
      <div className="map-policy">Fan impact &amp; notification policy</div>
      <svg className="map-fork" aria-hidden="true" viewBox="0 0 600 48" preserveAspectRatio="none">
        <path className="bangladesh" d="M300 0V3 Q300 15 280 15H120Q100 15 100 32V48" />
        <path className="australia" d="M300 0V48" />
        <path className="afghanistan" d="M300 0V3 Q300 15 320 15H480Q500 15 500 32V48" />
      </svg>
      <ul className="map-fans">
        {decisions.map(({team, candidate}) => <li key={team} className={team.toLowerCase()}>
          <strong>{team}</strong>
          <span className="map-action">{candidate ? 'Notify' : 'No alert'}</span>
          <span className="map-impact">{explanations[team]}</span>
        </li>)}
      </ul>
      <figcaption>
        <strong>Inference path</strong>
        {assisted.length ? <span>Rules → instant update. For {assisted.join(' and ')}, OpenAI can select extra evidence on a cache miss. The app validates it before adding it to history.</span>
          : <span>{changes.length ? 'Rules → immediate Pulse update for affected fans. No model call needed.'
            : 'Score update → reuse the current explanation. No model call needed.'}</span>}
      </figcaption>
    </figure>
    <details className="map-details">
      <summary>Explore the nine components</summary>
      <ol className="flow">
        {flow.map(([title, module, text], i) => <li key={title}>
          <span className="flow-num" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
          <div><strong>{title}</strong><span className="flow-module">{module}</span><p>{text}</p></div>
        </li>)}
      </ol>
      <p>After ball 71, extras and a winning six on a no-ball could still put Bangladesh through. <a href="#ball-71">Replay the deciding ball</a></p>
    </details>
  </section>;
}

function PulseDiagnostics({metrics, decisions}) {
  return <details className="solution-section">
    <summary>Pulse diagnostics</summary>
    <p>These counts cover this browser tab. Restarting the replay clears the update history and keeps the running totals.</p>
    <p data-pulse-metrics>
      Delivered {metrics.deliveries} ({metrics.event} event, {metrics.time} scheduled). Suppressed {metrics.suppressed}.<br />
      Endpoint requests {metrics.requests}. OpenAI attempts {metrics.attempts}, completions {metrics.completions}, verified replies {metrics.enriched}.<br />
      Cache hits {metrics.cacheHits}, joined requests {metrics.joined}, fallbacks {metrics.fallbacks}, stale replies {metrics.stale}.
    </p>
    <p>The server cache and shared requests are local to one running instance. A verified reply that arrives after the fan has switched team, moved on or restarted is counted as stale and discarded.</p>
    {decisions.length ? <ol aria-label="Recent Pulse decisions">
      {decisions.map((row, index) => <li key={index}>
        <p>{row.frame} · {row.team} · {row.reason} · {row.route}
          {row.at !== undefined && ` · ${row.at}s simulated`}
          {row.type && ` · ${row.type}`}
          {row.changes?.length > 0 && ` · ${row.changes.join(', ')}`}
          {row.cache && ` · cache ${row.cache}`}
          {row.latencyMs !== undefined && ` · ${row.latencyMs} ms inference`}
          {row.stale && ' · reply discarded after navigation'}
        </p>
      </li>)}
    </ol> : <p>No decisions recorded yet. Play the replay to generate some.</p>}
  </details>;
}

const backendRows = [
  ['Endpoint requests', m => Object.values(m.process.endpointRequests).reduce((a, b) => a + b, 0)],
  ['Inference provider', m => m.inference.provider],
  ['LLM attempts', m => m.inference.llmAttempts],
  ['LLM completions', m => m.inference.llmCompletions],
  ['Mock selections', m => m.inference.mockSelections],
  ['Verified answers', m => m.inference.verified],
  ['Cache hits', m => m.inference.cacheHits],
  ['Coalesced requests', m => m.inference.coalesced],
  ['Deterministic fallbacks', m => m.inference.fallbacks],
  ['Rejected model output', m => m.inference.invalidModelOutput],
  ['Notification decisions: alert / quiet', m => `${m.policy.delivered} / ${m.policy.suppressed}`],
];

function FastApiPanel() {
  const [status, setStatus] = useState({state: 'idle'});
  async function check() {
    if (status.state === 'checking') return;
    setStatus({state: 'checking'});
    try {
      const health = await fetch(`${fastapiUrl}/health`, {signal: AbortSignal.timeout(2500)});
      if (!health.ok) throw new Error(`HTTP ${health.status}`);
      const metrics = await (await fetch(`${fastapiUrl}/metrics`, {signal: AbortSignal.timeout(2500)})).json();
      const body = await health.json();
      if (!metrics?.process?.endpointRequests || !metrics.inference || !metrics.policy || body?.status !== 'ok') {
        throw Object.assign(new Error('unexpected'), {name: 'UnexpectedResponse'});
      }
      setStatus({state: 'up', health: body, metrics});
    } catch (error) {
      setStatus({state: 'down', reason: error.name === 'TimeoutError' ? 'timed out'
        : error.name === 'UnexpectedResponse' ? 'answering, but not with this programme’s API' : 'not reachable from this browser'});
    }
  }
  return <section className="solution-section" aria-labelledby="fastapi-title">
    <h2 id="fastapi-title">The standalone service</h2>
    <p>The optional FastAPI service accepts questions about the replay. A Node worker uses the same qualification rules as the website, so both give the same answer for a given finish.</p>
    <p>When the service is running, its API documentation is available at <strong>{fastapiUrl}/docs</strong>.</p>
    <button type="button" className="check-service" onClick={check} aria-disabled={status.state === 'checking' || undefined}>
      {status.state === 'checking' ? 'Checking…' : 'Check the service'}
    </button>
    <div aria-live="polite" className="service-status">
      {status.state === 'down' && <p>The service is {status.reason}. Start it with <strong>uvicorn app:app --port 8000</strong> inside <strong>backend/</strong>, or set VITE_FASTAPI_URL.</p>}
      {status.state === 'up' && <>
        <p><a href={`${fastapiUrl}/docs`} target="_blank" rel="noreferrer">Open the Swagger documentation ↗</a></p>
        <p><strong>Running.</strong> Backend process metrics, counted by one FastAPI process since it started ({status.health.uptimeSeconds}s ago). Worker {status.health.worker}.</p>
        <table className="ledger ledger-compact">
          <tbody>{backendRows.map(([label, read]) => <tr key={label}><th scope="row">{label}</th><td>{String(read(status.metrics) ?? '—')}</td></tr>)}</tbody>
        </table>
      </>}
    </div>
  </section>;
}

// Generate vs reuse, computed by the live notification policy over the recorded match.
function ExplanationPlan() {
  const [team, setTeam] = useState('Australia');
  const plan = explanationPlan(team);
  const fresh = plan.rows.filter(row => row.action === 'generate');
  return <section className="solution-section" aria-labelledby="plan-title">
    <h2 id="plan-title">Explain only when the meaning changes</h2>
    <p>The single on ball 71 changes the score. The dot ball that follows changes who can qualify. Choose a fan group to see which events call for a fresh explanation and which only need updated figures.</p>
    <fieldset className="checkpoint-picker"><legend>Fan group</legend>
      <div className="choices">{teams.map(name => <button key={name} type="button" aria-pressed={team === name} onClick={() => setTeam(name)}>{name}</button>)}</div>
    </fieldset>
    <p className="plan-summary" aria-live="polite"><strong>Of {plan.events} recorded match events, {plan.generate} call for a new explanation for {team} fans.</strong> The other {plan.reuse} keep the same interpretation. {plan.modelCalls ? `The model can add context to ${plan.modelCalls} of these updates.` : 'The match rules supply every explanation for this group.'}</p>
    <ol className="plan-strip" aria-hidden="true">
      {plan.rows.map(row => <li key={row.id} className={'plan-cell plan-cell--' + row.action} title={`${row.label} · ${row.score} · ${row.action === 'generate' ? 'new explanation' : 'reuse'}`} />)}
    </ol>
    <p className="plan-key"><span className="plan-cell plan-cell--generate" aria-hidden="true" /> New explanation <span className="plan-cell plan-cell--reuse" aria-hidden="true" /> Same meaning, numbers updated</p>
    <table className="ledger ledger-compact">
      <caption>Where {team} fans get a new explanation</caption>
      <thead><tr><th scope="col">Event</th><th scope="col">Score</th><th scope="col">What changed</th></tr></thead>
      <tbody>{fresh.map(row => <tr key={row.id}><th scope="row">{row.label}</th><td>{row.score}</td>
        <td>{kindCopy[row.kind] ?? row.kind}{row.route === 'openai' ? ' (optional model assistance)' : ''}</td></tr>)}</tbody>
    </table>
    <p>Fans following the same team at the same moment can share an explanation. The number of actual model requests depends on the server configuration and cache.</p>
  </section>;
}
const kindCopy = {revision: 'Target revised by rain', qualification: 'A qualification route opened or closed', strategy: 'The finishing strategy changed', result: 'Result confirmed'};

export function Solution({metrics, decisions}) {
  const [values, setValues] = useState(fields.map(([,initial]) => String(initial)));
  const [viewers, updates, changes, groups, price] = values.map(Number);
  const valid = values.every((v,i) => v.trim() && Number.isFinite(+v) && +v >= 0 &&
    (i === 4 || Number.isSafeInteger(+v))) && changes <= updates && groups <= viewers;
  const costs = [viewers * updates, groups * changes];
  return <>
    <div className="study-heading">
      <h1>Intelligence architecture</h1>
      <p className="deck">How One Seat Left infers what a sporting event means for the team you follow.</p>
    </div>
    <ArchitectureDiagram />
    <section className="solution-section" aria-labelledby="problem-title">
      <h2 id="problem-title">Why a four can be hard to interpret</h2>
      <p>Australia have finished their group matches. Their fans see <strong>Bangladesh +4</strong> and face a dilemma. They need Bangladesh to beat Afghanistan, but a fast enough chase could knock Australia out. <em>Should they cheer?</em></p>
      <table className="ledger ledger-compact">
        <thead><tr><th scope="col">Layer</th><th scope="col">Ball 58 · First four</th><th scope="col">Ball 92 · Second four</th></tr></thead>
        <tbody>
          <tr><th scope="row">Event</th><td>Mahmudullah’s four takes Bangladesh to 77/5.</td><td>Litton’s four takes Bangladesh to 98/8.</td></tr>
          <tr><th scope="row">Context</th><td>Bangladesh can still qualify on net run rate.</td><td>Bangladesh can still win the match, but their qualification deadline has passed.</td></tr>
          <tr><th scope="row">Implication</th><td>Australia need Bangladesh to win slowly enough to stay behind them.</td><td>Australia can cheer every run. Any Bangladesh win sends Australia through.</td></tr>
        </tbody>
      </table>
      <p>This is <strong>contextual inference</strong>. To resolve the ambiguity, One Seat Left combines <em>what just happened</em> with the score, the tournament rules and <em>which team you support</em>. It works out which finishes still put your team through.</p>
    </section>
    <p>The qualification engine calculates those outcomes. When an explanation needs more context, a language model can select supporting evidence from the verified match record.</p>

    <section className="solution-section">
      <h2>Inside the inference harness</h2>
      <p><strong>What the model can add.</strong> Rain lowered the target from 116 to 114, yet Bangladesh’s last possible qualifying finish moved six balls earlier. The engine calculated both deadlines. OpenAI can select that comparison to explain why the lower target made qualification harder.</p>
      <p><strong>How answers stay grounded.</strong> For a question, the server reconstructs the match at the selected moment and checks the model’s choice against the available answers. If the choice is invalid or the model is unavailable, the app uses the match facts directly.</p>
      <p><strong>What gets reused.</strong> One server instance can share identical requests already in progress and cache verified results for 15 minutes. A late Pulse reply is discarded if you switch teams, move on or restart.</p>
      <p><strong>How to read the counts.</strong> Pulse diagnostics show requests and replies observed in this tab. The optional service reports simulated selections separately from live model calls.</p>
    </section>

    <section className="solution-section">
      <h2>What if the chase took one more ball?</h2>
      <p>Before the rain, Bangladesh could qualify by reaching 116 on ball 73. Reaching the same total on ball 74 would put Australia through. <a href="#lab">Try it in the Scenario Lab</a></p>
      <p>This is counterfactual reasoning. Hold the score fixed, change the finishing ball and apply the same rules again. The comparison shows exactly when the extra delivery costs Bangladesh the seat.</p>
    </section>

    <ExplanationPlan />
    {metrics && <PulseDiagnostics metrics={metrics} decisions={decisions} />}
    <FastApiPanel />

    <section className="solution-section">
      <h2>How Dream11 could measure it</h2>
      <p><strong>Would fans follow more matches if they understood what was at stake?</strong> Dream11 could show one group a scorecard and another the same scorecard with an explanation tailored to their team. After a key delivery, ask both groups who benefited and why.</p>
      <table className="ledger">
        <thead><tr><th scope="col">Metric</th><th scope="col">Question it answers</th><th scope="col">In this prototype</th></tr></thead>
        <tbody>
          <tr><th scope="row">Fan comprehension</th><td>After a key ball, can fans say whether it helped their team?</td><td>Not measured (needs users)</td></tr>
          <tr><th scope="row">Feature adoption</th><td>Do fans open Pulse, ask questions, switch perspective?</td><td>Not measured (needs users)</td></tr>
          <tr><th scope="row">Session length and return rate</th><td>Do fans follow matches their team is not playing in, and come back?</td><td>Not measured (needs users)</td></tr>
          <tr><th scope="row">Factual accuracy</th><td>Do explanations agree with the tournament rules?</td><td>Tests check qualification deadlines and reject unsupported model choices.</td></tr>
          <tr><th scope="row">Cost per session</th><td>How much does each fan’s session cost?</td><td>The calculator estimates generation costs. Actual session costs require usage and billing data.</td></tr>
        </tbody>
      </table>
    </section>

    <section className="solution-section">
      <h2>How shared explanations could scale</h2>
      <p>A live service could share one explanation across fans following the same team in the same language at the same moment. The same approach could explain how a rival’s goal affects a league title race or how a driver’s finish changes the championship standings.</p>
      <p><strong>Estimate, not a measurement.</strong> The calculator models shared commentary only: each active fan group receives one generation per meaningful change. All inputs are illustrative assumptions you can edit. Free-text questions, cache operations and retries are excluded.</p>
      <fieldset className="cost-fields"><legend>Compare generation costs</legend>
        {fields.map(([label],i) => <label key={label}>{label}<input type="number" min="0" step={i === 4 ? 'any' : '1'}
          value={values[i]} onChange={e => setValues(values.map((v,j) => j === i ? e.target.value : v))} /></label>)}
      </fieldset>
      <div className="cost-results" aria-live="polite">{valid ? <div className="endings">{costs.map((calls,i) =>
        <section key={i}><strong>{i ? 'Shared by group' : 'Per viewer'}</strong>
          <p>{i ? 'Groups × changes' : 'Viewers × updates'}</p><p>{calls.toLocaleString()} calls</p>
          <p>{(calls * price).toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:6})} estimated</p>
        </section>)}</div> : <p>Enter valid counts. Changes must fit within updates and groups within viewers.</p>}</div>
    </section>
    <a className="study-back" href="#replay">Back to the replay</a>
  </>;
}
