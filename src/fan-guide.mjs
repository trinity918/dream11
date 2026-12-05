import { state } from './replay.mjs';

export function fanGuide(moment) {
  const match = state(moment);
  return {
    'Who needs to win?': moment.winner
      ? 'Afghanistan won and took the semifinal seat. Australia are out.'
      : match.bangladeshOpen
        ? 'Australia need Bangladesh to win slowly enough that Bangladesh miss the semifinal spot. A very fast Bangladesh win gives Bangladesh the seat.'
        : 'Australia need Bangladesh to win. Bangladesh can still win this match, but they have run out of time to take the semifinal seat.',
    'What does the score mean?': moment.winner
      ? 'Bangladesh lost all ten wickets and finished on 105. The rain-adjusted target was 114.'
      : `Bangladesh have scored ${moment.runs} runs and lost ${moment.wickets} of their ten wickets. They need ${match.runsNeeded} more runs with ${match.ballsLeft} legal balls left.`,
  };
}
