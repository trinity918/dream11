import {feed, frameFor} from './event-stream.mjs';
import {fanGuide} from './fan-guide.mjs';
import {decideNotification} from './notification-policy.mjs';
import {overs, state} from './replay.mjs';

const scheduleName = {briefing: 'Pre-match briefing', summary: 'Scheduled match summary', fixture: 'Upcoming fixture',
  qualification: 'Qualification update', revision: 'Revised target', strategy: 'Qualification timing', result: 'Qualification result'};

function copyFor(frame, candidate) {
  const {team, kind, fixture} = candidate;
  const match = frame.stream.match;
  if (kind === 'briefing') {
    const stakes = {
      Australia: 'Australia need a Bangladesh win with a margin that keeps Australia ahead on net run rate.',
      Bangladesh: 'Bangladesh need to win and finish far enough ahead on net run rate.',
      Afghanistan: 'An Afghanistan win secures the remaining semifinal place.'
    };
    return ['Afghanistan and Bangladesh meet with one semifinal place left.', stakes[team], 'Watch how the chase sets up the race for the place.'];
  }
  if (kind === 'fixture') {
    const opponent = fixture.teams.find(participant => participant !== team);
    return [`${team} meet ${opponent} in the semifinal on ${fixture.when}.`,
      `${team} secured a place in the last four.`, `The semifinal is at ${fixture.venue}.`];
  }
  const rules = state(match);
  const stakes = fanGuide(match, team)['Who needs to win?'];
  const watch = `${rules.runsNeeded} runs needed from ${rules.ballsLeft} balls.`;
  switch (kind) {
    case 'result': {
      const unit = match.winner === 'Bangladesh' ? 'wicket' : 'run';
      const rain = match.winner === 'Afghanistan' && match.quota < 120 ? ' under the rain rule' : '';
      return [`${match.winner} won by ${match.margin} ${unit}${match.margin === 1 ? '' : 's'}${rain}.`,
        team === rules.qualifier ? 'Your team takes the semifinal seat.' : `${team} are out. ${rules.qualifier} take the seat.`,
        'The last semifinal place is settled.'];
    }
    case 'qualification':
      return [rules.bangladeshOpen ? 'Bangladesh’s semifinal route has opened.' : 'Bangladesh’s semifinal route is closed.',
        team === 'Australia' ? rules.australiaCondition : rules.bangladeshOpen ? stakes : 'Your team can still win this match.', watch];
    case 'revision':
      return [`Target ${match.target} in ${match.quota / 6} overs after rain.`, stakes, watch];
    case 'strategy':
      return [rules.ordinaryCutoff < match.balls ? 'Only a higher winning total can still put Bangladesh through.' : 'Bangladesh can qualify by reaching the target in time.', stakes, watch];
    default:
      return [`Bangladesh are ${match.runs}/${match.wickets} after ${overs(match.balls)} overs.`, stakes, watch];
  }
}

// Why the update happened, from this frame's own evidence only (never later balls).
function reasonFor(frame, {kind}) {
  const match = frame.stream.match;
  const previous = frame.previous?.match;
  if (kind === 'briefing') return 'This is the last group match. Its result decides the final semifinal place.';
  if (kind === 'fixture') return 'The ICC confirmed the semifinal line-up after the result.';
  if (!match) return '';
  const rules = state(match);
  switch (kind) {
    case 'result':
      return match.winner === 'Bangladesh' ? `Bangladesh reached the target of ${match.target} after ${overs(match.balls)} overs.`
        : `Bangladesh finished on ${match.runs}/${match.wickets}, short of the target of ${match.target}.`;
    case 'qualification':
      return rules.bangladeshOpen
        ? `Bangladesh can again finish above Australia on net run rate if they win by ball ${rules.boundaryCutoff}.`
        : `Bangladesh needed to win by ball ${rules.boundaryCutoff} to finish above Australia on net run rate. That ball has gone.`;
    case 'revision':
      return previous ? `Rain cut the chase from ${previous.quota / 6} overs to ${match.quota / 6}, so the target moved from ${previous.target} to ${match.target}.` : '';
    case 'strategy':
      return `Bangladesh needed to reach the target by ball ${rules.ordinaryCutoff} to go through. Now only a bigger winning hit can still do it.`;
    default:
      return 'A scheduled check-in. Nothing in the qualification picture has changed.';
  }
}

export function buildInsight(frame, candidate) {
  const [headline, why, watch] = copyFor(frame, candidate);
  return {...candidate, headline, why, watch, reason: reasonFor(frame, candidate), label: scheduleName[candidate.kind],
    text: [headline, why, watch].join(' ')};
}

export function buildModelContext(frameId, team) {
  const frame = frameFor(frameId);
  if (!frame) return null;
  const {candidate} = decideNotification(frame, team);
  if (candidate?.route !== 'openai') return null;
  const insight = buildInsight(frame, candidate);
  const match = frame.stream.match;
  const previous = frame.previous.match;
  const rules = state(match);
  const oldRules = state(previous);
  const facts = {
    target: insight.headline,
    stakes: insight.why,
    chase: insight.watch,
    ...(previous.quota !== match.quota && {quota: `The revised chase limit is ${match.quota} legal balls, down from ${previous.quota}.`}),
    ...(team !== 'Afghanistan' && oldRules.boundaryCutoff !== rules.boundaryCutoff &&
      {deadline: `The last possible qualifying finish for Bangladesh moved from ball ${oldRules.boundaryCutoff} to ball ${rules.boundaryCutoff}.`})
  };
  return {feed, frameId, team, insight, facts, explain: Object.keys(facts).filter(key => key === 'deadline' || key === 'quota'),
    watch: ['chase']};
}

export function renderGroundedExplanation(context, draft) {
  if (!draft || Object.keys(draft).sort().join(',') !== 'explanation,order,watch' ||
      !context.explain.includes(draft.explanation) || !context.watch.includes(draft.watch) ||
      !['evidence-first', 'stakes-first'].includes(draft.order)) return null;
  const {facts} = context;
  const why = draft.order === 'evidence-first' ? [facts[draft.explanation], facts.stakes] : [facts.stakes, facts[draft.explanation]];
  return {text: [facts.target, ...why, facts[draft.watch]].join(' '), addedFact: draft.explanation, addedText: facts[draft.explanation]};
}
