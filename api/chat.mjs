import { moments, perspectives, ball71 } from '../src/replay.mjs';
import { fanGuide, localTopic, questionLimit } from '../src/fan-guide.mjs';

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
  const { question, context, team = 'Australia' } = req.body ?? {};

  if (!question || typeof question !== 'string' || question.trim().length === 0) {
    return res.status(400).json({ error: 'question is required' });
  }
  if (question.trim().length > questionLimit) {
    return res.status(400).json({ error: 'Question too long (max 300 characters).' });
  }


  const moment = [...moments, ball71].find(item => item.id === context?.id);
  if (!moment || !perspectives.includes(team)) return res.status(400).json({error:'Unknown checkpoint or team'});
  const facts = fanGuide(moment, team);
  const fallback = () => res.status(200).json({topic:localTopic(question, facts), source:'Match facts'});
  const key = process.env.OPENAI_API_KEY;
  if (!key) return fallback();
  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method:'POST', headers:{Authorization:'Bearer ' + key, 'Content-Type':'application/json'},
      body:JSON.stringify({model:'gpt-4o-mini', temperature:0, max_tokens:40, messages:[
        {role:'system', content:'Select the exact question label whose evidence answers the user. Return NONE if unsupported. Return only the label.'},
        {role:'user', content:JSON.stringify({team, event:moment.event, facts, question})}
      ]}), signal:AbortSignal.timeout(6000)
    });
    if (!response.ok) return fallback();
    const data = await response.json();
    const topic = data.choices?.[0]?.message?.content?.trim();
    if (topic === 'NONE') return res.status(200).json({topic:null, source:'Match facts'});
    if (!Object.hasOwn(facts, topic)) return fallback();
    return res.status(200).json({topic, source:'AI-selected match facts'});
  } catch {
    return fallback();
  }
}
