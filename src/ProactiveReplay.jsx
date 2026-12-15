import React, { useRef } from 'react';

const replayIntervals = [500, 1000, 2000, 4000];

export function PulseKicker({ children, active, deliveryId }) {
  return (
    <p className="event pulse-kicker">
      <span className="pulse-event">{children}</span>
      {active && (
        <span className="pulse-rail" aria-hidden="true">
          <span className="pulse-cue" data-delivery-id={deliveryId} key={deliveryId}>
            <span className="pulse-mark" />
            <span className="pulse-word">Pulse</span>
          </span>
        </span>
      )}
    </p>
  );
}

export function PulseStatus({ announcement }) {
  return (
    <div className="sr-only pulse-status" role="status" aria-live="polite" aria-atomic="true">
      {announcement && (
        <span key={announcement.id} data-delivery-id={announcement.id}>{announcement.text}</span>
      )}
    </div>
  );
}

export function ProactiveReplayControls({
  playing,
  intervalMs = 1000,
  onTogglePlayback,
  onIntervalChange,
  updatesEnabled,
  onUpdatesChange,
  history = [],
  canPlay = true,
  playLabel = 'Play timed replay',
}) {
  const speedId = React.useId();
  const intervals = replayIntervals.includes(intervalMs)
    ? replayIntervals
    : [...replayIntervals, intervalMs].sort((a, b) => a - b);

  // Track which notification IDs were visible when the accordion was last opened.
  // Using IDs rather than history.length correctly handles fan switching, rewind
  // and restart — all of which change the history array reference.
  const seenIds = useRef(new Set());
  const unread = history.filter(item => !seenIds.current.has(item.id)).length;

  function markAllSeen() {
    history.forEach(item => seenIds.current.add(item.id));
  }

  return (
    <>
      <details className="pulse-controls">
        <summary>Timed replay</summary>
        <div className="pulse-settings">
          <button type="button" disabled={!playing && !canPlay} onClick={onTogglePlayback}>
            {playing ? 'Pause timed replay' : playLabel}
          </button>
          <div className="pulse-speed">
            <label htmlFor={speedId}>Time between events</label>
            <select id={speedId} value={intervalMs} onChange={event => onIntervalChange(Number(event.target.value))}>
              {intervals.map(interval => (
                <option key={interval} value={interval}>
                  {interval / 1000} {interval === 1000 ? 'second' : 'seconds'}
                </option>
              ))}
            </select>
          </div>
        </div>
      </details>
      <details className="pulse-updates" onToggle={e => { if (e.target.open) markAllSeen(); }}>
        <summary
          aria-label={unread > 0 ? `Match updates, ${unread} unread` : undefined}
          data-unread={unread > 0 ? unread : undefined}
        >
          Match updates
        </summary>
        <label className="pulse-toggle">
          <input
            type="checkbox"
            checked={updatesEnabled}
            onChange={event => onUpdatesChange(event.target.checked)}
          />
          Show proactive updates
        </label>
        {history.length > 0 ? (
          <ul className="pulse-history">
            {history.map(update => (
              <li key={update.id}>
                <strong>{update.label}</strong>
                <p>{update.text}</p>
                {update.detail && <p>{update.detail}</p>}
              </li>
            ))}
          </ul>
        ) : (
          <p>No match updates at this point in the replay.</p>
        )}
      </details>
    </>
  );
}
