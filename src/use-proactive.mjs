import {useRef, useState} from 'react';
import {decideNotification} from './notification-policy.mjs';
import {buildInsight} from './proactive.mjs';

const initialMetrics = {deliveries: 0, event: 0, time: 0, suppressed: 0, requests: 0, attempts: 0,
  completions: 0, cacheHits: 0, joined: 0, enriched: 0, fallbacks: 0, stale: 0};

export async function requestInsight(insight) {
  let data = {outcome: 'fallback', reason: 'endpoint-unavailable'};
  try {
    const response = await fetch('/api/insights', {method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({checkpoint: insight.frameId, team: insight.team}), signal: AbortSignal.timeout(4500)});
    if (response.ok && response.headers.get('content-type')?.includes('application/json')) {
      const result = await response.json();
      if (result.id === insight.id && ['fallback', 'verified'].includes(result.outcome)) data = result;
    }
  } catch (error) {
    if (error.name === 'TimeoutError') data.reason = 'endpoint-timeout';
  }
  return data;
}

export function useProactive() {
  const [snapshot, setSnapshot] = useState({enabled: true, history: [], active: null, announcement: null,
    decisions: [], metrics: initialMetrics});
  const latest = useRef(snapshot);
  const epoch = useRef(0);

  function commit(changes) {
    latest.current = {...latest.current, ...changes};
    setSnapshot(latest.current);
  }

  function leave() {
    epoch.current++;
    if (latest.current.active || latest.current.announcement) commit({active: null, announcement: null});
  }

  function reset() {
    epoch.current++;
    commit({history: [], active: null, announcement: null});
  }

  function setEnabled(enabled) {
    if (!enabled) leave();
    commit({enabled});
  }

  function record(row, metrics) {
    commit({decisions: [row, ...latest.current.decisions].slice(0, 32), metrics});
  }

  async function enrich(insight, scope) {
    const data = await requestInsight(insight);
    const current = latest.current;
    const fresh = epoch.current === scope && current.active?.id === insight.id;
    const detail = data.enriched?.addedText;
    const counts = current.metrics;
    record({frame: insight.frameId, team: insight.team, route: 'openai', reason: data.reason ?? data.outcome,
      cache: data.cache, latencyMs: data.latencyMs, stale: !fresh}, {
      ...counts, attempts: counts.attempts + (data.attempts ?? 0), completions: counts.completions + (data.completions ?? 0),
      cacheHits: counts.cacheHits + Number(data.cache === 'hit'), joined: counts.joined + Number(data.cache === 'joined'),
      enriched: counts.enriched + Number(data.outcome === 'verified'), fallbacks: counts.fallbacks + Number(data.outcome === 'fallback'),
      stale: counts.stale + Number(!fresh)
    });
    if (fresh && typeof detail === 'string') {
      commit({history: current.history.map(item => item.id === insight.id ? {...item, detail} : item)});
    }
  }

  function visit(frame, team, mode = 'event') {
    const matchId = frame.stream.match?.id ?? 'before-play';
    const current = latest.current;
    if (current.active && (current.active.matchId !== matchId || current.active.team !== team)) leave();
    const {reason, candidate, changes, route} = decideNotification(frame, team, {mode, ...current, ledger: current.history});
    const row = {frame: frame.id, team, at: frame.stream.at, reason, changes, route, type: candidate?.trigger};
    const counts = latest.current.metrics;
    if (!candidate) {
      record(row, {...counts, suppressed: counts.suppressed + 1});
      return;
    }
    const insight = {...buildInsight(frame, candidate), matchId, position: frame.position};
    const scope = ++epoch.current;
    commit({active: insight, announcement: {id: insight.id, text: insight.text}, history: [insight, ...current.history]});
    const request = route === 'openai';
    record(row, {...counts, deliveries: counts.deliveries + 1,
      [candidate.trigger]: counts[candidate.trigger] + 1, requests: counts.requests + Number(request)});
    if (request) void enrich(insight, scope);
  }

  return {...snapshot, visit, reset, leave, setEnabled,
    historyAt: (frame, team) => snapshot.history.filter(item => item.team === team && item.position <= frame.position)};
}
