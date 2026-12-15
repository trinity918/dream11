import {perspectives, state} from './replay.mjs';

export const cooldownSeconds = 60;
const summaryInterval = 180;

function chaseMode(match, rules) {
  if (!rules.matchOpen || !rules.bangladeshOpen) return 'none';
  return match.balls <= rules.ordinaryCutoff ? 'exact-target' : 'boundary-only';
}

export function semanticChanges(frame) {
  const before = frame.previous.match;
  const after = frame.stream.match;
  if (frame.reason !== 'accepted' || !before || before === after || !after) return [];
  if (after.winner && !before.winner) return ['match-decided'];
  const oldRules = state(before);
  const rules = state(after);
  // A terminal delivery can arrive before the authoritative result record.
  if (!rules.matchOpen) return [];
  const changes = [];
  if (before.target !== after.target || before.quota !== after.quota) changes.push('target-revised');
  for (const team of perspectives) {
    if (oldRules.open[team] !== rules.open[team]) changes.push(`route-${rules.open[team] ? 'opened' : 'closed'}:${team}`);
  }
  if (oldRules.bangladeshOpen !== rules.bangladeshOpen) changes.push('preferred-outcome:Australia');
  if (oldRules.bangladeshOpen && rules.bangladeshOpen && chaseMode(before, oldRules) !== chaseMode(after, rules)) {
    changes.push('strategy-changed');
  }
  return changes;
}

function eventCandidate(frame, team, changes) {
  const candidate = (kind, priority, route = 'deterministic') => ({kind, priority, route, trigger: 'event', key: frame.id});
  if (changes.includes('match-decided')) return candidate('result', 100);
  if (changes.some(change => change.startsWith('route-') && change.endsWith(`:${team}`)) ||
      changes.includes(`preferred-outcome:${team}`)) return candidate('qualification', 90);
  if (changes.includes('target-revised')) return candidate('revision', 65, team === 'Afghanistan' ? 'deterministic' : 'openai');
  if (changes.includes('strategy-changed') && team !== 'Afghanistan') return candidate('strategy', 55);
  return null;
}

function timeCandidates(frame, team, ledger) {
  if (frame.event.kind !== 'clock') return [];
  const {at, match, fixtures} = frame.stream;
  const candidate = (kind, priority, key = frame.id, fixture) => ({kind, priority, route: 'deterministic', trigger: 'time', key, fixture});
  if (!match) return [candidate('briefing', 30, 'pre-match')];
  if (match.winner) {
    const relevant = fixtures.filter(fixture => team === state(match).qualifier && fixture.teams.includes(team));
    return [...relevant.map(fixture => candidate('fixture', 40, fixture.id, fixture)), candidate('result', 35, 'result')];
  }
  const lastTime = ledger.reduce((latest, entry) => entry.kind === 'summary' && entry.at <= at
    ? Math.max(latest, entry.at) : latest, 0);
  if (at - lastTime < summaryInterval || !state(match).matchOpen ||
      ledger.some(entry => entry.kind === 'summary' && entry.at <= at && entry.matchId === match.id)) return [];
  return [candidate('summary', 25)];
}

export function decideNotification(frame, team, {mode = 'event', enabled = true, ledger = []} = {}) {
  const changes = semanticChanges(frame);
  const decision = (reason, candidate) => ({reason, changes, route: candidate?.route ?? 'none', candidate});
  if (frame.reason !== 'accepted') return decision(frame.reason);
  if (!perspectives.includes(team)) return decision('unknown-cohort');
  if (!enabled) return decision('updates-muted');
  const event = eventCandidate(frame, team, changes);
  const cohortLedger = ledger.filter(entry => entry.team === team);
  const timed = mode === 'timed' ? timeCandidates(frame, team, cohortLedger) : [];
  const candidates = [event, ...timed].filter(Boolean).sort((a, b) => b.priority - a.priority);
  if (!candidates.length) {
    return decision(changes.length ? 'irrelevant-to-fan' : frame.event.kind === 'clock' ? 'schedule-not-due' : 'no-semantic-change');
  }
  const {at} = frame.stream;
  const eligible = candidates.find(item => !cohortLedger.some(entry => entry.key === item.key));
  if (!eligible) return decision('duplicate-notification');
  if (eligible.priority < 90 && cohortLedger.some(entry => entry.at <= at && at - entry.at < cooldownSeconds)) {
    return decision('cooldown');
  }
  return decision('delivered', {...eligible, id: `${team}:${eligible.key}`, team, frameId: frame.id,
    matchId: frame.stream.match?.id ?? 'before-play', at});
}
