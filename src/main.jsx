import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { fallback, moments, overs, sources, state } from './replay.mjs';
import explanations from './explanations.json';
import './style.css';
import { Solution } from './Solution.jsx';
import { fanGuide, localTopic, questionLimit } from './fan-guide.mjs';
import { frameFor, frames } from './event-stream.mjs';
import { ProactiveReplayControls, PulseIndicator, PulsePanel, PulseKicker, PulseStatus } from './ProactiveReplay.jsx';
import { useProactive } from './use-proactive.mjs';

let guideRequest;
function AskMoment({ moment, team }) {
  const facts = fanGuide(moment, team);
  const [input, setInput] = useState('');
  const [answer, setAnswer] = useState(null);
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  async function select(topic) {
    request.current++;
    setBusy(false);
    setAnswer({topic, source:'Match facts'});
    if (team !== 'Australia') return;
    const id = request.current;
    guideRequest ??= fetch('/fan-guide.json').then(r => r.ok ? r.json() : {}).catch(() => ({}));
    const approved = (await guideRequest)?.[moment.id]?.[topic];
    if (approved && request.current === id) setAnswer({topic, approved, source:'Reviewed AI explanation'});
  }
  async function ask(e) {
    e.preventDefault();
    const question = input.trim();
    if (!question || busy) return;
    const id = ++request.current;
    setBusy(true);
    let result = {topic:localTopic(question, facts), source:'Match facts'};
    try {
      const response = await fetch('/api/chat', {method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({question, team, context:{id:moment.id}})});
      if (response.ok && response.headers.get('content-type')?.includes('json')) {
        const data = await response.json();
        if (data.topic === null || Object.hasOwn(facts, data.topic)) {
          result = {topic:data.topic, source:data.source === 'AI-selected match facts' ? data.source : 'Match facts'};
        }
      }
    } catch { /* Static previews can always use the checkpoint facts. */ }
    if (id === request.current) {
      setAnswer(result);
      setBusy(false);
    }
  }
  return <details><summary>Ask about this moment</summary>
    <div className="choices">{Object.keys(facts).map(label =>
      <button key={label} aria-pressed={answer?.topic === label} onClick={() => select(label)}>{label}</button>)}</div>
    <form className="chatbot-form" onSubmit={ask}>
      <input className="chatbot-input" aria-label="Your question" placeholder="Ask about this moment…" maxLength={questionLimit}
        value={input} onChange={e => setInput(e.target.value)} />
      <button className="chatbot-send" disabled={busy || !input.trim()}>{busy ? 'Asking…' : 'Ask'}</button>
    </form>
    {answer && <div className="response" aria-live="polite"><strong>{answer.source}</strong>
      <p>{answer.approved || facts[answer.topic] || 'This checkpoint covers the score and the semifinal stakes. Try a suggested question.'}</p></div>}
  </details>;
}

import { perspectives, changesBetween, ball71, cutoff, winnerOfBangladeshChase } from './replay.mjs';

const choices = ['Cheer', 'Worry', 'A bit of both'];
const responses = {
  'first-four': ['Go on, cheer. With one eye on the clock.', 'Fair. There’s a catch.', 'That’s the strange part.'],
  'second-four': ['You can let that one out.', 'You can relax about the timing.', 'This time, the four helps.'],
};
const teams = [
  { name: 'Bangladesh', open: 'M71 155 V129 Q71 110 90 104 L199 69 Q211 65 211 49 V11', closed: 'M71 155 V129 Q71 110 90 104 L144 87', x: 144 },
  { name: 'Australia', open: 'M240 155 V7', closed: 'M240 155 V87', x: 240 },
  { name: 'Afghanistan', open: 'M409 155 V129 Q409 110 390 104 L281 69 Q269 65 269 49 V11', closed: 'M409 155 V129 Q409 110 390 104 L336 87', x: 336 },
];
const sourceNames = {
  icc: 'ICC match report',
  balls: 'Ball-by-ball record',
  rain: 'Rain revision',
  rules: 'ICC playing conditions',
  standings: 'ICC standings',
  scenarios: 'Cricket Australia scenarios',
};

function routeReason(name, result, winner) {
  if (result.open[name]) return '';
  if (!winner) return 'Too late to qualify';
  if (winner === 'Bangladesh') return 'Did not qualify';
  return name === 'Bangladesh' ? 'Match lost' : 'Bangladesh lost';
}

function RouteMap({ result, winner, team }) {
  return (
    <figure className="illustration" aria-label="Three routes to the semifinal seat">
      <div className="seat">
        <img src="/seat.webp" alt="A folding green stadium seat stamped SEMIFINAL and 01" width="540" height="680" />
      </div>
      <svg className="routes" viewBox="0 0 480 158" preserveAspectRatio="none" aria-hidden="true">
        {teams.map(({ name, open, closed, x }) => {
          const active = result.open[name];
          const ink = name.toLowerCase();
          return (
            <g className={ink} key={name}>
              <path id={`path-${name}`} className={`route ${ink}${active ? '' : ' closed'}`} d={active ? open : closed} />
              <circle id={`end-${name}`} cx={x} cy="87" r="5" visibility={active ? 'hidden' : 'visible'} />
            </g>
          );
        })}
      </svg>
      <div className="endpoints" aria-hidden="true">
        {teams.map(({ name }) => <span key={name}>{routeReason(name, result, winner)}</span>)}
      </div>
      <figcaption className="teams">
        {teams.map(({ name }) => (
          <div className={name.toLowerCase()} key={name}>
            <strong>{name}</strong>
            <span>{name === team ? (result.qualifier === team ? 'Your team · Qualified' : 'Your team') : name === result.qualifier ? 'Qualified' : winner ? 'Finished' : 'Playing'}</span>
            <span className="sr-only">{routeReason(name, result, winner) || (!winner ? 'Route open' : '')}</span>
          </div>
        ))}
      </figcaption>
    </figure>
  );
}

function Maths({ moment, result }) {
  return (
    <details id="maths">
      <summary>Show the maths</summary>
      <div id="maths-content">
        <p>An over is six legal balls. 12.1 means 12 overs and one ball, or 73 legal balls.</p>
        <p>A Bangladesh win would leave three teams tied on points and wins. Net run rate breaks that tie by comparing how fast teams scored with how fast their opponents scored.</p>
        <p>
          A finish on exactly {moment.target} qualifies Bangladesh through {overs(result.ordinaryCutoff)} overs ({result.ordinaryCutoff} legal balls).
          A full winning six can take them to {moment.target + 5} and extend that limit to {overs(result.boundaryCutoff)} overs ({result.boundaryCutoff} legal balls).
        </p>
        {moment.target === 114 && <p>After the rain, Afghanistan are credited with 113 in 114 balls for the group tiebreaker. Extra deliveries can add runs without using a legal ball.</p>}
        {moment.winner && <p>Bangladesh finished on 105. The rain-adjusted par score was 113.</p>}
        <p>
          Match sources (may reveal the result){' '}
          {moment.source.map((key, index) => (
            <React.Fragment key={key}>
              {index > 0 && ' · '}
              <a href={sources[key]} target="_blank" rel="noreferrer">{sourceNames[key]}</a>
            </React.Fragment>
          ))}
        </p>
      </div>
    </details>
  );
}

const storyPositions = moments.map(moment => frameFor(moment.frameId).position);
const beforePlay = {id: 'pre-match', event: 'Before play', title: 'One match for the last seat.'};

function storyAt(frame, index) {
  const match = frame.stream.match;
  if (!match) return beforePlay;
  const story = moments[index];
  if (story?.frameId === match.id) return story;
  return {...match, event: 'Chase in progress', title: 'Bangladesh chase the target.', source: ['balls']};
}

function Replay({ hidden, team, setTeam, intelligence, pulseOpen, setPulseOpen }) {
  const [position, setPosition] = useState(storyPositions[0]);
  const [playing, setPlaying] = useState(false);
  const [intervalMs, setIntervalMs] = useState(1000);
  const [selections, setSelections] = useState({});
  const timedStarted = useRef(false);
  const heading = useRef(null);
  const explanation = useRef(null);
  const pendingFocus = useRef(null);
  const frame = frames[position];
  const index = storyPositions.findLastIndex(value => value <= position);
  const backIndex = storyPositions[index] === position ? index - 1 : index;
  const current = storyAt(frame, index);
  const preMatch = current === beforePlay;
  const result = preMatch ? {open: {Australia: true, Bangladesh: true, Afghanistan: true}} : state(current);
  const selection = selections[team + current.id];
  const revealed = !current.choice || selection !== undefined;
  const changes = preMatch ? [] : changesBetween(current.id === 'turn' ? ball71 : moments[index - 1], current);
  const turningPoint = current.id === 'turn' && result.matchOpen;
  const stakes = preMatch ? '' : fanGuide(current, team)['Who needs to win?'];
  const approved = team === 'Australia' && explanations[current.id];
  const currentMatchId = frame.stream.match?.id ?? 'before-play';
  const active = intelligence.enabled && intelligence.active?.team === team && intelligence.active.matchId === currentMatchId
    ? intelligence.active : null;
  const copy = approved || (team === 'Australia' && current.frameId ? fallback(current, result) : stakes);
  const scheduledCopy = active?.trigger === 'time' && active.kind !== 'result'
    ? `${active.kind === 'fixture' ? active.headline : active.why} ${active.watch}` : null;
  const historyNow = intelligence.historyAt(frame, team);

  useLayoutEffect(() => {
    if (pendingFocus.current === heading) {
      heading.current?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    } else {
      pendingFocus.current?.current?.focus();
    }
    pendingFocus.current = null;
  });

  useEffect(() => {
    if (hidden || !playing || !revealed || position >= frames.length - 1) return;
    const timer = setTimeout(() => {
      let next = frames[position + 1];
      intelligence.visit(next, team, 'timed');
      if (next.event.kind === 'delivery' && frames[next.position + 1]?.event.kind === 'result') {
        next = frames[next.position + 1];
        intelligence.visit(next, team, 'timed');
      }
      setPosition(next.position);
      if (next.id === 'ball-72' || next.position === frames.length - 1) setPlaying(false);
    }, active?.trigger === 'time' ? Math.max(intervalMs, 2700) : intervalMs);
    return () => clearTimeout(timer);
  }, [position, playing, intervalMs, hidden, revealed, team]);

  useEffect(() => {
    if (hidden) setPlaying(false);
  }, [hidden]);

  function makeCall(choice) {
    pendingFocus.current = explanation;
    setSelections({ ...selections, [team + current.id]: choice });
  }

  function goTo(nextIndex) {
    pendingFocus.current = heading;
    const next = frames[storyPositions[nextIndex]];
    setPlaying(false);
    intelligence.leave();
    if (next.position > position) intelligence.visit(next, team);
    setPosition(next.position);
  }

  function restart() {
    setSelections({});
    timedStarted.current = false;
    intelligence.reset();
    goTo(0);
  }

  function togglePlayback() {
    if (!playing && position === storyPositions[0] && !timedStarted.current) {
      const opening = frameFor('pre-match');
      intelligence.leave();
      intelligence.visit(opening, team, 'timed');
      setPosition(opening.position);
    }
    timedStarted.current = true;
    setPlaying(!playing);
  }

  if (hidden) return null;

  // ID-tracked unread count for the Pulse indicator
  if (!Replay._seenIds) Replay._seenIds = new WeakMap();
  if (!Replay._seenIds.has(intelligence)) Replay._seenIds.set(intelligence, new Set());
  const seenSet = Replay._seenIds.get(intelligence);
  if (pulseOpen) historyNow.forEach(item => seenSet.add(item.id));
  const pulseUnread = historyNow.filter(item => !seenSet.has(item.id)).length;

  return (
    <main className={`programme${index > 0 ? ' in-progress' : ''}`}>
      <header className="masthead">
        <span>Men's T20 World Cup <b>2024</b></span>
        <PulseIndicator
          active={active}
          enabled={intelligence.enabled}
          unreadCount={pulseUnread}
          open={pulseOpen}
          onToggle={() => setPulseOpen(o => !o)}
        />
        <span className="edition">Historical replay</span>
      </header>
      <PulsePanel
        open={pulseOpen}
        onClose={() => setPulseOpen(false)}
        active={active}
        history={historyNow}
        updatesEnabled={intelligence.enabled}
        onUpdatesChange={v => { intelligence.setEnabled(v); }}
      />
      <div className="spread">
        <section className="cover" aria-labelledby="cover-title">
          <h1 id="cover-title">One seat left</h1>
          <p className="deck">Three teams, one semifinal seat.<br />{team === 'Australia' ? 'Your team is watching.' : 'Your team is playing.'}</p>
          <RouteMap team={team} result={result} winner={current.winner} />
        </section>
        <section className="replay" aria-label="Match replay">
          <div className="position">{index < 0 ? preMatch ? 'Pre-match' : 'Opening chase' : `Moment ${index + 1} of ${moments.length}`}</div>
          <div className="match" id="match" data-checkpoint={frame.id}>
            {preMatch ? <strong>Afghanistan v Bangladesh</strong> : <>
              <strong>BAN {current.runs}/{current.wickets} · {overs(current.balls)} overs</strong>
              <span>Target {current.target} · {current.quota / 6} overs</span>
            </>}
          </div>
          <div className="moment" id="moment" data-trigger-kind={active?.trigger} data-insight-id={active?.id}>
            <PulseKicker active={Boolean(active)} deliveryId={active?.id}>
              {frame.event.kind === 'clock' && active?.trigger === 'time' ? active.label : current.event}
            </PulseKicker>
            <h2 ref={heading} tabIndex={-1}>{current.title}</h2>
            {turningPoint && (
              <>
                <p className="seat-closed">Their semifinal route is closed.</p>
                <p className="condition">{team === 'Australia' ? result.australiaCondition : stakes}</p>
              </>
            )}
            {current.choice && (
              <>
                <p className="prompt">Bangladesh just scored four. If you support {team}, do you cheer?</p>
                <div className="choices" role="group" aria-label="Make your call">
                  {choices.map((choice, i) => (
                    <button key={choice} type="button" aria-pressed={selection === i} onClick={() => makeCall(i)}>{choice}</button>
                  ))}
                </div>
              </>
            )}
            {revealed && (
              <div ref={explanation} tabIndex={-1} className={current.choice ? 'response' : 'explanation'}>
                {current.choice && <strong>{team === 'Australia' ? responses[current.id][selection] : 'Following ' + team}</strong>}
                <p>{preMatch ? scheduledCopy || 'Three teams are in contention for the remaining semifinal place.'
                  : scheduledCopy || (turningPoint && team !== 'Australia' ? fanGuide(current, team)['What does the score mean?'] : copy)}</p>
              </div>
            )}
          </div>
          <div className="actions">
            {revealed && !current.winner && <button id="next" className="primary" type="button" onClick={() => goTo(index + 1)}>Next moment <span aria-hidden="true">→</span></button>}
            <div className="utility">
              <button id="back" type="button" disabled={backIndex < 0} onClick={() => goTo(backIndex)}>← Back</button>
              <button id="restart" type="button" disabled={position === storyPositions[0] && !revealed} onClick={restart}>Restart</button>
            </div>
          </div>
          <label className="following">Following <select value={team} onChange={e => setTeam(e.target.value)}>
            {perspectives.map(name => <option key={name}>{name}</option>)}</select></label>
          <nav className="match-links" aria-label="Explore this match">
            <a href="#endings">What if Bangladesh wins either way? <span aria-hidden="true">↗</span></a>
            {turningPoint && <a href="#ball-71">Rewind one ball <span aria-hidden="true">↶</span></a>}
            <a href="#solution">The Solution <span aria-hidden="true">↗</span></a>
          </nav>
          <ProactiveReplayControls playing={playing} intervalMs={intervalMs} onTogglePlayback={togglePlayback}
            onIntervalChange={setIntervalMs} canPlay={position < frames.length - 1} />
          {!preMatch && <AskMoment key={team + current.id} moment={current} team={team} />}
          {!preMatch && revealed && <details><summary>Behind the explanation</summary>
            <p><strong>Match rules.</strong> {changes.join(' · ') || (index ? 'Qualification routes remain open as before.' : 'Opening checkpoint.')} {stakes}</p>
            <p><strong>Context.</strong> Following {team} at {current.runs}/{current.wickets} after {current.balls} legal balls. Target {current.target}.</p>
            <p><strong>Replay wording.</strong> {approved ? 'Model-written copy approved in the offline evaluation.' : 'Computed from the match facts.'} Typed questions select from the available checkpoint evidence.</p>
            <p><strong>Pulse decisions.</strong> View observed delivery, suppression and inference decisions under Pulse diagnostics on The Solution page.</p>
          </details>}
          {!preMatch && revealed && <Maths key={current.id} moment={current} result={result} />}
        </section>
      </div>
      <footer><span>Arnos Vale, St Vincent</span><span>24–25 June 2024</span></footer>
    </main>
  );
}

function Endings() {
  const [score, setScore] = useState(116);
  const lastBall = cutoff(116, 120, score);
  return <>
    <div className="study-heading">
      <h1>Two endings</h1>
      <p className="deck">What if Bangladesh wins either way?</p>
    </div>
    <p>Imagine two finishes from the first four, before the rain. Bangladesh score the same total in both. Only the last ball changes.</p>
    <fieldset><legend>Choose Bangladesh’s winning score</legend>
      <div className="choices">{[116,119,121].map(n => <button key={n} aria-pressed={score === n} onClick={() => setScore(n)}>{n} runs</button>)}</div>
    </fieldset>
    <div className="endings" aria-live="polite">{[lastBall,lastBall + 1].map((balls,i) =>
      <section key={i}><p className="event">{i ? 'One ball later' : 'Fast finish'}</p>
        <p>{score} runs in <strong>{balls} balls</strong></p>
        <h2>{winnerOfBangladeshChase(score,balls,116,120)}</h2><p>takes the semifinal seat</p>
      </section>)}</div>
    <p>Both endings give Bangladesh the match. Taking one more ball gives Australia the semifinal seat.</p>
    <a className="study-back" href="#replay">Back to the replay</a>
  </>;
}

function BallReview({balls, team, active}) {
  const moment = balls === 71 ? ball71 : moments[2];
  const result = state(moment);
  return <>
    <div className="study-heading">
      <h1>One ball apart</h1>
      <p className="deck">Can Bangladesh still take the seat?</p>
    </div>
    <div className="spread ball-spread">
      <RouteMap team={team} result={result} />
      <div className="replay">
        <div className="match" data-checkpoint={`ball-${balls}`}>Bangladesh {moment.runs}/{moment.wickets} · {overs(balls)} overs · Target {moment.target}</div>
        <div className="study-copy" data-trigger-kind={active?.trigger} data-insight-id={active?.id}>
          <PulseKicker active={Boolean(active)} deliveryId={active?.id}>{balls === 71 ? 'Ball 71 · Tanzim takes a single' : 'Ball 72 · Litton scores nothing'}</PulseKicker>
          <h2>{result.bangladeshOpen ? 'The route is still open.' : 'The route is closed.'}</h2>
          <p>{result.bangladeshOpen ? 'One extraordinary finish still works: extra deliveries without using another legal ball, then a winning six on a no-ball to finish on 119.'
            : team === 'Bangladesh' ? 'Even a winning six can no longer get Bangladesh into the semifinal. Bangladesh can still win the match.'
            : 'Even a winning six can no longer get Bangladesh into the semifinal. A Bangladesh win now sends Australia through.'}</p>
        </div>
        <a className="primary" href={balls === 71 ? '#ball-72' : '#ball-71'}>{balls === 71 ? 'Play the next ball →' : '← Rewind one ball'}</a>
        <p>{result.runsNeeded} runs still needed to win the match. {result.ballsLeft} balls left.</p>
        <a className="study-back" href="#replay">Back to the replay</a>
        <p>{changesBetween(balls === 71 ? moments[1] : ball71, moment).join(' · ') || 'Qualification routes unchanged.'}</p>
        <Maths moment={moment} result={result} />
      </div>
    </div>
  </>;
}

function App() {
  const [team, setTeam] = useState('Australia');
  const [route, setRoute] = useState(window.location.hash);
  const [pulseOpen, setPulseOpen] = useState(false);
  const page = useRef(null);
  const previousRoute = useRef(null);
  const intelligence = useProactive();
  React.useEffect(() => {
    const navigate = () => setRoute(window.location.hash);
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);
  const reviewingBall = route === '#ball-71' || route === '#ball-72';
  const exploring = reviewingBall || route === '#endings' || route === '#solution';
  useLayoutEffect(() => {
    if (previousRoute.current !== route) {
      intelligence.leave();
      setPulseOpen(false);
      if (previousRoute.current === '#ball-71' && route === '#ball-72') intelligence.visit(frameFor('ball-72'), team);
      previousRoute.current = route;
    }
    if (!route) return;
    const title = exploring ? page.current?.querySelector('h1') : document.querySelector('#moment h2');
    title?.setAttribute('tabindex','-1');
    title?.focus({preventScroll:true});
    window.scrollTo(0,0);
  },[route, exploring]);
  const studyActive = route === '#ball-72' && intelligence.active?.team === team && intelligence.active.matchId === 'ball-72'
    ? intelligence.active : null;
  // Study page needs its own open state for the PulsePanel
  const studyLastFrame = frames[frames.length - 1]; // all history visible on study pages
  const studyHistory = intelligence.historyAt(studyLastFrame, team);
  const studyPulseActive = intelligence.enabled && intelligence.active?.team === team
    ? intelligence.active : null;
  return <><PulseStatus announcement={intelligence.announcement} />
    <Replay team={team} setTeam={name => { intelligence.leave(); setTeam(name); }} hidden={exploring} intelligence={intelligence} pulseOpen={pulseOpen} setPulseOpen={setPulseOpen} />{exploring &&
    <main className="programme study" ref={page}>
      <header className="masthead">
        <a href="#replay">← One Seat Left</a>
        <PulseIndicator
          active={studyPulseActive}
          enabled={intelligence.enabled}
          unreadCount={0}
          open={pulseOpen}
          onToggle={() => setPulseOpen(o => !o)}
        />
        <span className="edition">Historical replay</span>
      </header>
      <PulsePanel
        open={pulseOpen}
        onClose={() => setPulseOpen(false)}
        active={studyPulseActive}
        history={studyHistory}
        updatesEnabled={intelligence.enabled}
        onUpdatesChange={v => { intelligence.setEnabled(v); }}
      />
      <div className={reviewingBall ? 'study-content ball-study' : 'study-content'}>
        {route === '#solution' ? <Solution metrics={intelligence.metrics} decisions={intelligence.decisions} /> : route === '#endings'
          ? <Endings /> : <BallReview team={team} balls={route === '#ball-71' ? 71 : 72} active={studyActive} />}
      </div>
    </main>}</>;
}

createRoot(document.getElementById('root')).render(<App />);
