export const sources = {
  icc: 'https://www.icc-cricket.com/news/live-semi-final-spot-on-the-line-as-afghanistan-meets-bangladesh-in-pivotal-super-eight-clash',
  balls: 'https://www.cricketworld.com/cricket/afghanistan-vs-bangladesh/match/commentary/72878',
  rain: 'https://www.theguardian.com/sport/live/2024/jun/25/t20-world-cup-2024-live-score-afghanistan-vs-bangladesh-icc-cricket-afg-v-ban-scores-team-list-australia-qualify-latest-news-updates',
  rules: 'https://images.icc-cricket.com/image/upload/prd/my7lr35p9gfrvsafsow6.pdf',
  standings: 'https://www.icc-cricket.com/tournaments/t20cricketworldcup/standings',
  scenarios: 'https://www.cricket.com.au/news/4044423/what-australia-need-to-reach-semi-finals-after-loss-india-group-one-1-afghanistan-bangladesh-t20-world-cup-scenarios-permutations'
};

import {frameFor} from './event-stream.mjs';

export const moments = [
  {...frameFor('ball-58').stream.match, id:'first-four', frameId:'ball-58', source:['balls','icc','scenarios'], choice:true,
    event:'Mahmudullah hits four', title:'Who should I cheer for?'},
  {...frameFor('rain').stream.match, frameId:'rain', source:['balls','rain','rules'],
    event:'Play resumes after rain', title:'Rain moves the target.'},
  {...frameFor('ball-72').stream.match, id:'turn', frameId:'ball-72', source:['balls','rain','rules','icc'],
    event:'No run on the 72nd ball', title:'Bangladesh can still win the match.'},
  {...frameFor('ball-92').stream.match, id:'second-four', frameId:'ball-92', source:['balls','icc'], choice:true,
    event:'Litton Das hits four', title:'Who should I cheer for now?'},
  {...frameFor('result').stream.match, frameId:'result', source:['balls','icc','standings'],
    event:'Final result', title:'Afghanistan take the seat.'}
];

export const overs = balls => Math.floor(balls / 6) + '.' + (balls % 6);
export const nrr = (scored, faced, conceded, bowled) => 6 * (scored / faced - conceded / bowled);

// Super Eight aggregates before this match. The AUS–BAN DLS result credits BAN
// with Australia's par score (72) in 68 balls under ICC clause 16.10.9.
const australia = nrr(100 + 127 + 181, 68 + 120 + 120, 72 + 148 + 205, 68 + 120 + 120);
const bangladesh = {scored:72 + 146, conceded:100 + 196, balls:68 + 120};
const afghanistan = {scored:134 + 148, conceded:181 + 127, balls:240};

// Group 1 records before Afghanistan v Bangladesh (India had already qualified on 6 points).
export const standingsBefore = [
  {team:'Australia', points:2, scored:408, faced:308, conceded:425, bowled:308, nrr:australia},
  {team:'Afghanistan', points:2, scored:afghanistan.scored, faced:afghanistan.balls, conceded:afghanistan.conceded,
    bowled:afghanistan.balls, nrr:nrr(afghanistan.scored, afghanistan.balls, afghanistan.conceded, afghanistan.balls)},
  {team:'Bangladesh', points:0, scored:bangladesh.scored, faced:bangladesh.balls, conceded:bangladesh.conceded,
    bowled:bangladesh.balls, nrr:nrr(bangladesh.scored, bangladesh.balls, bangladesh.conceded, bangladesh.balls)}
];

// Three-way net run rate order if Bangladesh win with `runs` after `balls` legal balls.
export function tiebreak(runs, balls, target, quota) {
  const firstInningsCredit = target - 1;
  const ban = nrr(bangladesh.scored + runs, bangladesh.balls + balls,
    bangladesh.conceded + firstInningsCredit, bangladesh.balls + quota);
  const afg = nrr(afghanistan.scored + firstInningsCredit, afghanistan.balls + quota,
    afghanistan.conceded + runs, afghanistan.balls + balls);
  const order = [{team:'Australia', rate:australia, headToHead:0},
    {team:'Bangladesh', rate:ban, headToHead:1}, {team:'Afghanistan', rate:afg, headToHead:2}];
  // The relevant exact two-way tie with Australia favours Afghanistan over
  // Australia, and Australia over Bangladesh. No exact ties occur in this replay.
  order.sort((a,b) => b.rate - a.rate || b.headToHead - a.headToHead);
  return order;
}

export function winnerOfBangladeshChase(runs, balls, target, quota) {
  return tiebreak(runs, balls, target, quota)[0].team;
}

export function cutoff(target, quota, score = target) {
  let balls = quota;
  while (balls > 0 && winnerOfBangladeshChase(score, balls, target, quota) !== 'Bangladesh') balls--;
  return balls;
}

export function state(moment) {
  const {runs, balls, target, quota, wickets, winner} = moment;
  const ordinaryCutoff = cutoff(target, quota);
  const boundaryCutoff = cutoff(target, quota, target + 5);
  // A full winning six can take the total to target + 5. Extra deliveries
  // can score without raising the legal-ball count, so include the current
  // count when checking whether any winning finish remains possible.
  const matchOpen = !winner && wickets < 10 && runs < target && balls < quota;
  const bangladeshOpen = matchOpen && balls <= boundaryCutoff;
  const qualifier = winner === 'Bangladesh' ? winnerOfBangladeshChase(runs, balls, target, quota) : winner;
  return {
    open: {Bangladesh:bangladeshOpen || qualifier === 'Bangladesh', Australia:matchOpen || qualifier === 'Australia',
      Afghanistan:matchOpen || qualifier === 'Afghanistan'},
    matchOpen, bangladeshOpen, qualifier, ordinaryCutoff, boundaryCutoff,
    runsNeeded:target-runs, ballsLeft:quota-balls,
    australiaCondition:bangladeshOpen ? 'Bangladesh must win, but slowly enough that Australia stays ahead on net run rate.' : 'Now any Bangladesh win sends you through.'
  };
}

export function fallback(moment, current = state(moment)) {
  if (moment.winner) return 'Afghanistan won by eight runs under the rain rule and claimed the last semifinal spot. Australia are out.';
  if (moment.id === 'rain') return 'Rain cuts the chase to 19 overs. Bangladesh now need 114 to win, and have even less time to win quickly enough for the semifinal.';
  if (current.bangladeshOpen) return 'Four brings Bangladesh closer to the win Australia needs. If they win too quickly, Bangladesh take the semifinal spot themselves.';
  if (moment.choice) return 'Go ahead and cheer. Four brings Bangladesh closer to the win Australia needs. The speed of the chase can no longer hurt you.';
  return `${current.runsNeeded} runs needed from ${current.ballsLeft} balls.`;
}


export const perspectives = ['Australia', 'Bangladesh', 'Afghanistan'];
export const ball71 = {...moments[2], ...frameFor('ball-71').stream.match, frameId:'ball-71', event:'Tanzim takes a single'};

export function changesBetween(previous, current) {
  if (!previous) return [];
  const before = state(previous);
  const after = state(current);
  const changes = [];
  if (previous.target !== current.target) changes.push('Target revised');
  for (const team of perspectives) {
    if (before.open[team] && !after.open[team]) changes.push(team + ' route closed');
  }
  if (before.matchOpen && !after.matchOpen) changes.push('Match decided');
  return changes;
}
