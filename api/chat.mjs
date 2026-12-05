// Vercel serverless function: POST /api/chat
// Body: { question: string, context: { id, runs, wickets, balls, target, quota, winner? } }
// Returns: { answer: string }

const SYSTEM = `You are a cricket expert assistant for a historical replay of the 2024 Men's T20 World Cup Super Eight match between Afghanistan and Bangladesh on 24–25 June 2024 in Arnos Vale, St Vincent.

Background: Australia needed Bangladesh to beat Afghanistan to stay alive in the tournament. The catch: if Bangladesh won *too quickly*, Bangladesh's Net Run Rate would surpass Australia's and Bangladesh would claim the last semifinal spot instead. So Australia needed Bangladesh to win, but slowly.

Final result: Bangladesh were bowled out for 105, chasing a rain-revised target of 114 in 19 overs. Afghanistan won by 8 runs (D/L method) and took the semifinal seat. Australia were eliminated.

Key match facts:
- Pre-rain target: 116 in 20 overs (quota 120 balls)
- Post-rain target: 114 in 19 overs (quota 114 balls)
- The rain rule used was the ICC DLS method
- Bangladesh's NRR position: they needed to win quickly (within ~71 balls) to overtake Australia on NRR for the Super Eight Group 1 third-place tiebreaker
- Net Run Rate formula: (runs scored / balls faced) - (runs conceded / balls bowled), scaled to per-over (×6)
- After the rain revised target, Bangladesh could no longer reach the semifinal regardless of winning speed — the cutoff ball had already passed

Answer questions about this match, the qualifying scenarios, NRR calculations, or cricket rules. Be concise (2–4 sentences). If the user asks about the current moment in the replay, use the moment data provided. Only answer questions about this match and the qualifying situation.`;

// ── Rate limiting ──────────────────────────────────────────────────────────────
// Simple in-memory token bucket per IP. Vercel functions are short-lived so this
// resets on cold starts, but it still stops burst abuse within a single instance.
// Limit: 10 requests per IP per 60-second window.
const WINDOW_MS = 60_000;
const MAX_REQUESTS = 10;
const ipWindows = new Map(); // ip → { count, windowStart }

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

// ── Context sanitisation ───────────────────────────────────────────────────────
// Only accept numeric fields from context. Any non-numeric value is dropped.
// This prevents prompt injection via crafted context strings.
const VALID_IDS = new Set(['first-four', 'rain', 'turn', 'second-four', 'result']);

function sanitiseContext(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const id     = VALID_IDS.has(raw.id) ? raw.id : null;
  const runs   = Number.isInteger(raw.runs)    && raw.runs    >= 0   && raw.runs    <= 300  ? raw.runs    : null;
  const wickets= Number.isInteger(raw.wickets) && raw.wickets >= 0   && raw.wickets <= 10   ? raw.wickets : null;
  const balls  = Number.isInteger(raw.balls)   && raw.balls   >= 0   && raw.balls   <= 120  ? raw.balls   : null;
  const target = Number.isInteger(raw.target)  && raw.target  >= 50  && raw.target  <= 300  ? raw.target  : null;
  const quota  = Number.isInteger(raw.quota)   && raw.quota   >= 60  && raw.quota   <= 120  ? raw.quota   : null;
  const winner = raw.winner === 'Afghanistan'  ? 'Afghanistan' : null;
  return { id, runs, wickets, balls, target, quota, winner };
}

export default async function handler(req, res) {
  // ── CORS: only allow requests from the same origin ──────────────────────────
  const origin = req.headers.origin ?? '';
  const host   = req.headers.host   ?? '';
  const allowedOrigins = [
    `https://${host}`,
    'http://localhost:5173',   // vite dev
    'http://localhost:4173',   // vite preview
  ];
  if (origin && !allowedOrigins.some(o => origin.startsWith(o.replace('https://', 'http://').split(':')[0]) || origin === o)) {
    res.setHeader('Access-Control-Allow-Origin', 'null');
  } else {
    res.setHeader('Access-Control-Allow-Origin', origin || '*');
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(204).end();

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // ── Rate limiting ────────────────────────────────────────────────────────────
  const ip = (req.headers['x-forwarded-for'] ?? req.socket?.remoteAddress ?? 'unknown')
    .toString().split(',')[0].trim();
  if (isRateLimited(ip)) {
    return res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
  }

  // ── Input validation ─────────────────────────────────────────────────────────
  const { question, context } = req.body ?? {};

  if (!question || typeof question !== 'string' || question.trim().length === 0) {
    return res.status(400).json({ error: 'question is required' });
  }
  if (question.trim().length > 300) {
    return res.status(400).json({ error: 'Question too long (max 300 characters).' });
  }

  const key = process.env.OPENAI_API_KEY;
  if (!key) {
    return res.status(503).json({ error: 'AI unavailable' });
  }

  // ── Build prompt from sanitised context ──────────────────────────────────────
  const ctx = sanitiseContext(context);
  let momentContext = '';
  if (ctx) {
    if (ctx.winner && ctx.runs !== null && ctx.wickets !== null && ctx.balls !== null && ctx.target !== null) {
      momentContext = `Current replay moment: final result — Bangladesh finished on ${ctx.runs}/${ctx.wickets} from ${ctx.balls} balls, chasing ${ctx.target}. Afghanistan won.`;
    } else if (ctx.runs !== null && ctx.wickets !== null && ctx.balls !== null && ctx.target !== null && ctx.quota !== null) {
      const ballsLeft  = ctx.quota  - ctx.balls;
      const runsNeeded = ctx.target - ctx.runs;
      momentContext = `Current replay moment: Bangladesh are ${ctx.runs}/${ctx.wickets} after ${ctx.balls} balls, needing ${runsNeeded} more runs from ${ballsLeft} balls to win (target ${ctx.target} in ${ctx.quota / 6} overs).`;
    }
  }

  // Question is kept as a separate user turn so it cannot bleed into the system prompt.
  const userMessage = momentContext
    ? `${momentContext}\n\nQuestion: ${question.trim()}`
    : question.trim();

  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: SYSTEM },
          { role: 'user',   content: userMessage },
        ],
        max_tokens: 200,
        temperature: 0.4,
      }),
      signal: AbortSignal.timeout(20000),
    });

    if (!response.ok) {
      // Log only the status code, not the body — avoids leaking key hints in logs.
      console.error('OpenAI HTTP', response.status);
      return res.status(502).json({ error: 'AI request failed. Try again shortly.' });
    }

    const data = await response.json();
    const answer = data.choices?.[0]?.message?.content?.trim();

    if (!answer) {
      return res.status(502).json({ error: 'Empty response from AI.' });
    }

    return res.status(200).json({ answer });
  } catch (err) {
    // Log the error type only, not the full object (which may contain env details).
    console.error('chat handler error:', err?.name ?? 'unknown');
    return res.status(500).json({ error: 'Internal error. Try again.' });
  }
}
