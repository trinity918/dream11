// Shared grounded question answering for every in-app entry point
// (the replay's "Ask about this moment" and Pulse's "Still confused?").
//
// The answer text always comes from fanGuide() for the checkpoint the fan is
// looking at. The server (or local matching) only chooses WHICH of those
// verified facts answers the question, so no entry point can surface a fact
// from a later ball.
import { fanGuide, localTopic } from './fan-guide.mjs';

// Checkpoints the /api/chat endpoint can reconstruct on the server.
export const serverCheckpoints = new Set(['first-four', 'rain', 'turn', 'second-four', 'result', 'ball-71']);

let guideRequest;
function reviewedGuide() {
  guideRequest ??= fetch('/fan-guide.json').then(r => r.ok ? r.json() : {}).catch(() => ({}));
  return guideRequest;
}

// Build-time reviewed wording (Australia cohort only), if one was approved.
export async function reviewedAnswer(momentId, topic) {
  if (!serverCheckpoints.has(momentId) || !topic) return undefined;
  const approved = (await reviewedGuide())?.[momentId]?.[topic];
  return typeof approved === 'string' ? approved : undefined;
}

// Resolve a typed question to one verified fact for this moment and team.
// Returns {topic, source, text}; text is null when nothing in the checkpoint answers it.
export async function askAboutMoment({ question, moment, team }) {
  const facts = fanGuide(moment, team);
  let result = { topic: localTopic(question, facts), source: 'Match facts' };
  if (serverCheckpoints.has(moment.id)) {
    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, team, context: { id: moment.id } }),
      });
      if (response.ok && response.headers.get('content-type')?.includes('json')) {
        const data = await response.json();
        if (data.topic === null || Object.hasOwn(facts, data.topic)) {
          result = { topic: data.topic, source: ['AI-selected match facts', 'Mock-selected match facts'].includes(data.source) ? data.source : 'Match facts' };
        }
      }
    } catch { /* Static previews and offline use keep the local match. */ }
  }
  const approved = team === 'Australia' ? await reviewedAnswer(moment.id, result.topic) : undefined;
  return {
    topic: result.topic,
    source: approved ? 'Reviewed AI explanation' : result.source,
    text: approved || (result.topic ? facts[result.topic] : null) || null,
  };
}
