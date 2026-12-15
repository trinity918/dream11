import React, {useRef, useState} from 'react';
import {frames} from './event-stream.mjs';
import {overs, perspectives} from './replay.mjs';
import {eventName, stakesFor} from './live-timeline.mjs';
import {useMatchTimeline} from './use-match-timeline.mjs';
import {LiveArchitecture} from './LiveArchitecture.jsx';
import './live-app.css';

const icons = {
  Restart: 'M3 5v6h6 M3 11a9 9 0 1 1 2 7',
  'Previous event': 'M5 4v16 M19 5L8 12l11 7Z',
  'Next event': 'M19 4v16 M5 5l11 7-11 7Z',
  Pause: 'M8 5v14M16 5v14',
  Play: 'M6 4l13 8-13 8Z',
  'Mute Pulse': 'M5 17h14l-1.5-3V10a5.5 5.5 0 0 0-11 0v4Z M10 20q2 2 4 0 M12 3v1',
  'Unmute Pulse': 'M3 3l18 18 M6 9v5l-2 3h12M10 5a6 6 0 0 1 8 5v3 M10 20q2 2 4 0',
  'Dismiss update': 'M5 5l14 14M5 19 19 5'
};
function IconButton({name, ...props}) {
  return <button type="button" aria-label={name} title={name} {...props}>
    <svg width="20" height="20" viewBox="0 0 24 24" fill={name === 'Play' ? 'currentColor' : 'none'} aria-hidden="true">
      <path d={icons[name]} stroke="currentColor" strokeWidth={name === 'Pause' ? 4 : 2} strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  </button>;
}

function Team({name}) {
  return <div className="live-side">
    <svg className="live-flag" viewBox="0 0 60 40" aria-hidden="true">
      {name === 'Bangladesh' ? <>
        <path fill="#006a4e" d="M0 0h60v40H0z"/><circle fill="#f42a41" cx="27" cy="20" r="12"/>
      </> : <>
        <path fill="#17191e" d="M0 0h20v40H0z"/><path fill="#cb2736" d="M20 0h20v40H20z"/>
        <path fill="#087840" d="M40 0h20v40H40z"/>
        <g fill="none" stroke="#fff" strokeWidth="1.25">
          <path d="M19 16q-3 14 11 16 14-2 11-16M23 15h14v11H23zM22 27h16M24 14q0-3 6-6 6 3 6 6zM27 26v-6q3-6 6 0v6"/>
          <path d="M22 22l-4-4m20 4 4-4M30 8V5M20 13h-2m22 0h2"/>
        </g>
      </>}
    </svg>
    <span>{name}</span>
  </div>;
}

function Score({frame, current:{rules}, playing}) {
  const {match} = frame.stream;
  const latest = frame.reason !== 'accepted' || frame.event.kind === 'clock' || frame.event.kind === 'fixture'
    ? frames.find(row => row.id === match?.id) ?? frame : frame;
  const chase = !match ? 'Afghanistan v Bangladesh' : match.winner ? eventName(latest)
    : !rules.matchOpen ? 'Innings complete' : rules.runsNeeded + ' needed from ' + rules.ballsLeft + ' balls';
  return <section className="live-score" aria-label="Match score">
    <div className="live-matchline">
      <span><i />{playing ? 'Match centre' : 'Paused'}</span>
      <span>Men’s T20 World Cup · 2024</span>
    </div>
    <div className="live-scoreboard">
      <Team name="Afghanistan" />
      <div className="live-tally">
        <strong>{match ? match.runs + '/' + match.wickets : 'VS'}</strong>
        <span>{match ? overs(match.balls) + ' overs' : 'Super Eight'}</span>
      </div>
      <Team name="Bangladesh" />
    </div>
    <div className="live-chase"><strong>{chase}</strong>
      <span>{match ? 'Target ' + match.target + ' · ' + match.quota / 6 + ' overs' : 'Arnos Vale · St Vincent'}</span>
    </div>
    <div className="live-latest"><b>{match?.winner ? 'Result' : latest.event.kind === 'delivery' ? 'Ball ' + match.balls : 'Match update'}</b>
      <span>{match?.winner ? rules.qualifier + ' qualify for the semifinal' : eventName(latest)}</span>
    </div>
  </section>;
}

function Player({frame, playing, setPlaying, speed, setSpeed, seek}) {
  const {position, stream:{match}} = frame;
  const last = frames.length - 1;
  return <section className="live-player" aria-label="Match playback">
    <input type="range" aria-label="Match timeline" min="0" max={last} value={position}
      aria-valuetext={frame.id + ' · ' + eventName(frame)} style={{'--progress':(position / last * 100) + '%'}}
      onPointerDown={() => setPlaying(false)} onChange={e => seek(Number(e.target.value))} />
    <div className="live-controls">
      <IconButton name="Restart" onClick={() => seek(0, {restart:true})}/>
      <IconButton name="Previous event" disabled={!position} onClick={() => seek(position - 1)}/>
      <IconButton className="live-play" name={playing ? 'Pause' : 'Play'} onClick={() => setPlaying(!playing)}/>
      <IconButton name="Next event" disabled={position === last} onClick={() => seek(position + 1)}/>
      <span className="live-progress">{match ? 'Ball ' + match.balls : 'Pre-match'} · {position + 1}/{frames.length}</span>
      <select aria-label="Playback speed" value={speed} onChange={e => setSpeed(Number(e.target.value))}>
        {[0.1,0.25,0.5,1].map(rate => <option value={rate} key={rate}>{rate}×</option>)}
      </select>
    </div>
  </section>;
}

function PulsePanel({current, frame, mute, dismiss, setPlaying}) {
  const {active, enabled, history, team, results, review} = current;
  const visible = history.filter(entry => entry.team === team && entry.position <= frame.position)
    .sort((a,b) => b.position - a.position);
  const status = !enabled ? 'muted' : !active ? 'monitoring' : active.trigger === 'time' ? 'scheduled' : 'alert';
  const label = {alert:'Match alert', scheduled:'Scheduled', muted:'Muted', monitoring:'Monitoring'}[status];
  const anchor = useRef(null);
  const source = active && frames[active.position].stream.match;
  const detail = active && results[active.id]?.detail;
  return <section className="live-pulse" data-state={status} aria-label="Pulse notifications">
    <div className="live-pulse-head">
      <svg className="live-wave" viewBox="0 0 32 16" aria-hidden="true"><path d="M0 8h5l2-6 2 12 2-9 2 6 2-3h17" fill="none" stroke="currentColor" strokeWidth="2"/></svg>
      <strong>Pulse</strong><span>{label}</span>
      <small>{active ? (review ? 'History · ' : '') + (source ? 'Ball ' + source.balls : 'Pre-match') : team}</small>
      <IconButton name={enabled ? 'Mute Pulse' : 'Unmute Pulse'} onClick={mute}/>
      {active && <IconButton name="Dismiss update" onClick={() => {dismiss(); anchor.current?.focus({preventScroll:true});}}/>}
    </div>
    <div className="sr-only" role="status">{active && !review && active.position === frame.position ? active.text : ''}</div>
    <div className="live-message">
      {active ? <>
        <h2>{active.headline}</h2>
        <p>{active.why} {detail}</p>
        <p><b>{active.kind === 'result' ? 'Result' : active.kind === 'fixture' ? 'Venue' : 'Watch'}</b> {active.watch}</p>
      </> : <>
        <h2>{enabled ? 'Following ' + team : 'Updates muted'}</h2>
        <p>{enabled ? stakesFor(frame.stream.match, current.rules, team) : 'Turn Pulse back on to receive match alerts and scheduled updates.'}</p>
      </>}
    </div>
    <details className="live-history" onToggle={e => {if (e.currentTarget.open) setPlaying(false);}}>
      <summary ref={anchor}><span>Update history</span> ({visible.length})</summary>
      {visible.length ? <ol>{visible.map(item => <li key={item.id}>
        <strong>{item.label} · {item.frameId}</strong><p>{item.text} {results[item.id]?.detail}</p>
      </li>)}</ol> : <p>No updates yet for {team}.</p>}
    </details>
  </section>;
}

function QualificationRace({current:{rules, team, frame}}) {
  return <section className="live-race">
    <h2>Race to the semifinal</h2>
    <div className="live-teams">
      {perspectives.map(name => <article key={name} data-team={name} data-following={name === team}>
        <h3>{name}</h3>
        <b>{rules?.qualifier === name ? 'Qualified' : rules && !rules.matchOpen && !rules.qualifier ? 'Pending'
          : rules && !rules.open[name] ? 'Out' : 'In contention'}</b>
        <p>{stakesFor(frame.stream.match, rules, name)}</p>
      </article>)}
    </div>
  </section>;
}

function ForensicPanel({frame, team, setPlaying}) {
  const [question, setQuestion] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const inputRef = React.useRef(null);

  // Reset when frame or team changes
  React.useEffect(() => { setResult(null); setError(null); }, [frame.id, team]);

  const checkpoint = frame.stream.match?.id ?? null;
  const hasMatch = !!checkpoint;

  const SUGGESTIONS = hasMatch ? [
    'What did expert commentators say about this moment?',
    'Has any team recovered from this position to qualify?',
    'How does this NRR situation compare historically?',
    'What were the statistical chances of Australia qualifying from here?',
    'What did Cricket Australia say after this match?',
  ] : [
    'What was the qualifying scenario for Australia in this Super Eight?',
    'Who were the analysts predicting to qualify from Group 1?',
  ];

  async function submit(e, q) {
    e?.preventDefault();
    const text = (q ?? question).trim();
    if (!text || busy) return;
    setPlaying(false);
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch('/api/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: text, checkpoint, team }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error ?? 'Request failed.'); return; }
      setResult(data);
    } catch {
      setError('Could not reach the research service. Check your connection.');
    } finally {
      setBusy(false);
    }
  }

  return <section className="forensic-panel" aria-label="Research and forensic analysis">
    <div className="forensic-header">
      <div className="forensic-title-row">
        <svg className="forensic-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="2"/>
          <path d="M20 20l-3-3" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"/>
          <path d="M11 8v3M11 14h.01" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
        </svg>
        <div>
          <h2 className="forensic-title">Research</h2>
          <p className="forensic-sub">Expert opinions, historical context and analysis — grounded in the current match moment</p>
        </div>
      </div>
      <div className="forensic-context">
        <span>Following <strong>{team}</strong></span>
        {hasMatch && <span>Frame: <strong>{frame.id}</strong></span>}
        {!hasMatch && <span className="forensic-context-warn">Seek to a match moment to ground research in live context</span>}
      </div>
    </div>

    <form className="forensic-form" onSubmit={submit}>
      <div className="forensic-input-row">
        <input
          ref={inputRef}
          type="text"
          className="forensic-input"
          placeholder="Ask anything about this moment, the teams, the rules…"
          maxLength={500}
          value={question}
          onChange={e => setQuestion(e.target.value)}
          aria-label="Research question"
          disabled={busy}
        />
        <button type="submit" className="forensic-submit" disabled={busy || !question.trim()}>
          {busy ? <span className="forensic-spinner" aria-label="Searching…" /> : 'Research'}
        </button>
      </div>
      <p className="forensic-hint">Uses web search + AI synthesis. Sources cited. Grounded in verified match facts.</p>
    </form>

    {!result && !busy && !error && (
      <div className="forensic-suggestions">
        <p className="forensic-suggestions-label">Try asking:</p>
        <div className="forensic-suggestion-list">
          {SUGGESTIONS.map((s, i) => (
            <button key={i} type="button" className="forensic-suggestion"
              onClick={() => { setQuestion(s); submit(null, s); }}>
              {s}
            </button>
          ))}
        </div>
      </div>
    )}

    {error && <div className="forensic-error" role="alert">{error}</div>}

    {busy && (
      <div className="forensic-loading" aria-live="polite">
        <span className="forensic-spinner forensic-spinner--lg" aria-hidden="true"/>
        <span>Searching expert sources and synthesising…</span>
      </div>
    )}

    {result && (
      <div className="forensic-result" aria-live="polite">
        <div className="forensic-answer">
          {result.answer.split('\n\n').map((para, i) => {
            if (!para.trim()) return null;
            // Render **bold** markdown inline
            const parts = para.split(/(\*\*[^*]+\*\*)/g);
            return <p key={i}>{parts.map((part, j) =>
              part.startsWith('**') && part.endsWith('**')
                ? <strong key={j}>{part.slice(2, -2)}</strong>
                : part
            )}</p>;
          })}
        </div>
        {result.citations?.length > 0 && (
          <div className="forensic-citations">
            <p className="forensic-citations-label">Sources</p>
            <ul>
              {result.citations.map((c, i) => (
                <li key={i}>
                  <a href={c.url} target="_blank" rel="noreferrer noopener">{c.title || c.url}</a>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="forensic-meta">
          <span>Model: {result.model}</span>
          <span>Checkpoint: {result.checkpoint}</span>
          <span>Following: {result.team}</span>
        </div>
      </div>
    )}
  </section>;
}

export function LiveApp({team, onTeam}) {
  const timeline = useMatchTimeline(team, onTeam);
  const [engine, setEngine] = useState(false);
  const [research, setResearch] = useState(false);
  return <main className="live-app" data-frame={timeline.frame.id}>
    <h1 className="sr-only">Live app</h1>
    <header className="live-header"><div className="live-wrap">
      <a className="live-brand" href="#overview">
        <svg viewBox="0 0 32 32" width="32" height="32" aria-hidden="true">
          <circle cx="16" cy="16" r="14" fill="currentColor"/><path d="M20 2Q12 16 5 24M25 6Q17 20 10 29" stroke="white" strokeWidth="2" fill="none" strokeDasharray="3 2"/>
        </svg>One Seat Left
      </a>
      <a className="live-return" href="#overview">← Overview</a>
      <label className="live-follow">Following <select aria-label="Following" value={team} onChange={e => timeline.follow(e.target.value)}>
        {perspectives.map(name => <option key={name}>{name}</option>)}
      </select></label>
    </div></header>
    <div className="live-wrap live-body">
      <div className="live-toolbar">
        <div className="live-tabs" role="group" aria-label="Perspective">
          <button type="button" aria-pressed={!engine && !research} onClick={() => { setEngine(false); setResearch(false); }}>Fan experience</button>
          <button type="button" aria-pressed={engine && !research} onClick={() => { setEngine(true); setResearch(false); }}>Intelligence engine</button>
          <button type="button" aria-pressed={research} onClick={() => { setResearch(true); setEngine(false); }}>Research</button>
        </div>
        <details className="live-guide" onToggle={e => {if (e.currentTarget.open) timeline.setPlaying(false);}}>
          <summary>User journey</summary>
          <div>
            <p>Follow Australia. Bangladesh need to win, but a quick finish could knock Australia out.</p>
            <p>Drag to ball 71, then step forward. The score stays at 82/7. Watch Pulse explain why the next four would help Australia.</p>
            <p>Switch teams to compare the same ball. Open Intelligence engine to trace the decision, or use Research to pull expert opinions from the internet.</p>
          </div>
        </details>
      </div>
      <Score {...timeline}/>
      <Player {...timeline}/>
      <PulsePanel {...timeline}/>
      {research ? <ForensicPanel frame={timeline.frame} team={team} setPlaying={timeline.setPlaying} />
        : engine ? <LiveArchitecture {...timeline}/> : <QualificationRace {...timeline}/>}
      <nav className="live-links" aria-label="Explore the match">
        <a href="#replay">Guided replay</a><a href="#qualification">Qualification</a>
        <a href="#intelligence">Fan views</a><a href="#lab">Scenario lab</a><a href="#architecture">How it works</a>
      </nav>
    </div>
  </main>;
}
