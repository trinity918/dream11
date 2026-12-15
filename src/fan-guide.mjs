import { state } from './replay.mjs';

export function fanGuide(moment, team = 'Australia') {
  const match = state(moment);
  let stakes;
  if (moment.winner) {
    const result = moment.winner === match.qualifier ? `${moment.winner} won and took the semifinal seat.`
      : `${moment.winner} won. ${match.qualifier} took the semifinal seat.`;
    stakes = result + ' ' + (team === match.qualifier ? 'Your team qualified.' : team + ' are out.');
  }
  else if (team === 'Bangladesh') stakes = match.bangladeshOpen
    ? 'Your team needs a fast win to take the semifinal seat. Every ball matters.'
    : 'Your team can still win this match. Its semifinal route has closed.';
  else if (team === 'Afghanistan') stakes = 'Defend the target and your team takes the seat. A Bangladesh win ends your tournament.';
  else stakes = match.australiaCondition;
  return {
    'Who needs to win?': stakes,
    'How does timing matter?': moment.winner
      ? 'The match has finished. The final result determines the remaining seat.'
      : match.bangladeshOpen
        ? 'A faster Bangladesh win means a better net run rate. Finishing on ' + moment.target + ' qualifies Bangladesh through ball ' + match.ordinaryCutoff +
          '. A full winning six can extend the limit to ball ' + match.boundaryCutoff + '.'
        : 'Bangladesh needed to win by ball ' + match.boundaryCutoff + ' to finish above Australia on net run rate. That ball has gone. Bangladesh can still win the match.',
    'What does the score mean?': moment.winner
      ? `Bangladesh ${moment.wickets === 10 ? 'lost all ten wickets and ' : ''}finished on ${moment.runs}. The ${moment.quota < 120 ? 'rain-adjusted ' : ''}target was ${moment.target}.`
      : `Bangladesh have scored ${moment.runs} runs and lost ${moment.wickets} of their ten wickets. They need ${match.runsNeeded} more runs with ${match.ballsLeft} legal balls left.`,
    'What is net run rate?': 'Net run rate measures how much faster a team scores than its opponents across the group stage. ' +
      'If Bangladesh win, Australia, Afghanistan and Bangladesh all finish on two points, and the best net run rate takes the seat. ' +
      'That is why the speed of a Bangladesh win matters, not just the win.',
  };
}

export const questionLimit = 300;
export function localTopic(question, facts) {
  if (Object.hasOwn(facts, question)) return question;
  if (/net run rate|\bnrr\b|run.?rate|tie.?break|level on points/i.test(question) && Object.hasOwn(facts, 'What is net run rate?')) return 'What is net run rate?';
  if (/timing|quick|slow|cutoff|cut.off|speed|ball 7[12]/i.test(question)) return 'How does timing matter?';
  if (/score|runs|wickets|balls|target/i.test(question)) return 'What does the score mean?';
  if (/win|won|qualif|cheer|seat|semifinal|matter|mean for|support|happen|why/i.test(question)) return 'Who needs to win?';
  return null;
}
