import React, {useState} from 'react';

// The ten processing stages in order.
// Each gets a label, a data-extraction function (props → {input, decision, output}),
// and an optional "active" function that highlights it on the current frame.
const STAGES = [
  {
    id: 'json',
    label: 'JSON Injection',
    desc: 'Historical match data loaded into the event stream',
    getData({frame}) {
      const {event} = frame;
      const input = `Event ID: ${event.id} · kind: ${event.kind} · provenance: ${event.provenance ?? '—'}`;
      const decision = `Sequence ${event.sequence ?? '—'} · at ${frame.stream.at}s simulated`;
      const output = frame.reason === 'accepted' ? 'Accepted into stream' : `Rejected: ${frame.reason}`;
      return {input, decision, output};
    },
    isActive: () => true,
  },
  {
    id: 'stream',
    label: 'Event Stream',
    desc: 'Validates envelope order and deduplication',
    getData({frame}) {
      const input = `Sequence ${frame.event.sequence ?? '—'} · seen: ${Object.keys(frame.stream.seen ?? {}).length} events`;
      const decision = frame.reason === 'accepted' ? 'Valid envelope, in-order' : frame.reason;
      const output = frame.reason === 'accepted'
        ? `Stream position ${frame.position} · ${frame.stream.match ? 'match in progress' : 'pre-match'}`
        : 'Discarded — stream unchanged';
      return {input, decision, output};
    },
    isActive: ({frame}) => frame.reason === 'accepted',
  },
  {
    id: 'match-state',
    label: 'Match State',
    desc: 'Derives runs, wickets, balls from accepted deliveries',
    getData({frame}) {
      const m = frame.stream.match;
      if (!m) return {input: 'No match yet', decision: 'Awaiting seed', output: 'Pre-match'};
      const input = `${m.runs}/${m.wickets} · ${m.balls} balls · target ${m.target} · quota ${m.quota / 6} overs`;
      const decision = frame.event.kind === 'delivery'
        ? `+${frame.event.runs} runs · ${frame.event.wickets ? '1 wicket' : 'no wicket'}${frame.event.extra ? ' · extra' : ''}`
        : frame.event.kind === 'revision' ? `Target revised → ${m.target} in ${m.quota / 6} overs`
        : frame.event.kind === 'result' ? `${m.winner} win by ${m.margin}` : frame.event.kind;
      const output = m.winner ? `${m.winner} won` : `${m.target - m.runs} to win · ${m.quota - m.balls} balls left`;
      return {input, decision, output};
    },
    isActive: ({frame}) => frame.reason === 'accepted' && !!frame.stream.match,
  },
  {
    id: 'qual-rules',
    label: 'Qualification Rules',
    desc: 'Computes NRR tiebreaker and open routes for all three teams',
    getData({current}) {
      const r = current.rules;
      if (!r) return {input: 'No match', decision: 'All routes open', output: 'Pre-match'};
      const routes = ['Australia','Bangladesh','Afghanistan'].filter(t => r.open[t]).join(', ') || 'None';
      const input = `bangladeshOpen: ${r.bangladeshOpen} · qualifier: ${r.qualifier ?? 'TBD'}`;
      const decision = `ordinaryCutoff: ball ${r.ordinaryCutoff} · boundaryCutoff: ball ${r.boundaryCutoff}`;
      const output = `Open routes: ${routes} · matchOpen: ${r.matchOpen}`;
      return {input, decision, output};
    },
    isActive: ({current}) => !!current.rules,
  },
  {
    id: 'semantic',
    label: 'Semantic Detector',
    desc: 'Identifies meaningful state changes between consecutive frames',
    getData({current}) {
      const changes = current.decision?.changes ?? [];
      const input = `${changes.length} semantic change${changes.length !== 1 ? 's' : ''} detected`;
      const decision = changes.length ? changes.join(' · ') : 'No change in qualification state';
      const output = changes.length ? `Triggers eligibility check` : 'Suppressed — no semantic change';
      return {input, decision, output};
    },
    isActive: ({current}) => (current.decision?.changes?.length ?? 0) > 0,
  },
  {
    id: 'fan-impact',
    label: 'Fan Impact',
    desc: 'Maps qualification changes to per-fan outcomes',
    getData({current}) {
      const {decision, team} = current;
      const changes = decision?.changes ?? [];
      const relevant = changes.filter(c =>
        c === 'match-decided' || c.includes(team) || c === 'target-revised' || c === 'strategy-changed'
      );
      const input = `Team: ${team} · ${changes.length} semantic change${changes.length !== 1 ? 's' : ''}`;
      const decision2 = relevant.length ? relevant.join(' · ') : 'No changes affect ' + team;
      const output = decision?.candidate ? `Eligible: ${decision.candidate.kind} (priority ${decision.candidate.priority})` : `Not eligible: ${decision?.reason ?? 'no candidate'}`;
      return {input, decision: decision2, output};
    },
    isActive: ({current}) => !!current.decision?.candidate,
  },
  {
    id: 'policy',
    label: 'Notification Policy',
    desc: 'Applies cooldown, deduplication and priority rules',
    getData({current}) {
      const d = current.decision;
      const input = `Candidate: ${d?.candidate?.kind ?? 'none'} · trigger: ${d?.candidate?.trigger ?? '—'}`;
      const decision2 = d?.reason ?? '—';
      const output = d?.candidate
        ? `Delivered · route: ${d.route} · key: ${d.candidate.key}`
        : `Suppressed · reason: ${d?.reason ?? '—'}`;
      return {input, decision: decision2, output};
    },
    isActive: ({current}) => current.decision?.reason === 'delivered',
  },
  {
    id: 'context',
    label: 'Context Builder',
    desc: 'Assembles grounded evidence from checkpoint facts',
    getData({current}) {
      const d = current.decision;
      if (!d?.candidate || d.route !== 'openai') {
        return {
          input: 'No OpenAI candidate',
          decision: d?.route === 'deterministic' ? 'Deterministic copy selected' : 'Not triggered',
          output: 'Deterministic fallback'
        };
      }
      const input = `Frame: ${current.active?.frameId ?? '—'} · team: ${current.team}`;
      const decision2 = `explain: ${d.candidate.kind} · watch: chase`;
      const output = 'Context sent to inference harness';
      return {input, decision: decision2, output};
    },
    isActive: ({current}) => current.decision?.route === 'openai' && !!current.active,
  },
  {
    id: 'inference',
    label: 'Bounded AI Inference',
    desc: 'OpenAI selects evidence ordering; grounded output verified locally',
    getData({current}) {
      const d = current.decision;
      const r = current.active ? current.results?.[current.active.id] : null;
      if (!d?.candidate || d.route !== 'openai') {
        return {
          input: 'Route: deterministic',
          decision: 'No model call',
          output: `Avoided: ${current.metrics?.avoided ?? 0} total`
        };
      }
      if (!r) {
        return {
          input: 'Awaiting inference…',
          decision: 'Request in flight',
          output: `Calls: ${current.metrics?.calls ?? 0} · Hits: ${current.metrics?.hits ?? 0}`
        };
      }
      const input = `Outcome: ${r.outcome} · cache: ${r.cache ?? '—'} · latency: ${r.latencyMs ?? '—'}ms`;
      const decision2 = r.outcome === 'verified'
        ? `Fact added: ${r.addedFact ?? r.enriched?.addedFact ?? '—'}`
        : `Fallback reason: ${r.reason ?? '—'}`;
      const output = r.detail ? `Detail injected: ${r.detail.substring(0, 80)}` : 'Deterministic copy used';
      return {input, decision: decision2, output};
    },
    isActive: ({current}) => {
      if (!current.active) return false;
      const r = current.results?.[current.active.id];
      return r?.outcome === 'verified';
    },
  },
  {
    id: 'pulse',
    label: 'Pulse',
    desc: 'Surfaces the notification to the fan with correct state colour',
    getData({current}) {
      const {active, enabled, team, metrics} = current;
      const state = !enabled ? 'muted'
        : active?.trigger === 'event' ? 'alert'
        : active?.trigger === 'time'  ? 'scheduled'
        : 'monitoring';
      const input = `State: ${state} · enabled: ${enabled} · team: ${team}`;
      const decision2 = active
        ? `Trigger: ${active.trigger} · kind: ${active.kind} · label: ${active.label}`
        : 'No active notification';
      const output = `Delivered: ${metrics?.delivered ?? 0} · Suppressed: ${metrics?.events - metrics?.delivered ?? 0} · Stale: ${metrics?.stale ?? 0}`;
      return {input, decision: decision2, output};
    },
    isActive: ({current}) => !!current.active,
  },
];

function TraceNode({stage, props, expanded, onToggle}) {
  const data = stage.getData(props);
  const active = stage.isActive(props);
  return (
    <div
      className={`trace-node${active ? ' trace-node--active' : ''}${expanded ? ' trace-node--open' : ''}`}
      data-stage={stage.id}
    >
      <button
        type="button"
        className="trace-node-header"
        onClick={onToggle}
        aria-expanded={expanded}
      >
        <span className="trace-node-status" aria-hidden="true" />
        <span className="trace-node-label">{stage.label}</span>
        <span className="trace-node-out">{data.output}</span>
        <span className="trace-node-chevron" aria-hidden="true">▸</span>
      </button>
      {expanded && (
        <div className="trace-detail">
          <p className="trace-detail-desc">{stage.desc}</p>
          <dl>
            <dt>Input</dt><dd>{data.input}</dd>
            <dt>Decision</dt><dd>{data.decision}</dd>
            <dt>Output</dt><dd>{data.output}</dd>
          </dl>
        </div>
      )}
    </div>
  );
}

export function LiveArchitecture(props) {
  const {current, frame} = props;
  const {metrics} = current;
  const [expanded, setExpanded] = useState(null);

  function toggle(id) {
    setExpanded(prev => prev === id ? null : id);
  }

  return (
    <section className="live-architecture" aria-label="Intelligence engine pipeline">
      <h2 className="live-arch-title">Intelligence engine</h2>

      {/* Live metrics summary */}
      <div className="live-metrics" aria-label="Pipeline metrics">
        <div className="live-metrics-row">
          <span className="live-metrics-item" title="Total events processed">
            <strong>{metrics?.events ?? 0}</strong> events
          </span>
          <span className="live-metrics-item" title="Notifications delivered">
            <strong>{metrics?.delivered ?? 0}</strong> delivered
          </span>
          <span className="live-metrics-item" title="OpenAI inference calls made">
            <strong>{metrics?.calls ?? 0}</strong> AI calls
          </span>
          <span className="live-metrics-item" title="Cache hits — no new call needed">
            <strong>{metrics?.hits ?? 0}</strong> cache hits
          </span>
          <span className="live-metrics-item" title="Calls avoided by deterministic route">
            <strong>{metrics?.avoided ?? 0}</strong> avoided
          </span>
          <span className="live-metrics-item" title="Semantic state changes detected">
            <strong>{metrics?.changes ?? 0}</strong> changes
          </span>
          <span className="live-metrics-item" title="Stale responses discarded after navigation">
            <strong>{metrics?.stale ?? 0}</strong> stale
          </span>
        </div>
        <p className="live-metrics-frame">
          Frame <strong>{frame.id}</strong> · position {frame.position} · reason: <strong>{frame.reason}</strong>
          {current.decision?.reason && ` · policy: ${current.decision.reason}`}
        </p>
      </div>

      {/* Ten-stage pipeline */}
      <div className="trace-pipeline">
        {STAGES.map((stage, i) => (
          <React.Fragment key={stage.id}>
            <TraceNode
              stage={stage}
              props={props}
              expanded={expanded === stage.id}
              onToggle={() => toggle(stage.id)}
            />
            {i < STAGES.length - 1 && (
              <div className="trace-connector" aria-hidden="true">
                <span className="trace-arrow">↓</span>
              </div>
            )}
          </React.Fragment>
        ))}
      </div>
    </section>
  );
}
