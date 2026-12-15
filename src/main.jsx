import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { fallback, moments, overs, sources, state } from './replay.mjs';
import explanations from './explanations.json';
import './style.css';
import { Solution } from './Solution.jsx';
import { LiveApp } from './LiveApp.jsx';
import { fanGuide, questionLimit } from './fan-guide.mjs';
import { askAboutMoment, reviewedAnswer } from './ask.mjs';
import { frameFor, frames } from './event-stream.mjs';
import { ProactiveReplayControls, Pulse, PulseKicker, PulseStatus } from './ProactiveReplay.jsx';
import { useProactive } from './use-proactive.mjs';
import { RouteMap } from './RouteMap.jsx';
import { Endings, FanViewsPage, QualificationPage, ScenarioLab, UserJourneyPage } from './pages.jsx';
import { EditionSlot, NextSection, SectionStrip } from './Navigation.jsx';

function AskMoment({ moment, team }) {
  const facts = fanGuide(moment, team);
  const [input, setInput] = useState('');
  const [answer, setAnswer] = useState(null);
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  async function select(topic) {
    const id = ++request.current;
    setBusy(false);
    setAnswer({topic, source:'Match facts'});
    if (team !== 'Australia') return;
    const approved = await reviewedAnswer(moment.id, topic);
    if (approved && request.current === id) setAnswer({topic, approved, source:'Reviewed AI explanation'});
  }
  async function ask(e) {
    e.preventDefault();
    const question = input.trim();
    if (!question || busy) return;
    const id = ++request.current;
    setBusy(true);
    const result = await askAboutMoment({question, moment, team});
    if (id === request.current) {
      setAnswer({topic:result.topic, approved:result.source === 'Reviewed AI explanation' ? result.text : undefined, source:result.source});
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

import { perspectives, changesBetween, ball71 } from './replay.mjs';

const choices = ['Cheer', 'Worry', 'A bit of both'];
const responses = {
  'first-four': ['Keep an eye on the clock.', 'The risk is the pace of the chase.', 'Both reactions make sense.'],
  'second-four': ['This time, the four helps.', 'The deadline has passed.', 'Only the match result matters now.'],
};
const sourceNames = {
  icc: 'ICC match report',
  balls: 'Ball-by-ball record',
  rain: 'Rain revision',
  rules: 'ICC playing conditions',
  standings: 'ICC standings',
  scenarios: 'Cricket Australia scenarios',
};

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

function Replay({ hidden, team, setTeam, intelligence, masthead, position, setPosition }) {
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

  return (
    <main className={`programme${index > 0 ? ' in-progress' : ''}`}>
      {masthead}
      <div className="spread">
        <section className="cover" aria-labelledby="cover-title">
          <h1 id="cover-title">One seat left</h1>
          <p className="deck">Resolving ambiguity in sport<br />through contextual inference.</p>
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
                <p>{preMatch ? 'Australia have played their last group match. Afghanistan and Bangladesh will decide who goes through.'
                  : turningPoint && team !== 'Australia' ? fanGuide(current, team)['What does the score mean?'] : copy}</p>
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
            <a href="#architecture">How it works <span aria-hidden="true">↗</span></a>
          </nav>
          <ProactiveReplayControls playing={playing} intervalMs={intervalMs} onTogglePlayback={togglePlayback}
            onIntervalChange={setIntervalMs} canPlay={position < frames.length - 1} />
          {!preMatch && <AskMoment key={team + current.id} moment={current} team={team} />}
          {!preMatch && revealed && <details><summary>Behind the explanation</summary>
            <p><strong>Match rules.</strong> {changes.join(' · ') || (index ? 'Qualification routes remain open as before.' : 'Opening checkpoint.')} {stakes}</p>
            <p><strong>Context.</strong> Following {team} at {current.runs}/{current.wickets} after {current.balls} legal balls. Target {current.target}.</p>
            <p><strong>How we know.</strong> {approved ? 'We checked this explanation against the match record.' : 'The qualification rules determine which finishes are still possible.'} Answers use only the facts available at this point in the replay.</p>
          </details>}
          {!preMatch && revealed && <Maths key={current.id} moment={current} result={result} />}
        </section>
        {index === 0 && <aside className="cover-note" aria-label="Why this match matters">
          <p><strong>Rain can change a target. An injury can change who bats next.</strong> What does that mean for your team?</p>
          <p>When rain shortens Bangladesh’s chase against Afghanistan, even Australia’s semifinal hopes hang on how quickly Bangladesh can win.</p>
          <p><strong>Pulse</strong> checks the revised target against the qualification rules. If your team’s path changes, you get an alert explaining what to watch for next.</p>
        </aside>}
      </div>
      <NextSection route="#replay" />
      <footer><span>Arnos Vale, St Vincent</span><span>24–25 June 2024</span></footer>
    </main>
  );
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

class PageBoundary extends React.Component {
  constructor(props) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidUpdate(previous) { if (previous.route !== this.props.route && this.state.failed) this.setState({ failed: false }); }
  render() {
    if (!this.state.failed) return this.props.children;
    return <div className="study-heading"><h1>Something went wrong</h1>
      <p className="deck">This section could not be shown. <a href="#replay">Return to the replay</a>.</p></div>;
  }
}

function Overview({masthead, team}) {
  return <main className="programme overview">
    {masthead}
    <div className="spread">
      <section className="cover">
        <h1>One seat left</h1>
        <p className="deck">Resolving ambiguity in sport<br />through contextual inference.</p>
        <a className="primary overview-cta" href="#live">Explore the Live App <span aria-hidden="true">→</span></a>
        <RouteMap team={team} result={state(moments[0])} />
      </section>
      <section className="replay overview-copy">
        <p className="event">Three teams · One semifinal place</p>
        <h2>Bangladesh hit a four. Should Australia cheer?</h2>
        <p>Australia have finished playing. They need Bangladesh to beat Afghanistan. But if Bangladesh win too quickly, they take Australia’s place in the semifinal.</p>
        <h3>What the score leaves out</h3>
        <p>Rain can shorten a chase. An injury can bring a batter in early. The question for a fan is always the same. <strong>What does that change for my team?</strong></p>
        <h3>How Pulse answers</h3>
        <p>Follow a team. Pulse checks the score, the revised target and the qualification rules after each delivery. When the outcome you need changes, it tells you why and what to watch next.</p>
        <nav className="match-links" aria-label="Explore the story">
          <a href="#replay">Play the five key moments ↗</a>
          <a href="#journey">User journey ↗</a>
        </nav>
      </section>
    </div>
    <footer><span>Arnos Vale, St Vincent</span><span>24–25 June 2024</span></footer>
  </main>;
}

function Masthead({ pulse, home, route, contentsOpen, onContents, onCloseContents }) {
  return (
    <>
      <header className="masthead">
        <span>Men's T20 World Cup <b>2024</b></span>
        {pulse}
        <EditionSlot route={route} open={contentsOpen} onToggle={onContents} onClose={onCloseContents} />
      </header>
      <SectionStrip route={route} />
    </>
  );
}

const studyRoutes = ['#ball-71', '#ball-72', '#endings', '#solution', '#journey', '#qualification', '#intelligence', '#lab', '#architecture'];

function App() {
  const [team, setTeam] = useState('Australia');
  const [route, setRoute] = useState(window.location.hash);
  const [panel, setPanel] = useState(null);
  const [pulseQuestion, setPulseQuestion] = useState('');
  const [pulseAnswer, setPulseAnswer] = useState(null);
  const [pulseDemo, setPulseDemo] = useState(true);
  const pulseOpen = panel === 'pulse';
  const [position, setPosition] = useState(storyPositions[0]);
  const page = useRef(null);
  const previousRoute = useRef(null);
  const intelligence = useProactive();
  React.useEffect(() => {
    const navigate = () => setRoute(window.location.hash);
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);
  const reviewingBall = route === '#ball-71' || route === '#ball-72';
  const exploring = studyRoutes.includes(route);
  const overview = !route || route === '#overview';
  const live = route === '#live';
  useLayoutEffect(() => {
    if (previousRoute.current !== route) {
      intelligence.leave();
      setPanel(null);
      if (previousRoute.current === '#ball-71' && route === '#ball-72') intelligence.visit(frameFor('ball-72'), team);
      previousRoute.current = route;
    }
    window.scrollTo(0,0);
    if (!route || (route === '#replay' && !document.activeElement.closest('main'))) return;
    const title = exploring ? page.current?.querySelector('h1') : document.querySelector(overview || live ? 'main h1' : '#moment h2');
    title?.setAttribute('tabindex','-1');
    title?.focus({preventScroll:true});
  },[route, exploring]);
  const replayFrame = frames[position];
  const replayIndex = storyPositions.findLastIndex(value => value <= position);
  const replayCurrent = storyAt(replayFrame, replayIndex);
  const replayMatchId = replayFrame.stream.match?.id ?? 'before-play';
  const replayActive = intelligence.enabled && intelligence.active?.team === team && intelligence.active.matchId === replayMatchId
    ? intelligence.active : null;
  const replayHistory = intelligence.historyAt(replayFrame, team);
  const furthest = useRef(-1);
  furthest.current = Math.max(furthest.current, replayIndex);
  const reached = new Set(moments.slice(0, furthest.current + 1).map(moment => moment.id));
  if (furthest.current >= 2) reached.add('ball-71');
  const studyActive = route === '#ball-72' && intelligence.active?.team === team && intelligence.active.matchId === 'ball-72'
    ? intelligence.active : null;
  const studyFrame = route === '#ball-71' ? frameFor('ball-71') : frames[frames.length - 1];
  const studyHistory = intelligence.historyAt(studyFrame, team);
  const studyPulseActive = intelligence.enabled && intelligence.active?.team === team
    ? intelligence.active : null;
  const studyMoment = route === '#ball-71' ? ball71
    : route === '#ball-72' ? moments[2]
    : route === '#endings' ? moments[0]
    : replayCurrent;
  const visibleHistory = exploring ? studyHistory : replayHistory;
  const seenIds = useRef(new Set());
  if (intelligence.history.length === 0) seenIds.current.clear();
  if (pulseOpen) visibleHistory.forEach(item => seenIds.current.add(item.id));
  const pulseUnread = visibleHistory.filter(item => !seenIds.current.has(item.id)).length;
  const closePulse = useCallback(() => setPanel(p => p === 'pulse' ? null : p), []);
  const closeContents = useCallback(() => setPanel(p => p === 'contents' ? null : p), []);
  const pulse = <Pulse
    open={pulseOpen}
    onToggle={() => setPanel(p => p === 'pulse' ? null : 'pulse')}
    onClose={closePulse}
    active={exploring ? studyPulseActive : replayActive}
    history={visibleHistory}
    unreadCount={pulseUnread}
    updatesEnabled={intelligence.enabled}
    onUpdatesChange={intelligence.setEnabled}
    moment={exploring ? studyMoment : replayCurrent}
    team={team}
    question={pulseQuestion}
    setQuestion={setPulseQuestion}
    answer={pulseAnswer}
    setAnswer={setPulseAnswer}
    demoEnabled={pulseDemo}
    onDemoChange={setPulseDemo}
  />;
  const masthead = home => <Masthead pulse={overview ? null : pulse} home={home} route={route || '#overview'} contentsOpen={panel === 'contents'}
    onContents={() => setPanel(p => p === 'contents' ? null : 'contents')} onCloseContents={closeContents} />;
  return <><PulseStatus announcement={intelligence.announcement} />
    <Replay
      team={team}
      setTeam={name => { intelligence.leave(); setPulseAnswer(null); setTeam(name); }}
      hidden={exploring || overview || live}
      intelligence={intelligence}
      masthead={masthead(false)}
      position={position}
      setPosition={setPosition}
    />
    {overview && <Overview masthead={masthead(true)} team={team} />}
    {live && <LiveApp team={team} onTeam={name => {setTeam(name); setPulseAnswer(null);}}/>}
    {exploring &&
    <main className="programme study" ref={page}>
      {masthead(true)}
      <div className={reviewingBall ? 'study-content ball-study' : 'study-content'}>
        <PageBoundary route={route}>
        {route === '#solution' || route === '#architecture' ? <Solution metrics={intelligence.metrics} decisions={intelligence.decisions} />
          : route === '#endings' ? <Endings />
          : route === '#journey' ? <UserJourneyPage />
          : route === '#qualification' ? <QualificationPage team={team} reached={reached} />
          : route === '#intelligence' ? <FanViewsPage team={team} reached={reached} />
          : route === '#lab' ? <ScenarioLab />
          : <BallReview team={team} balls={route === '#ball-71' ? 71 : 72} active={studyActive} />}
        </PageBoundary>
      </div>
      <NextSection route={route} />
      <footer><span>Arnos Vale, St Vincent</span><span>24–25 June 2024</span></footer>
    </main>}
  </>;
}

createRoot(document.getElementById('root')).render(<App />);
