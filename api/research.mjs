// /api/research — forensic research endpoint for the Live App.
//
// Unlike /api/chat (which only selects among pre-computed match facts),
// this endpoint uses OpenAI with web_search to pull expert commentary,
// analysis and opinion from the internet, then synthesises it in the
// context of the current match moment and selected fan.
//
// The match facts, rules and qualification context are injected as the
// authoritative ground truth — the model's web research must complement
// them, not contradict them.

import { matchState, resolveCheckpoint, matchInfo, teams } from '../src/intelligence.mjs';
import { fanGuide } from '../src/fan-guide.mjs';
import { state } from '../src/replay.mjs';

const WINDOW_MS = 60_000;
const MAX_REQUESTS = 6; // tighter than /api/chat — web search calls are more expensive
const ipWindows = new Map();

function isRateLimited(ip) {
  const now = Date.now();
  const entry = ipWindows.get(ip);
  if (!entry || now - entry.windowStart > WINDOW_MS) {
    ipWindows.set(ip, { count: 1, windowStart: now });
    return false;
  }
  if (entry.count >= MAX_REQUESTS) return true;
  entry.count++;
  return false;
}

function buildSystemPrompt(cp, team, matchContext) {
  const { runs, wickets, balls, target, quota, overs, runsNeeded, ballsLeft, result, rainRevised } = matchContext;
  const rules = state(cp.moment);
  const facts = fanGuide(cp.moment, team);
  const qualifier = rules.qualifier ?? 'TBD';

  return `You are a forensic cricket analyst and research assistant for a cricket fan following ${team}.

## Authoritative match facts (ground truth — do not contradict these)
Match: ${matchInfo.title} · ${matchInfo.competition}
Venue: ${matchInfo.venue} · ${matchInfo.dates}
Checkpoint: ${cp.label} — ${cp.moment.event}
Score: Bangladesh ${runs}/${wickets} after ${overs} overs. Target: ${target} in ${quota / 6} overs${rainRevised ? ' (rain-revised)' : ''}.
${result ? `Result: ${result.winner} won by ${result.margin} ${result.unit}.` : `${runsNeeded} runs needed from ${ballsLeft} balls.`}
Qualification: ${facts['Who needs to win?']}
Timing rule: ${facts['How does timing matter?']}
${qualifier !== 'TBD' ? `Final qualifier: ${qualifier}.` : ''}

## Your task
The fan has asked a research question. Use web_search to find expert commentary, analysis and historical context from cricket journalists, statisticians, former players and official sources. Then synthesise a thorough, well-sourced answer.

Rules:
1. Ground your answer in the match facts above. Never invent scores, overs or outcomes.
2. Cite specific sources — journalist names, publication names, or official bodies — when you use their analysis.
3. Cover multiple perspectives: tactical, statistical, historical precedent and fan sentiment where relevant.
4. Keep the answer focused on what the fan (following ${team}) actually needs to understand.
5. Never reveal future events that the fan has not yet reached in the replay.
6. If a question is outside cricket or this match, politely decline and explain why.
7. Structure your answer with clear paragraphs. Use bold for key claims.`;
}

export default async function handler(req, res) {
  const origin = req.headers.origin ?? '';
  const host = req.headers.host ?? '';
  const allowedOrigins = new Set([
    `https://${host}`,
    'http://localhost:5173', 'http://127.0.0.1:5173',
    'http://localhost:4173', 'http://127.0.0.1:4173',
  ]);
  if (origin && !allowedOrigins.has(origin)) return res.status(403).json({ error: 'Origin not allowed' });
  if (origin) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const ip = (req.headers['x-forwarded-for'] ?? req.socket?.remoteAddress ?? 'unknown')
    .toString().split(',')[0].trim();
  if (isRateLimited(ip)) return res.status(429).json({ error: 'Too many research requests. Please wait a moment.' });

  const { question, checkpoint, team = 'Australia' } = req.body ?? {};

  if (!question || typeof question !== 'string' || !question.trim())
    return res.status(400).json({ error: 'question is required' });
  if (question.trim().length > 500)
    return res.status(400).json({ error: 'Question too long (max 500 characters).' });
  if (!teams.includes(team))
    return res.status(400).json({ error: `team must be one of ${teams.join(', ')}` });

  const cp = resolveCheckpoint(checkpoint);
  if (!cp) return res.status(400).json({ error: 'Unknown checkpoint.' });

  const key = process.env.OPENAI_API_KEY;
  if (!key) return res.status(503).json({ error: 'Research service unavailable.' });

  const matchContext = matchState(checkpoint);
  const systemPrompt = buildSystemPrompt(cp, team, matchContext);

  try {
    const response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: process.env.RESEARCH_OPENAI_MODEL || 'gpt-4o-mini-search-preview',
        store: false,
        instructions: systemPrompt,
        input: question.trim(),
        tools: [{ type: 'web_search_preview' }],
        max_output_tokens: 1024,
      }),
      signal: AbortSignal.timeout(30000),
    });

    if (!response.ok) {
      const err = await response.text().catch(() => '');
      console.error('OpenAI research HTTP', response.status, err.substring(0, 200));
      return res.status(502).json({ error: 'Research request failed. Try again shortly.' });
    }

    const data = await response.json();
    if (data.status !== 'completed') {
      return res.status(502).json({ error: 'Research did not complete.' });
    }

    // Extract text output and any URL citations
    const outputItems = data.output ?? [];
    const textParts = outputItems
      .flatMap(item => item.content ?? [])
      .filter(c => c.type === 'output_text')
      .map(c => c.text);
    const answer = textParts.join('').trim();

    // Extract web search citations from annotations
    const citations = outputItems
      .flatMap(item => item.content ?? [])
      .flatMap(c => c.annotations ?? [])
      .filter(a => a.type === 'url_citation')
      .map(a => ({ title: a.title ?? a.url, url: a.url }))
      .filter((c, i, arr) => arr.findIndex(x => x.url === c.url) === i) // deduplicate
      .slice(0, 8);

    if (!answer) return res.status(502).json({ error: 'No answer generated.' });

    return res.status(200).json({
      answer,
      citations,
      checkpoint: cp.id,
      team,
      model: data.model ?? 'gpt-4o-mini-search-preview',
    });
  } catch (err) {
    console.error('research handler error:', err?.name ?? 'unknown');
    return res.status(500).json({ error: 'Internal error. Try again.' });
  }
}
