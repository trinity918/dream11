import React, { useState } from 'react';

const fields = [
  ['Viewers', 1000], ['Score updates', 100], ['Meaningful changes', 5],
  ['Active fan groups', 3], ['USD per generation', 0.001]
];

function PulseDiagnostics({metrics, decisions}) {
  return <details className="solution-section">
    <summary>Pulse diagnostics</summary>
    <p>Observed in this page since it opened. Replay restarts clear update history. Counts here continue across those runs.</p>
    <p data-pulse-metrics>
      Delivered {metrics.deliveries} ({metrics.event} event, {metrics.time} scheduled). Suppressed {metrics.suppressed}.<br />
      Endpoint requests {metrics.requests}. OpenAI attempts {metrics.attempts}, completions {metrics.completions}, verified replies {metrics.enriched}.<br />
      Cache hits {metrics.cacheHits}, joined requests {metrics.joined}, fallbacks {metrics.fallbacks}, stale replies {metrics.stale}.
    </p>
    <p>The server cache and shared requests are local to one running instance. A verified reply can arrive after its match view has changed.</p>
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
    </ol> : <p>No decisions recorded yet.</p>}
  </details>;
}

export function Solution({metrics, decisions}) {
  const [values, setValues] = useState(fields.map(([,initial]) => String(initial)));
  const [viewers, updates, changes, groups, price] = values.map(Number);
  const valid = values.every((v,i) => v.trim() && Number.isFinite(+v) && +v >= 0 &&
    (i === 4 || Number.isSafeInteger(+v))) && changes <= updates && groups <= viewers;
  const costs = [viewers * updates, groups * changes];
  return <>
    <div className="study-heading">
      <h1>The Solution</h1>
      <p className="deck">A score tells you what happened. A fan wants to know who it helps.</p>
    </div>
    <section className="solution-section"><h2>From ball to explanation</h2>
      <p>Each recorded checkpoint supplies the score, legal balls and target. The rules engine compares potential finishes against the group standings using unrounded net run rates. It returns the open qualification routes.</p>
      <p>Comparing consecutive states picks out changes in meaning. In the rewind, the score stays on 82 across balls 71 and 72. One more ball closes Bangladesh’s last qualifying finish while the match stays open.</p>
      <p><a href="#ball-71">Inspect the one-ball rewind</a></p>
    </section>
    <section className="solution-section"><h2>Inside the inference harness</h2>
      <p>The explanation pipeline gives the model a bounded context: one checkpoint, the selected team and evidence available at that point. Switching teams changes the cheering advice. The underlying standings calculation stays shared.</p>
      <p>For the replay, an offline model drafts short explanations. A separate evaluation call checks accuracy, cheering advice, spoilers and clarity. Accepted drafts are bundled with the app. Other moments use rule-based copy.</p>
      <p>For typed questions, the server reconstructs the evidence from the checkpoint ID. The model selects a question label. The interface accepts only known labels and displays their evidence. Local matching handles unavailable services.</p>
      <p>For Pulse, the in-app policy decides whether a change or simulated clock tick matters to the fan. The programme delivers verified match facts immediately. For a compound revision, OpenAI can select an extra checkpoint-specific fact to explain the effect. Verified detail appears in Match updates.</p>
    </section>
    <section className="solution-section"><h2>Test the alternative</h2>
      <p>Counterfactual reasoning changes one input and compares the outcomes. Before rain, try a winning score of 116. Ball 73 gives Bangladesh the seat. Ball 74 gives Australia the seat.</p>
      <p><a href="#endings">Compare both endings</a></p>
      <p>Boundary tests check the last qualifying ball, the following ball and the revised target. Browser checks exercise the replay, focus order, reduced motion and narrow layouts. Evaluation records preserve the model’s verdicts for inspection.</p>
    </section>
    <section className="solution-section"><h2>Production proposal</h2>
      <p>Generate a shared update when a target, qualification route or match outcome changes. Cache it for fans sharing a team, language and match state. Include the rules and wording versions in the cache key. Keep live scores separate so a cached explanation cannot carry a stale score.</p>
      <p>The calculator models shared commentary only. Each active group receives one generation per meaningful change. Inputs are illustrative assumptions. Free-text questions, cache operations and retries are excluded.</p>
      <fieldset className="cost-fields"><legend>Compare generation costs</legend>
        {fields.map(([label],i) => <label key={label}>{label}<input type="number" min="0" step={i === 4 ? 'any' : '1'}
          value={values[i]} onChange={e => setValues(values.map((v,j) => j === i ? e.target.value : v))} /></label>)}
      </fieldset>
      <div className="cost-results" aria-live="polite">{valid ? <div className="endings">{costs.map((calls,i) =>
        <section key={i}><strong>{i ? 'Shared by group' : 'Per viewer'}</strong>
          <p>{i ? 'Groups × changes' : 'Viewers × updates'}</p><p>{calls.toLocaleString()} calls</p>
          <p>{(calls * price).toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:6})}</p>
        </section>)}</div> : <p>Enter valid counts. Changes must fit within updates and groups within viewers.</p>}</div>
    </section>
    {metrics && <PulseDiagnostics metrics={metrics} decisions={decisions} />}
    <a className="study-back" href="#replay">Back to the replay</a>
  </>;
}
