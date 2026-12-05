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

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { question, context } = req.body ?? {};

  if (!question || typeof question !== 'string' || question.trim().length === 0) {
    return res.status(400).json({ error: 'question is required' });
  }

  if (question.trim().length > 500) {
    return res.status(400).json({ error: 'question too long' });
  }

  const key = process.env.OPENAI_API_KEY;
  if (!key) {
    return res.status(503).json({ error: 'AI unavailable' });
  }

  // Build context sentence if moment data was supplied
  let momentContext = '';
  if (context && typeof context === 'object') {
    if (context.winner) {
      momentContext = `Current replay moment: final result — Bangladesh finished on ${context.runs}/${context.wickets} from ${context.balls} balls, chasing ${context.target}. Afghanistan won.`;
    } else if (typeof context.runs === 'number') {
      const ballsLeft = context.quota - context.balls;
      const runsNeeded = context.target - context.runs;
      momentContext = `Current replay moment: Bangladesh are ${context.runs}/${context.wickets} after ${context.balls} balls, needing ${runsNeeded} more runs from ${ballsLeft} balls to win (target ${context.target} in ${context.quota / 6} overs).`;
    }
  }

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
          { role: 'user', content: userMessage },
        ],
        max_tokens: 200,
        temperature: 0.4,
      }),
      signal: AbortSignal.timeout(20000),
    });

    if (!response.ok) {
      const err = await response.text().catch(() => '');
      console.error('OpenAI error', response.status, err);
      return res.status(502).json({ error: 'AI request failed' });
    }

    const data = await response.json();
    const answer = data.choices?.[0]?.message?.content?.trim();

    if (!answer) {
      return res.status(502).json({ error: 'Empty response from AI' });
    }

    return res.status(200).json({ answer });
  } catch (err) {
    console.error('chat handler error', err);
    return res.status(500).json({ error: 'Internal error' });
  }
}
