import {frames} from './event-stream.mjs';
import {perspectives, state} from './replay.mjs';
import {decideNotification} from './notification-policy.mjs';
import {buildInsight, buildModelContext} from './proactive.mjs';

export const loopMs = 15_000;

// Wall time only. The rules and cooldowns always use the event's own stream.at.
// Give every fan the same playhead and linger when any cohort receives an update.
const ledger = [];
const weights = frames.map(frame => {
  const notifications = perspectives.map(team =>
    decideNotification(frame, team, {mode: 'timed', ledger}).candidate).filter(Boolean);
  ledger.push(...notifications);
  return notifications.some(item => item.trigger === 'event') ? 21 : notifications.length ? 14 : 1;
});
const total = weights.reduce((sum, weight) => sum + weight, 0);
export const dwell = weights.map(weight => loopMs * weight / total);

export function eventName(frame) {
  const {event, stream: {match}, reason} = frame;
  if (reason !== 'accepted') return 'No change to the score';
  switch (event.kind) {
    case 'seed': return 'Bangladesh are chasing ' + match.target;
    case 'revision': return 'Rain reduces the target to ' + match.target + ' in ' + match.quota / 6 + ' overs';
    case 'result': return match.winner + ' win by ' + match.margin + (match.winner === 'Bangladesh' ? ' wickets' : ' runs');
    case 'fixture': return 'Semifinal fixture confirmed';
    case 'clock': return !match ? 'One semifinal place remains' : match.winner ? 'Match complete' : 'Between deliveries';
    case 'delivery': return event.wickets ? 'Wicket' : event.extra ? 'One leg bye' : event.runs === 0 ? 'No run'
      : event.runs === 4 ? 'Four runs' : event.runs === 1 ? 'One run' : event.runs + ' runs';
  }
}

export function stakesFor(match, rules, team) {
  if (rules?.qualifier) return team === rules.qualifier ? 'Through to the semifinal.' : rules.qualifier + ' take the last place.';
  if (rules && !rules.matchOpen) return 'Play has ended. Awaiting the result.';
  if (team === 'Afghanistan') return 'Defend the target to qualify.';
  if (team === 'Australia') return rules && !rules.bangladeshOpen
    ? 'Any Bangladesh win sends Australia through.' : 'Bangladesh must win slowly enough for Australia to stay ahead on net run rate.';
  if (!rules) return 'Win quickly enough to lead on net run rate.';
  if (!rules.bangladeshOpen) return 'A win is still possible, but the semifinal is out of reach.';
  if (match.balls === rules.boundaryCutoff) return 'Only extras and a winning six without another legal ball can keep Bangladesh in.';
  if (match.balls >= rules.ordinaryCutoff) return 'A winning six can stretch the deadline to ball ' + rules.boundaryCutoff + '.';
  return 'Reach ' + match.target + ' by ball ' + rules.ordinaryCutoff + ' or finish with a big enough boundary by ball ' + rules.boundaryCutoff + '.';
}

const counters = {events:0, rejected:0, changes:0, delivered:0, calls:0, hits:0, avoided:0, joined:0, fallbacks:0, unknown:0, stale:0};
export function startTimeline(team) {
  return advance({team, enabled:true, history:[], dismissed:[], metrics:counters, cycle:0, visit:0, results:{}}, 0);
}

// Seeking processes just the selected envelope. Preceding snapshots already
// contain the validated sporting facts; no catch-up alerts or model requests.
export function advance(previous, position, {team=previous.team, restart=false, autoplay=false} = {}) {
  const frame = frames[position];
  const history = restart ? [] : previous.history;
  const dismissed = restart ? [] : previous.dismissed;
  const ledger = history.filter(item => item.position <= position);
  const decision = decideNotification(frame, team, {enabled:previous.enabled, mode:'timed', ledger});
  const {candidate, changes, route} = decision;
  const old = ledger.find(item => item.frameId === frame.id && item.team === team);
  const visit = previous.visit + 1;
  const insight = candidate ? {...buildInsight(frame, candidate), position, visit} : null;
  const metrics = {...previous.metrics};
  const rejected = frame.reason !== 'accepted';
  metrics.events++;
  if (rejected) metrics.rejected++;
  if (changes.length) metrics.changes++;
  if (insight) metrics.delivered++;
  if (!rejected && route !== 'openai') metrics.avoided++;
  const results = restart ? {} : previous.results;
  const review = previous.enabled && decision.reason === 'duplicate-notification' && old;
  const held = autoplay && !restart && previous.active && !candidate && !changes.length &&
    position === previous.frame.position + 1 && team === previous.team &&
    dwell.slice(previous.active.position, position).reduce((sum, delay) => sum + delay, 0) < 4000;
  return {team, frame, decision, visit, metrics, results, dismissed, enabled:previous.enabled,
    cycle:previous.cycle + Number(restart), history:insight ? [insight, ...history] : history,
    active:insight || (held ? previous.active : review && !dismissed.includes(old.id) ? old : null),
    review:Boolean(review), response:review ? results[old.id] : null,
    rules:frame.stream.match ? state(frame.stream.match) : null};
}

export function timelineReducer(current, action) {
  switch (action.type) {
    case 'move': return advance(current, action.position, action);
    case 'mute': return {...current, enabled:!current.enabled, active:null};
    case 'dismiss': return !current.active || current.active.visit !== action.visit ? current :
      {...current, active:null, dismissed:[...current.dismissed, current.active.id]};
    case 'response': {
      const {data, visit, insight, cycle} = action;
      const metrics = {...current.metrics};
      metrics.calls += data.attempts ?? 0;
      metrics.hits += Number(data.cache === 'hit');
      metrics.joined += Number(data.cache === 'joined');
      metrics.fallbacks += Number(data.outcome === 'fallback');
      if (data.attempts == null) metrics.unknown++;
      else if (data.attempts === 0) metrics.avoided++;
      const fresh = !action.invalidated && current.cycle === cycle && current.team === insight.team && current.enabled &&
        current.history.some(item => item.visit === visit) && current.frame.position >= insight.position;
      if (!fresh) return {...current, metrics:{...metrics,stale:metrics.stale + 1}};
      // Never render untrusted model text. Reconstruct only an allowed evidence
      // field from the same local context as the server.
      const context = buildModelContext(insight.frameId, insight.team);
      const field = data.enriched?.addedFact;
      const detail = data.outcome === 'verified' && context?.explain.includes(field)
        ? context.facts[field] : null;
      const result = {...data, detail};
      return {...current, metrics, results:{...current.results,[insight.id]:result},
        response:current.frame.id === insight.frameId ? result : current.response};
    }
    default: return current;
  }
}
