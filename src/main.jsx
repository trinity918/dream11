import React, { useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { fallback, moments, overs, sources, state } from './replay.mjs';
import explanations from './explanations.json';
import './style.css';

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
  return winner ? (name === 'Bangladesh' ? 'Match lost' : 'Bangladesh lost') : 'Too late to qualify';
}

function RouteMap({ result, winner }) {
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
            <span>{name === 'Australia' ? 'Your team' : name === winner ? 'Qualified' : winner ? 'Finished' : 'Playing'}</span>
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
        {moment.target === 114 && <p>After the rain, Afghanistan are credited with 113 in 114 balls for the group tiebreaker. After 71 legal balls, Bangladesh still had a mathematical chance with extra deliveries and a winning six. At 72, that chance was gone.</p>}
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

function Replay() {
  const [index, setIndex] = useState(0);
  const [selections, setSelections] = useState({});
  const heading = useRef(null);
  const explanation = useRef(null);
  const pendingFocus = useRef(null);
  const current = moments[index];
  const result = state(current);
  const selection = selections[current.id];
  const revealed = !current.choice || selection !== undefined;
  const turningPoint = current.id === 'turn';
  const copy = explanations[current.id] || fallback(current, result);

  useLayoutEffect(() => {
    if (pendingFocus.current === heading) {
      heading.current?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    } else {
      pendingFocus.current?.current?.focus();
    }
    pendingFocus.current = null;
  });

  function makeCall(choice) {
    pendingFocus.current = explanation;
    setSelections({ ...selections, [current.id]: choice });
  }

  function goTo(nextIndex) {
    pendingFocus.current = heading;
    setIndex(nextIndex);
  }

  function restart() {
    setSelections({});
    goTo(0);
  }

  return (
    <main className={`programme${index > 0 ? ' in-progress' : ''}`}>
      <header className="masthead">
        <span>Men’s T20 World Cup <b>2024</b></span>
        <span className="edition">Historical replay</span>
      </header>
      <div className="spread">
        <section className="cover" aria-labelledby="cover-title">
          <h1 id="cover-title">One seat left</h1>
          {index === 0 && <p className="deck">Three teams can still reach the semifinal.<br />Two are playing tonight. Yours is watching.</p>}
          <RouteMap result={result} winner={current.winner} />
        </section>
        <section className="replay" aria-label="Match replay">
          <div className="position">Moment {index + 1} of {moments.length}</div>
          <div className="match" id="match">
            <strong>BAN {current.runs}/{current.wickets} · {overs(current.balls)} overs</strong>
            <span>Target {current.target} · {current.quota / 6} overs</span>
          </div>
          <div className="moment" id="moment">
            <p className="event">{current.event}</p>
            <h2 ref={heading} tabIndex={-1}>{current.title}</h2>
            {turningPoint && (
              <>
                <p className="seat-closed">Their semifinal route is closed.</p>
                <p className="condition">{result.australiaCondition}</p>
              </>
            )}
            {current.choice && (
              <>
                <p className="prompt">Bangladesh just scored four. If you support Australia, do you cheer?</p>
                <div className="choices" role="group" aria-label="Make your call">
                  {choices.map((choice, i) => (
                    <button key={choice} type="button" aria-pressed={selection === i} onClick={() => makeCall(i)}>{choice}</button>
                  ))}
                </div>
              </>
            )}
            {revealed && (
              <div ref={explanation} tabIndex={-1} className={current.choice ? 'response' : 'explanation'}>
                {current.choice && <strong>{responses[current.id][selection]}</strong>}
                <p>{copy}</p>
              </div>
            )}
          </div>
          <div className="actions">
            {revealed && !current.winner && <button id="next" className="primary" type="button" onClick={() => goTo(index + 1)}>Next moment <span aria-hidden="true">→</span></button>}
            <div className="utility">
              <button id="back" type="button" disabled={index === 0} onClick={() => goTo(index - 1)}>← Back</button>
              <button id="restart" type="button" disabled={index === 0 && !revealed} onClick={restart}>Restart</button>
            </div>
          </div>
          {revealed && <Maths key={current.id} moment={current} result={result} />}
        </section>
      </div>
      <footer><span>Arnos Vale, St Vincent</span><span>24–25 June 2024</span></footer>
    </main>
  );
}

createRoot(document.getElementById('root')).render(<Replay />);
