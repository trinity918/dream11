import { createExplainer } from '../server/explain.mjs';

const explainer = createExplainer();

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
  // Exact-match allowlist: this deployment's own origin plus local dev/preview.
  // A browser request from any other site is refused before it can spend an
  // OpenAI call. (Non-browser clients can forge Origin; the rate limit still applies.)
  const allowedOrigins = new Set([
    `https://${host}`,
    'http://localhost:5173', 'http://127.0.0.1:5173',   // vite dev
    'http://localhost:4173', 'http://127.0.0.1:4173',   // vite preview
  ]);
  if (origin && !allowedOrigins.has(origin)) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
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

  // ── Grounded answer (shared with the FastAPI service) ────────────────────────
  // Validation, checkpoint reconstruction, caching, inference and fallback live in
  // server/explain.mjs. This endpoint keeps its original {topic, source} contract.
  const { question, context, team = 'Australia' } = req.body ?? {};
  const result = await explainer.explain({ question, team, checkpoint: context?.id });
  if (result.status !== 200) return res.status(result.status).json(result.body);
  return res.status(200).json({ topic: result.body.topic, source: result.body.source });
}
