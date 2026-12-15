import {useCallback, useEffect, useReducer, useRef, useState} from 'react';
import {frames} from './event-stream.mjs';
import {dwell, startTimeline, timelineReducer} from './live-timeline.mjs';
import {requestInsight} from './use-proactive.mjs';

export function useMatchTimeline(team, onTeam) {
  const [current, dispatch] = useReducer(timelineReducer, team, startTimeline);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [clock, resetClock] = useReducer(value => value + 1, 0);
  const cursor = useRef(0);
  const epoch = useRef(0);
  const retryAt = useRef(0);
  const {frame, visit, cycle, decision, active} = current;

  const seek = useCallback((position, options = {}) => {
    epoch.current++;
    cursor.current = position;
    dispatch({type:'move', position, ...options});
    if (!options.restart) setPlaying(false);
    resetClock();
  }, []);

  useEffect(() => {
    if (!playing) return;
    let deadline = performance.now();
    let timer;
    function schedule() {
      deadline += dwell[cursor.current] / speed;
      timer = setTimeout(() => {
        const position = (cursor.current + 1) % frames.length;
        cursor.current = position;
        if (!position) epoch.current++;
        dispatch({type:'move', position, restart:position === 0, autoplay:true});
        schedule();
      }, Math.max(0, Math.round(deadline - performance.now())));
    }
    function visibility() {
      clearTimeout(timer);
      if (!document.hidden) {
        deadline = performance.now();
        schedule();
      }
    }
    visibility();
    document.addEventListener('visibilitychange', visibility);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [playing, speed, clock]);

  useEffect(() => {
    if (!active || decision.route !== 'openai') return;
    const scope = epoch.current;
    const resolve = data => dispatch({type:'response', data, insight:active, visit, cycle,
      invalidated:scope !== epoch.current});
    if (Date.now() < retryAt.current) {
      resolve({attempts:0, outcome:'fallback', reason:'retry-cooldown', cache:'bypass'});
      return;
    }
    requestInsight(active).then(data => {
      if (data.outcome === 'fallback') retryAt.current = Date.now() + 60_000;
      resolve(data);
    });
  }, [active, decision, visit, cycle]);

  return {current, frame, playing, setPlaying, speed, setSpeed, seek,
    follow(name) { onTeam(name); seek(frame.position, {team:name}); },
    mute() { epoch.current++; dispatch({type:'mute'}); },
    dismiss() { dispatch({type:'dismiss', visit:active?.visit}); }};
}
