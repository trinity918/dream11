// Grounded question answering shared by /api/chat (Vercel) and the standalone
// FastAPI service (via backend/js_bridge.mjs).
//
// Pipeline: validate → resolve checkpoint → calculate facts → build cohort
// context → cache lookup / coalesce → model selects ONE permitted fact label →
// validate the label → answer with the verified fact, or a deterministic fallback.
// The model never writes sporting facts; it only chooses among them.
import {fanGuide, localTopic, questionLimit} from '../src/fan-guide.mjs';
import {matchInfo, resolveCheckpoint, rulesVersion, teams} from '../src/intelligence.mjs';

export const promptVersion = 1;
const systemPrompt = 'Select the exact question label whose evidence answers the user. Return NONE if unsupported. Return only the label.';
const languages = ['en'];

export function normaliseQuestion(question) {
  return question.trim().toLowerCase().replace(/\s+/g, ' ').replace(/[?!.]+$/, '');
}

// OpenAI is the only LLM provider. Modes are explicit so every response says how it was produced:
//   openai — real OpenAI call (needs OPENAI_API_KEY, a server-side secret)
//   none   — no inference; deterministic matching only (no key, or INFERENCE_PROVIDER=none)
//   mock   — NOT a provider: a labelled stand-in that only the optional FastAPI demo and the
//            tests can opt into (allowMock), so production Vercel functions can never use it.
export function providerFor(env, {allowMock = false} = {}) {
  const mode = (env.INFERENCE_PROVIDER || 'auto').toLowerCase();
  if (mode === 'mock' && allowMock) return 'mock';
  if (mode === 'none') return 'none';
  return env.OPENAI_API_KEY ? 'openai' : 'none';
}

export function validateQuestion(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return {error: 'Expected a JSON object.'};
  const {question, team = 'Australia', checkpoint, language = 'en'} = body;
  if (typeof question !== 'string' || !question.trim()) return {error: 'question is required'};
  if (question.trim().length > questionLimit) return {error: `Question too long (max ${questionLimit} characters).`};
  if (!teams.includes(team)) return {error: `team must be one of ${teams.join(', ')}`};
  if (!languages.includes(language)) return {error: 'Only English (en) is supported.'};
  const cp = resolveCheckpoint(checkpoint);
  if (!cp) return {error: 'Unknown checkpoint or team'};
  return {question: question.trim(), team, cp, language};
}

export function createExplainer({fetcher = (...args) => fetch(...args), env = process.env, now = Date.now,
  timeoutMs = 6000, cacheLimit = 128, cacheLifetime = 15 * 60_000, mockLatencyMs = 120, allowMock = false} = {}) {
  const resolveProvider = () => providerFor(env, {allowMock});
  const cache = new Map();
  const pending = new Map();
  const metrics = {requests: 0, invalid: 0, llmAttempts: 0, llmCompletions: 0, verified: 0, unanswerable: 0,
    cacheHits: 0, coalesced: 0, fallbacks: 0, invalidModelOutput: 0, mockSelections: 0};

  async function selectWithOpenAI(payload, model) {
    const response = await fetcher('https://api.openai.com/v1/chat/completions', {
      method: 'POST', headers: {Authorization: 'Bearer ' + env.OPENAI_API_KEY, 'Content-Type': 'application/json'},
      body: JSON.stringify({model, temperature: 0, max_tokens: 40, messages: [
        {role: 'system', content: systemPrompt},
        {role: 'user', content: JSON.stringify(payload)}
      ]}), signal: AbortSignal.timeout(timeoutMs)
    });
    if (!response.ok) throw Object.assign(new Error('provider-http'), {reason: `provider-http-${response.status}`});
    const data = await response.json();
    metrics.llmCompletions++;
    return data.choices?.[0]?.message?.content?.trim();
  }

  async function selectWithMock(payload) {
    await new Promise(resolve => setTimeout(resolve, mockLatencyMs));
    metrics.mockSelections++;
    return localTopic(payload.question, payload.facts) ?? 'NONE';
  }

  // One inference for one context: returns {topic, outcome, reason}.
  async function infer(provider, payload, model) {
    try {
      if (provider === 'openai') metrics.llmAttempts++;
      const label = provider === 'mock' ? await selectWithMock(payload) : await selectWithOpenAI(payload, model);
      if (label === 'NONE') return {topic: null, outcome: 'verified', reason: 'model-found-no-matching-fact'};
      if (typeof label === 'string' && Object.hasOwn(payload.facts, label)) return {topic: label, outcome: 'verified', reason: 'label-verified'};
      metrics.invalidModelOutput++;
      return {outcome: 'fallback', reason: 'invalid-model-output'};
    } catch (error) {
      return {outcome: 'fallback', reason: error?.name === 'TimeoutError' ? 'timeout' : error?.reason ?? 'provider-error'};
    }
  }

  async function explain(body) {
    metrics.requests++;
    const start = now();
    const input = validateQuestion(body);
    if (input.error) {
      metrics.invalid++;
      return {status: 400, body: {error: input.error}};
    }
    const {question, team, cp, language} = input;
    const facts = fanGuide(cp.moment, team);
    const provider = resolveProvider();
    const model = provider === 'openai' ? env.CHAT_OPENAI_MODEL || 'gpt-4o-mini' : provider === 'mock' ? 'mock-label-selector' : null;
    const base = {match: matchInfo.id, checkpoint: cp.id, team, language, question, provider, model,
      permittedTopics: Object.keys(facts), rulesVersion, promptVersion};
    const answer = (topic, source, outcome, reason, cacheState, extra = {}) => {
      if (outcome === 'fallback') metrics.fallbacks++;
      if (outcome === 'verified') metrics[topic ? 'verified' : 'unanswerable']++;
      return {status: 200, body: {...base, topic, answer: topic ? facts[topic] : null, source, outcome, reason,
        cache: cacheState, latencyMs: now() - start, ...extra}};
    };
    const local = () => localTopic(question, facts);

    if (provider === 'none') return answer(local(), 'Match facts', 'fallback', 'no-inference-provider', 'bypass');

    // The payload is exactly what the model sees, so it is also the cache identity.
    const payload = {team, event: cp.moment.event, facts, question};
    const cacheKey = JSON.stringify([matchInfo.id, matchInfo.version, rulesVersion, promptVersion, provider, model,
      cp.id, team, language, facts, normaliseQuestion(question)]);
    const cached = cache.get(cacheKey);
    if (cached && cached.expires > now()) {
      metrics.cacheHits++;
      return answer(cached.topic, cached.source, 'verified', 'cache-hit', 'hit');
    }
    if (cached) cache.delete(cacheKey);

    let cacheState = 'miss';
    let job = pending.get(cacheKey);
    if (job) {
      metrics.coalesced++;
      cacheState = 'joined';
    } else {
      job = infer(provider, payload, model);
      pending.set(cacheKey, job);
      job.finally(() => pending.delete(cacheKey));
    }
    const result = await job;
    if (result.outcome !== 'verified') return answer(local(), 'Match facts', 'fallback', result.reason, cacheState);
    const source = provider === 'mock' ? 'Mock-selected match facts' : 'AI-selected match facts';
    if (cacheState === 'miss') {
      if (cache.size >= cacheLimit) cache.delete(cache.keys().next().value);
      cache.set(cacheKey, {topic: result.topic, source, expires: now() + cacheLifetime});
    }
    return answer(result.topic, source, 'verified', result.reason, cacheState);
  }

  return {explain, metrics: () => ({...metrics, cacheEntries: cache.size, inFlight: pending.size, provider: resolveProvider()})};
}
