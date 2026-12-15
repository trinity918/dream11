// One intelligence engine for every interface: the React pages, /api/chat and
// the standalone FastAPI service (through backend/js_bridge.mjs) all read
// sporting truth from here. Everything is derived from the recorded event
// stream and the rules in replay.mjs; nothing below hardcodes an outcome.
import {feed, frameFor, frames} from './event-stream.mjs';
import {ball71, changesBetween, cutoff, moments, overs, perspectives, sources, standingsBefore, state, tiebreak,
  winnerOfBangladeshChase} from './replay.mjs';
import {fanGuide} from './fan-guide.mjs';
import {decideNotification, semanticChanges} from './notification-policy.mjs';

export const rulesVersion = 1;
export const teams = perspectives;

export const matchInfo = {
  id: feed.id, version: feed.version, rulesVersion,
  title: 'Afghanistan v Bangladesh', competition: "Men's T20 World Cup 2024 · Super Eight Group 1",
  venue: 'Arnos Vale, St Vincent', dates: '24–25 June 2024', batting: 'Bangladesh', bowling: 'Afghanistan',
  stakes: 'The winner of the last group match decides who takes the final semifinal seat.',
  provenance: 'Historical ball-by-ball record replayed from a fixed fixture file.'
};

// Story checkpoints keep their replay names; any recorded delivery is also addressable.
const story = [
  {id: 'first-four', moment: moments[0], label: 'Ball 58 · First four'},
  {id: 'rain', moment: moments[1], label: 'Rain revision'},
  {id: 'ball-71', moment: ball71, label: 'Ball 71 · Last open route'},
  {id: 'turn', moment: moments[2], label: 'Ball 72 · Route closes'},
  {id: 'second-four', moment: moments[3], label: 'Ball 92 · Second four'},
  {id: 'result', moment: moments[4], label: 'Final result'}
];
const aliases = {'ball-58': 'first-four', 'ball-72': 'turn', 'ball-92': 'second-four', '58': 'first-four',
  '71': 'ball-71', '72': 'turn', '92': 'second-four'};

export const checkpoints = story.map(({id, label, moment}) => ({id, label, frameId: moment.frameId, event: moment.event}));

// Returns {id, frame, moment, label} or null. Only frames that carry an accepted
// match state are addressable, and a checkpoint never exposes a later frame.
export function resolveCheckpoint(input) {
  if (typeof input !== 'string' && typeof input !== 'number') return null;
  const raw = String(input).trim().toLowerCase();
  if (!/^[a-z0-9-]{1,32}$/.test(raw)) return null;
  const id = aliases[raw] ?? raw;
  const known = story.find(item => item.id === id);
  if (known) return {id, frame: frameFor(known.moment.frameId), moment: known.moment, label: known.label};
  const frame = frameFor(id);
  if (!frame || frame.reason !== 'accepted' || !frame.stream.match || !/^ball-\d+$/.test(id)) return null;
  const match = frame.stream.match;
  return {id, frame, label: `Ball ${match.balls}`,
    moment: {...match, id, frameId: id, event: `Ball ${match.balls}`, title: 'Bangladesh chase the target.', source: ['balls']}};
}

// ── Match state engine ─────────────────────────────────────────────────────
export function matchState(checkpoint) {
  const cp = resolveCheckpoint(checkpoint);
  if (!cp) return null;
  const {runs, wickets, balls, target, quota, winner, margin} = cp.moment;
  const rules = state(cp.moment);
  return {
    match: matchInfo.id, checkpoint: cp.id, label: cp.label, event: cp.moment.event,
    sequence: cp.frame.event.sequence, simulatedSeconds: cp.frame.stream.at,
    batting: matchInfo.batting, bowling: matchInfo.bowling,
    runs, wickets, balls, overs: overs(balls), target, quota, quotaOvers: quota / 6,
    runsNeeded: Math.max(0, rules.runsNeeded), ballsLeft: Math.max(0, rules.ballsLeft),
    rainRevised: quota < 120, matchOpen: rules.matchOpen,
    result: winner ? {winner, margin, unit: winner === 'Bangladesh' ? 'wickets' : 'runs'} : null,
    sources: (cp.moment.source ?? ['balls']).map(key => ({key, url: sources[key]}))
  };
}

// ── Deterministic qualification engine ─────────────────────────────────────
export function routeReason(name, result, winner) {
  if (result.open[name]) return '';
  if (!winner) return 'Too late to qualify';
  if (winner === 'Bangladesh') return 'Did not qualify';
  return name === 'Bangladesh' ? 'Match lost' : 'Bangladesh lost';
}

const round = value => Math.round(value * 1000) / 1000;
const ratesAt = (runs, balls, target, quota) =>
  tiebreak(runs, balls, target, quota).map(({team, rate}) => ({team, nrr: round(rate)}));

// Every winning Bangladesh finish still reachable from this state, grouped by
// who would take the seat. Totals run from the target to target + 5 (a six
// from one short); legal balls cannot go backwards.
export function bangladeshWinOutcomes(moment) {
  const {runs, balls, target, quota} = moment;
  const rules = state(moment);
  if (!rules.matchOpen) return [];
  const groups = new Map();
  for (let total = Math.max(target, runs); total <= target + 5; total++) {
    for (let ball = Math.max(balls, 1); ball <= quota; ball++) {
      const team = winnerOfBangladeshChase(total, ball, target, quota);
      const group = groups.get(team) ?? {qualifier: team, earliestBall: ball, latestBall: ball, lowestTotal: total, highestTotal: total};
      group.earliestBall = Math.min(group.earliestBall, ball);
      group.latestBall = Math.max(group.latestBall, ball);
      group.lowestTotal = Math.min(group.lowestTotal, total);
      group.highestTotal = Math.max(group.highestTotal, total);
      groups.set(team, group);
    }
  }
  return [...groups.values()];
}

export function qualification(checkpoint) {
  const cp = resolveCheckpoint(checkpoint);
  if (!cp) return null;
  const moment = cp.moment;
  const rules = state(moment);
  const {balls, target, quota, winner} = moment;
  const routes = Object.fromEntries(teams.map(team => [team, {open: rules.open[team], reason: routeReason(team, rules, winner) || null}]));
  const sixTotal = target + 5;
  const boundary = rules.boundaryCutoff;
  return {
    match: matchInfo.id, checkpoint: cp.id, label: cp.label, balls, target, quota,
    decided: Boolean(winner), qualifier: rules.qualifier ?? null, routes,
    bangladesh: {
      canWinMatch: rules.matchOpen, canQualify: rules.bangladeshOpen,
      lastQualifyingBallExactTarget: rules.ordinaryCutoff,
      lastQualifyingBallWithSix: boundary, sixTotal,
      needsExtrasOnly: rules.bangladeshOpen && balls === boundary,
      legalBallsBeforeClosure: rules.bangladeshOpen ? boundary - balls : 0,
      // Exact last qualifying ball for every possible winning total.
      cutoffsByTotal: Array.from({length: 6}, (_, extra) => ({total: target + extra, lastBall: cutoff(target, quota, target + extra) || null}))
    },
    conditions: Object.fromEntries(teams.map(team => [team, fanGuide(moment, team)['Who needs to win?']])),
    outcomes: rules.matchOpen ? [
      {result: 'Afghanistan win', qualifier: state({...moment, winner: 'Afghanistan'}).qualifier},
      ...bangladeshWinOutcomes(moment).map(group => ({result: 'Bangladesh win', ...group}))
    ] : [],
    boundaryTest: {
      // The deciding comparison either side of the last qualifying ball for a winning six.
      atCutoff: {balls: boundary, total: sixTotal, order: ratesAt(sixTotal, boundary, target, quota)},
      oneBallLater: boundary < quota ? {balls: boundary + 1, total: sixTotal, order: ratesAt(sixTotal, boundary + 1, target, quota)} : null
    },
    standingsBefore: standingsBefore.map(row => ({...row, nrr: round(row.nrr)})),
    constraints: [
      'A Bangladesh win leaves Australia, Afghanistan and Bangladesh level on two points; net run rate decides the seat.',
      'An Afghanistan win takes Afghanistan to four points and the seat outright.',
      `Afghanistan are credited with ${target - 1} runs from ${quota} legal balls in the net run rate calculation.`,
      `A winning chase finishes between ${target} (the target) and ${sixTotal} (a six from one short).`,
      'Extra deliveries such as wides and no-balls add runs without using a legal ball.'
    ]
  };
}

// ── Fan impact engine ──────────────────────────────────────────────────────
// Facts are identical for every cohort; only interpretation changes.
function sharedFacts(cp) {
  const s = matchState(cp.id);
  const q = qualification(cp.id);
  return {score: `${s.runs}/${s.wickets}`, overs: s.overs, target: s.target, quota: s.quota,
    runsNeeded: s.runsNeeded, ballsLeft: s.ballsLeft, matchOpen: s.matchOpen, result: s.result,
    routes: q.routes, bangladeshCanWin: q.bangladesh.canWinMatch, bangladeshCanQualify: q.bangladesh.canQualify,
    qualifier: q.qualifier};
}

function wants(team, q) {
  if (q.decided) return q.qualifier === team ? 'Nothing left to wish for: your team has the seat.' : 'Nothing left to cheer for in this match: the seat is settled.';
  const mine = q.outcomes.filter(item => item.qualifier === team);
  if (!mine.length) return team === 'Bangladesh' && q.bangladesh.canWinMatch
    ? 'A Bangladesh win, for pride: the semifinal seat has gone.' : 'No remaining finish gives your team the seat.';
  const {lastQualifyingBallExactTarget: exact, lastQualifyingBallWithSix: six, sixTotal, needsExtrasOnly, canQualify} = q.bangladesh;
  const passedExact = q.balls > exact;
  return mine.map(item => {
    if (item.result === 'Afghanistan win') return 'An Afghanistan win.';
    if (team === 'Bangladesh') {
      if (needsExtrasOnly) return `A Bangladesh win on ${sixTotal} without another legal ball: extras, then a winning six.`;
      return passedExact ? `A Bangladesh win by ball ${six}, with a big enough final hit (a six takes them to ${sixTotal}).`
        : `A Bangladesh win by ball ${exact}. A bigger final hit stretches that to ball ${six} at most.`;
    }
    if (!canQualify) return 'Any Bangladesh win.';
    return passedExact ? `Any Bangladesh win, unless a big final hit gets them there by ball ${six}.`
      : `A Bangladesh win that is too slow for Bangladesh: after ball ${exact} for an exact finish, after ball ${six} whatever the final hit.`;
  }).join(' ');
}

// ── Event → context → implication ─────────────────────────────────────────
// What a Bangladesh scoring shot (e.g. a four) means for one fan at this moment.
// Derived from the reachable outcomes the qualification engine computed: the
// same event is judged against who each possible Bangladesh win would put through.
export function scoringImpact(q, team) {
  if (q.decided) return {verdict: 'settled', label: 'Match decided', reason: `The match is over. ${q.qualifier} took the seat.`};
  const banWinners = [...new Set(q.outcomes.filter(item => item.result === 'Bangladesh win').map(item => item.qualifier))];
  const afghanistanWinner = q.outcomes.find(item => item.result === 'Afghanistan win')?.qualifier;
  if (team === matchInfo.batting) {
    return banWinners.includes(team)
      ? {verdict: 'good', label: 'Good news', reason: 'Every run brings a win closer, and the faster it comes, the better your net run rate.'}
      : {verdict: 'neutral', label: 'Pride only', reason: 'Runs still help Bangladesh win the match, but no finish can put them through now.'};
  }
  if (!banWinners.includes(team)) {
    return afghanistanWinner === team
      ? {verdict: 'bad', label: 'Bad news', reason: 'Bangladesh move closer to the target, and only an Afghanistan win keeps your seat.'}
      : {verdict: 'neutral', label: 'No effect', reason: 'No finish of this match gives your team the seat.'};
  }
  return banWinners.every(winner => winner === team)
    ? {verdict: 'good', label: 'Good news', reason: `Bangladesh are closer to winning, and any Bangladesh win now sends ${team} through.`}
    : {verdict: 'mixed', label: 'Mixed news', reason: `Bangladesh are closer to the win ${team} need, but a fast enough finish would take the seat for Bangladesh instead.`};
}

// ── Generate vs reuse: where new explanations are needed ──────────────────
// Walks every recorded match event for one fan cohort. The score changes on
// every ball, but a new explanation is only needed when the notification
// policy sees a change in meaning for that fan. Everything else reuses the
// current explanation with live numbers filled in.
export function explanationPlan(team) {
  if (!teams.includes(team)) return null;
  const ledger = [];
  const rows = frames.filter(frame => frame.reason === 'accepted' && ['delivery', 'revision', 'result'].includes(frame.event.kind))
    .map(frame => {
      const {candidate, changes} = decideNotification(frame, team, {ledger});
      if (candidate) ledger.unshift(candidate);
      const match = frame.stream.match;
      return {id: frame.id, label: frame.event.kind === 'delivery' ? `Ball ${frame.event.ball}` : frame.event.kind === 'revision' ? 'Rain revision' : 'Result',
        score: `${match.runs}/${match.wickets}`, action: candidate ? 'generate' : 'reuse', changes,
        kind: candidate?.kind ?? null, route: candidate?.route ?? null};
    });
  const generated = rows.filter(row => row.action === 'generate');
  return {team, events: rows.length, generate: generated.length, reuse: rows.length - generated.length,
    modelCalls: generated.filter(row => row.route === 'openai').length, rows};
}

export function impact(checkpoint, team) {
  const cp = resolveCheckpoint(checkpoint);
  if (!cp || !teams.includes(team)) return null;
  const q = qualification(cp.id);
  const guide = fanGuide(cp.moment, team);
  const routeOpen = q.routes[team].open;
  return {
    match: matchInfo.id, checkpoint: cp.id, label: cp.label, team,
    facts: sharedFacts(cp),
    interpretation: {
      headline: routeOpen ? (q.decided ? 'Your team takes the seat.' : 'Your team can still take the seat.')
        : q.decided ? 'Your team is out.' : 'Your team can no longer take the seat.',
      yourRoute: routeOpen ? 'open' : 'closed', routeReason: q.routes[team].reason,
      stakes: guide['Who needs to win?'], timing: guide['How does timing matter?'], score: guide['What does the score mean?'],
      cheerFor: wants(team, q),
      scoringEvent: scoringImpact(q, team)
    }
  };
}

// ── Semantic state change detector ─────────────────────────────────────────
export function transition(fromCheckpoint, toCheckpoint) {
  const from = resolveCheckpoint(fromCheckpoint);
  const to = resolveCheckpoint(toCheckpoint);
  if (!from || !to) return {error: 'unknown-checkpoint'};
  if (from.frame.event.sequence >= to.frame.event.sequence) return {error: 'not-forward'};
  const before = from.moment;
  const after = to.moment;
  // A synthetic frame lets the live notification policy judge this jump exactly as it judges one ball.
  const frame = {id: `${from.id}->${to.id}`, reason: 'accepted', event: {kind: 'transition'},
    previous: {...from.frame.stream, match: before}, stream: {...to.frame.stream, match: after, fixtures: []}};
  const codes = semanticChanges(frame);
  const oldRules = state(before);
  const newRules = state(after);
  return {
    match: matchInfo.id, from: from.id, to: to.id,
    delta: {runs: after.runs - before.runs, wickets: after.wickets - before.wickets, balls: after.balls - before.balls,
      targetChanged: before.target !== after.target, quotaChanged: before.quota !== after.quota},
    semanticChanges: codes, changes: changesBetween(before, after), significant: codes.length > 0,
    routes: Object.fromEntries(teams.map(team => [team, {before: oldRules.open[team], after: newRules.open[team]}])),
    bangladesh: {canWinMatch: [oldRules.matchOpen, newRules.matchOpen], canQualify: [oldRules.bangladeshOpen, newRules.bangladeshOpen]},
    notifications: Object.fromEntries(teams.map(team => {
      const {reason, candidate} = decideNotification(frame, team);
      return [team, {notify: Boolean(candidate), reason, kind: candidate?.kind ?? null, priority: candidate?.priority ?? null}];
    }))
  };
}

// ── Counterfactual reasoning ───────────────────────────────────────────────
// Pure and isolated: never touches the recorded frames, the replay position or
// notification history.
export const counterfactualStarts = ['first-four', 'rain', 'ball-71', 'turn', 'second-four'];
const isInt = value => Number.isSafeInteger(value);

export function counterfactual(input = {}) {
  const errors = [];
  const fail = (field, message) => errors.push({field, message});
  const {from = 'first-four', winner = 'Bangladesh'} = input;
  const start = resolveCheckpoint(from);
  if (!start || !counterfactualStarts.includes(start.id)) {
    fail('from', `Start from one of: ${counterfactualStarts.join(', ')}.`);
    return {valid: false, errors};
  }
  const base = start.moment;
  const target = input.target ?? base.target;
  const quota = input.quota ?? base.quota;
  if (!['Bangladesh', 'Afghanistan'].includes(winner)) {
    fail('winner', 'Only a Bangladesh win or an Afghanistan win is supported. Ties (Super Over) and no-results are not modelled.');
  }
  if (!isInt(target) || target < base.runs + 1 || target > 300) fail('target', `Target must be a whole number from ${base.runs + 1} (Bangladesh already have ${base.runs}) to 300.`);
  if (!isInt(quota) || quota < Math.max(30, base.balls + 1) || quota > 120) fail('quota', `Legal balls available must be a whole number from ${Math.max(30, base.balls + 1)} to 120 (5 to 20 overs, and more than the ${base.balls} already bowled).`);
  if (errors.length) return {valid: false, errors};

  if (winner === 'Afghanistan') {
    return {valid: true, hypothetical: true, from: start.id, winner, target, quota, qualifier: state({...base, target, quota, winner}).qualifier,
      explanation: 'Afghanistan reach four points, two clear of Australia and Bangladesh, so net run rate is not needed.'};
  }
  const {runs, balls} = input;
  if (!isInt(runs) || runs < target || runs > target + 5) fail('runs', `A winning total must be between ${target} and ${target + 5}: the chase ends on the ball that passes the target, and the biggest single hit is a six from one short.`);
  if (!isInt(balls) || balls < base.balls || balls > quota) fail('balls', `The winning ball must be between ball ${base.balls} (already bowled at this point) and ball ${quota}.`);
  if (errors.length) return {valid: false, errors};

  const order = ratesAt(runs, balls, target, quota);
  const qualifier = order[0].team;
  const later = balls < quota ? winnerOfBangladeshChase(runs, balls + 1, target, quota) : null;
  const lastBall = cutoff(target, quota, runs);
  return {
    valid: true, hypothetical: true, from: start.id, winner, target, quota, runs, balls, overs: overs(balls),
    qualifier, order,
    lastQualifyingBall: lastBall || null,
    oneBallLater: later ? {balls: balls + 1, qualifier: later} : null,
    explanation: qualifier === 'Bangladesh'
      ? `Winning on ${runs} by ball ${balls} lifts Bangladesh above Australia and Afghanistan on net run rate.`
      : `Bangladesh win the match, but ${balls > lastBall ? `ball ${balls} is after ball ${lastBall}, the last` : 'this is not a'} qualifying finish for a total of ${runs}. ${qualifier} take the seat on net run rate.`
  };
}

// Frames in recorded order, for interfaces that list every addressable delivery.
export const recordedBalls = frames.filter(frame => frame.reason === 'accepted' && frame.event.kind === 'delivery').map(frame => frame.id);
