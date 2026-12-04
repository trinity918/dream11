import {moments, sources, state, fallback, overs} from './replay.mjs';

const cache = await fetch('./explanations.json').then(response => response.ok ? response.json() : {}).catch(() => ({}));
const get = id => document.getElementById(id);
const match = get('match');
const momentPanel = get('moment');
const next = get('next');
const back = get('back');
const restart = get('restart');
const maths = get('maths');
const choices = ['Cheer', 'Worry', 'A bit of both'];
const selections = new Map();
const routes = {
  Bangladesh:'M71 155 V129 Q71 110 90 104 L199 69 Q211 65 211 49 V11',
  Australia:'M240 155 V7',
  Afghanistan:'M409 155 V129 Q409 110 390 104 L281 69 Q269 65 269 49 V11'
};
const ended = {
  Bangladesh:'M71 155 V129 Q71 110 90 104 L144 87',
  Australia:'M240 155 V87',
  Afghanistan:'M409 155 V129 Q409 110 390 104 L336 87'
};
const sourceNames = {icc:'ICC match report',balls:'Ball-by-ball record',rain:'Rain revision',rules:'ICC playing conditions',standings:'ICC standings',scenarios:'Cricket Australia scenarios'};
let index = 0;

function add(parent, tag, content, className) {
  const element = document.createElement(tag);
  if (content) element.textContent = content;
  if (className) element.className = className;
  parent.append(element);
  return element;
}

function render(focus) {
  document.querySelector(".programme").classList.toggle("in-progress", index > 0);
  const current = moments[index];
  const result = state(current);
  get('label-Bangladesh').textContent = get('label-Afghanistan').textContent = current.winner ? 'Finished' : 'Playing';
  const choice = selections.get(current.id);
  const revealed = !current.choice || Boolean(choice);
  get('moment-count').textContent = 'Moment ' + (index+1) + ' of ' + moments.length;
  match.replaceChildren();
  add(match,'strong','BAN ' + current.runs + '/' + current.wickets + ' · ' + overs(current.balls) + ' overs');
  add(match,'span','Target ' + current.target + (current.target === 114 ? ' · 19 overs' : ' · 20 overs'));

  for (const [team, open] of Object.entries(result.open)) {
    const reason = open ? '' : team === 'Bangladesh' ? 'Too late to qualify' : 'Bangladesh lost';
    get('path-' + team).setAttribute('d',open ? routes[team] : ended[team]);
    get('path-' + team).classList.toggle('closed',!open);
    get('end-' + team).setAttribute('visibility',open ? 'hidden' : 'visible');
    get('reason-' + team).textContent = reason;
    get('status-' + team).textContent = open ? (current.winner ? 'Qualified' : 'Route open') : reason;
  }

  momentPanel.replaceChildren();
  add(momentPanel,'p',current.event,'event');
  const heading = add(momentPanel,'h2',current.title);
  heading.tabIndex = -1;
  if (current.choice) {
    add(momentPanel,'p','Bangladesh just scored four. If you support Australia, do you cheer?','prompt');
    const group = add(momentPanel,'div',null,'choices');
    group.setAttribute('role','group');
    group.setAttribute('aria-label','Make your call');
    choices.forEach(label => {
      const button = add(group,'button',label);
      button.setAttribute('aria-pressed',String(label === choice));
      button.onclick = () => {
        selections.set(current.id,label);
        render('response');
      };
    });
  }
  let response;
  if (revealed) {
    if (current.id === 'turn') add(momentPanel,'p','Their semifinal route is closed.','seat-closed');
    response = add(momentPanel,'div',null,current.choice ? 'response' : 'explanation');
    response.tabIndex = -1;
    if (current.choice) {
      const lead = current.id === 'first-four'
        ? {'Cheer':'Go on, cheer. With one eye on the clock.',Worry:'Fair. There’s a catch.', 'A bit of both':'That’s the strange part.'}
        : {'Cheer':'You can let that one out.',Worry:'You can relax about the timing.', 'A bit of both':'This time, the four helps.'};
      add(response,'strong',lead[choice]);
    }
    add(response,'p',cache[current.id] || fallback(current,result));
    if (current.id === 'turn') add(momentPanel,'p',result.australiaCondition,'condition');
  }
  next.hidden = !revealed || Boolean(current.winner);
  maths.hidden = !revealed;
  back.disabled = index === 0;
  restart.disabled = index === 0 && !choice;

  const math = get('maths-content');
  math.replaceChildren();
  add(math,'p','An over is six legal balls. 12.1 means 12 overs and one ball, or 73 legal balls.');
  add(math,'p','A Bangladesh win would leave three teams with two points and one win each. Net run rate breaks that tie by comparing scoring speed with the speed of the teams they faced.');
  add(math,'p','At this target, a finish on exactly ' + current.target + ' qualifies Bangladesh through ' + overs(result.ordinaryCutoff) + ' overs (' + result.ordinaryCutoff + ' legal balls). A full winning six can lift the total to ' + (current.target+5) + ' and extend that limit to ' + overs(result.boundaryCutoff) + ' overs (' + result.boundaryCutoff + ' legal balls).');
  if (current.target === 114) add(math,'p','Rain changed the target to 114 in 114 legal balls. For the group tiebreaker, Afghanistan are credited with 113 in 114 balls. At 11.5, a finishing burst would still need extra deliveries. Once 72 legal balls have been bowled, even that route closes.');
  if (current.winner) add(math,'p','Bangladesh finished on 105. The rain-adjusted par score was 113.');
  const sourceLine = add(math,'p','Sources for this moment ');
  current.source.forEach((key,i) => {
    if (i) sourceLine.append(' · ');
    const link = add(sourceLine,'a',sourceNames[key]);
    link.href = sources[key];
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  });
  if (focus === 'response') response.focus();
  if (focus === 'heading') heading.focus();
}

next.onclick = () => {index++; maths.open = false; render('heading');};
back.onclick = () => {index--; maths.open = false; render('heading');};
restart.onclick = () => {index = 0; selections.clear(); maths.open = false; render('heading');};
render();



