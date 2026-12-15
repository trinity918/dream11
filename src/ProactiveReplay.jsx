import React, { useRef, useState } from 'react';
import { useAnchoredPanel } from './floating.mjs';
import { askAboutMoment } from './ask.mjs';
import { fanGuide } from './fan-guide.mjs';

const replayIntervals = [500, 1000, 2000, 4000];

// ── PulseIndicator ─────────────────────────────────────────────────────────────
// Lives in the masthead. Three states driven by the notification policy engine:
//   monitoring  — enabled, no active notification        → green (--aus)
//   scheduled   — time-triggered notification active     → amber
//   alert       — event-triggered notification active    → red (--ban)
// Clicking it opens/closes the PulsePanel below the masthead.
// data-pulse-state attribute is read by browser checks for state verification.

export function PulseIndicator({ active, enabled, unreadCount, open, onToggle }) {
  const state = !enabled ? 'muted'
    : active?.trigger === 'event' ? 'alert'
    : active?.trigger === 'time'  ? 'scheduled'
    : 'monitoring';

  const label = !enabled  ? 'Pulse muted'
    : active?.trigger === 'event' ? 'Pulse · Update'
    : active?.trigger === 'time'  ? 'Pulse · Scheduled'
    : 'Pulse · Monitoring';

  return (
    <button
      type="button"
      className={`pulse-indicator pulse-indicator--${state}${open ? ' pulse-indicator--open' : ''}`}
      aria-expanded={open}
      aria-label={unreadCount > 0 ? `${label}, ${unreadCount} unread` : label}
      data-pulse-state={state}
      onClick={onToggle}
    >
      <svg className="pulse-wave" viewBox="0 0 32 16" aria-hidden="true" focusable="false">
        <polyline points="0,8 5,8 7,2 9,14 11,5 13,11 15,8 32,8" />
      </svg>
      <span className="pulse-indicator-label" aria-hidden="true">{label}</span>
    </button>
  );
}

// ── PulsePanel ─────────────────────────────────────────────────────────────────
// Expandable panel that sits immediately below the masthead (before .spread).
// Normal block flow — no overlay, no position:fixed.
// Contains: active notification text, full history, enable toggle, close button.

export function PulsePanel({
  open,
  onClose,
  active,
  history = [],
  updatesEnabled,
  onUpdatesChange,
}) {
  if (!open) return null;

  return (
    <div className="pulse-panel" role="region" aria-label="Pulse — match intelligence">
      <div className="pulse-panel-inner">
        {active ? (
          <div className="pulse-panel-active">
            <p className="pulse-panel-headline">{active.headline}</p>
            <p className="pulse-panel-why">{active.why}</p>
            <p className="pulse-panel-watch">{active.watch}</p>
            {active.detail && <p className="pulse-panel-detail">{active.detail}</p>}
          </div>
        ) : (
          <p className="pulse-panel-idle">
            {updatesEnabled
              ? 'Monitoring the match. Updates will appear here when something changes.'
              : 'Match updates are muted.'}
          </p>
        )}
        {history.length > 0 && (
          <ul className="pulse-history" aria-label="Update history">
            {history.map(item => (
              <li key={item.id}>
                <strong>{item.label}</strong>
                <p>{item.text}</p>
                {item.detail && <p>{item.detail}</p>}
              </li>
            ))}
          </ul>
        )}
        <div className="pulse-panel-footer">
          <label className="pulse-toggle">
            <input
              type="checkbox"
              checked={updatesEnabled}
              onChange={e => onUpdatesChange(e.target.checked)}
            />
            Show proactive updates
          </label>
          <button type="button" className="pulse-panel-close" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

// ── PulseKicker ────────────────────────────────────────────────────────────────
// Inline indicator on the event label row. Retained for existing assertions.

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

// ── PulseStatus ────────────────────────────────────────────────────────────────
// Screen-reader live region.

export function PulseStatus({ announcement }) {
  return (
    <div className="sr-only pulse-status" role="status" aria-live="polite" aria-atomic="true">
      {announcement && (
        <span key={announcement.id} data-delivery-id={announcement.id}>{announcement.text}</span>
      )}
    </div>
  );
}

// ── ProactiveReplayControls ────────────────────────────────────────────────────
// Timed replay controls only. History and updates toggle live in PulsePanel.

export function ProactiveReplayControls({
  playing,
  intervalMs = 1000,
  onTogglePlayback,
  onIntervalChange,
  canPlay = true,
  playLabel = 'Play timed replay',
}) {
  const speedId = React.useId();
  const intervals = replayIntervals.includes(intervalMs)
    ? replayIntervals
    : [...replayIntervals, intervalMs].sort((a, b) => a - b);

  return (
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
  );
}

// ── Pulse ──────────────────────────────────────────────────────────────────────
// Masthead heartbeat indicator + anchored floating popover.
// position:fixed via useAnchoredPanel — never shifts page layout.

export function Pulse({
  open, onToggle, onClose,
  active, history = [], unreadCount = 0,
  updatesEnabled, onUpdatesChange,
  moment, team,
  question = '', setQuestion,
  answer, setAnswer,
  demoEnabled, onDemoChange,
}) {
  const anchorRef = useRef(null);
  const panelRef = useRef(null);
  const [busy, setBusy] = useState(false);

  const { style, onBlur } = useAnchoredPanel({
    anchorRef, panelRef, open, onClose, maxWidth: 368,
  });

  const state = !updatesEnabled ? 'muted'
    : active?.trigger === 'event' ? 'alert'
    : active?.trigger === 'time'  ? 'scheduled'
    : 'monitoring';
  const stateLabel = { monitoring: 'Monitoring', alert: 'Update', scheduled: 'Scheduled', muted: 'Muted' }[state];
  const ariaLabel = unreadCount > 0 ? `Pulse, ${stateLabel}, ${unreadCount} unread` : `Pulse, ${stateLabel}`;
  const previousHistory = history.length > 1 ? history.slice(1) : [];

  async function submitQuestion(e) {
    e.preventDefault();
    if (!question.trim() || busy || !moment) return;
    setBusy(true);
    try {
      const result = await askAboutMoment({ question, moment, team });
      const facts = fanGuide(moment, team);
      const text = result.text || (result.topic ? facts[result.topic] : null) ||
        'This checkpoint covers the score and the semifinal stakes. Try a suggested question.';
      setAnswer({ text, source: result.source });
    } catch {
      setAnswer({ text: 'Could not reach the AI. Try again shortly.', source: 'Error' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        className={`pulse-indicator pulse-indicator--${state}${open ? ' pulse-indicator--open' : ''}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={ariaLabel}
        data-pulse-state={state}
        onClick={onToggle}
      >
        <svg className="pulse-wave" viewBox="0 0 32 16" aria-hidden="true" focusable="false">
          <polyline points="0,8 5,8 7,2 9,14 11,5 13,11 15,8 32,8" />
        </svg>
        <span className="pulse-indicator-label" aria-hidden="true">Pulse</span>
        {unreadCount > 0 && <span className="pulse-indicator-count" aria-hidden="true">{unreadCount}</span>}
      </button>

      {open && (
        <div
          ref={panelRef}
          className={`pulse-popover pulse-popover--${state}`}
          role="dialog"
          aria-label="Pulse"
          aria-modal="false"
          style={style}
          data-pulse-panel
          onBlur={onBlur}
        >
          <div className="pulse-popover-arrow" aria-hidden="true" />

          <div className="pulse-popover-header">
            <svg className="pulse-wave pulse-wave--sm" viewBox="0 0 32 16" aria-hidden="true" focusable="false">
              <polyline points="0,8 5,8 7,2 9,14 11,5 13,11 15,8 32,8" />
            </svg>
            <strong className="pulse-popover-title">Pulse {String.fromCodePoint(0xB7)} {stateLabel}</strong>
            <button type="button" className="pulse-popover-dismiss" aria-label="Close Pulse" onClick={onClose}>&#x2715;</button>
          </div>

          <div className="pulse-popover-body">
            {active ? (
              <div className="pulse-popover-notification">
                <p className="pulse-popover-label">{active.label}</p>
                <p className="pulse-popover-headline">{active.headline}</p>
                <p className="pulse-popover-why">{active.why}</p>
                <p className="pulse-popover-watch"><strong>{active.kind === 'fixture' ? 'Venue' : 'Watch'}</strong>{' '}{active.watch}</p>
                {active.detail && <p className="pulse-popover-detail">{active.detail}</p>}
              </div>
            ) : (
              <p className="pulse-popover-idle">
                {updatesEnabled ? 'Monitoring the match. Updates will appear here when something changes.' : 'Match updates are muted.'}
              </p>
            )}

            {previousHistory.length > 0 && (
              <details className="pulse-popover-history">
                <summary>Previous updates ({previousHistory.length})</summary>
                <ul className="pulse-history">
                  {previousHistory.map(item => (
                    <li key={item.id}><strong>{item.label}</strong><p>{item.text}</p>{item.detail && <p>{item.detail}</p>}</li>
                  ))}
                </ul>
              </details>
            )}

            {moment && (
              <div className="pulse-popover-ask">
                <p className="pulse-popover-ask-heading">Still confused?</p>
                <p className="pulse-popover-ask-sub">Tell us what you want to know.</p>
                <form className="pulse-popover-form" onSubmit={submitQuestion}>
                  <input type="text" className="pulse-popover-input" placeholder="Ask about this moment..." maxLength="300"
                    value={question} onChange={e => { setQuestion(e.target.value); setAnswer(null); }}
                    aria-label="Your question about this moment" disabled={busy} />
                  <button type="submit" className="pulse-popover-submit" disabled={busy || !question.trim()}>{busy ? '...' : 'Ask'}</button>
                </form>
                {answer && <div className="pulse-popover-answer" aria-live="polite"><strong>{answer.source}</strong><p>{answer.text}</p></div>}
              </div>
            )}
          </div>

          <div className="pulse-popover-footer">
            <label className="pulse-toggle">
              <input type="checkbox" checked={updatesEnabled} onChange={e => onUpdatesChange(e.target.checked)} />
              Show proactive updates
            </label>
            {typeof demoEnabled === 'boolean' && (
              <label className="pulse-toggle">
                <input type="checkbox" checked={demoEnabled} onChange={e => onDemoChange(e.target.checked)} />
                Demo colours
              </label>
            )}
          </div>
        </div>
      )}
    </>
  );
}