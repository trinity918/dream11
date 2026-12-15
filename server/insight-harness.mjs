import {buildModelContext, renderGroundedExplanation} from '../src/proactive.mjs';

const schemaVersion = 1;
const cacheLifetime = 15 * 60_000;
const cacheLimit = 32;

function schema(context) {
  return {type: 'object', additionalProperties: false, required: ['explanation', 'order', 'watch'], properties: {
    explanation: {type: 'string', enum: context.explain},
    order: {type: 'string', enum: ['evidence-first', 'stakes-first']},
    watch: {type: 'string', enum: context.watch}
  }};
}

function decode(response) {
  if (response.status !== 'completed') return null;
  const parts = response.output?.flatMap(item => item.content ?? []) ?? [];
  if (parts.some(item => item.type === 'refusal')) return null;
  const content = parts.filter(item => item.type === 'output_text').map(item => item.text).join('');
  return content && JSON.parse(content);
}

export function createInsightHarness({fetcher = (...args) => fetch(...args), env = process.env,
  timeoutMs = 3500, now = Date.now} = {}) {
  const cache = new Map();
  const pending = new Map();

  async function generate(context, key, model) {
    const start = now();
    let timer;
    let reason = 'provider-error';
    let completions = 0;
    const controller = new AbortController();
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reason = 'timeout';
        controller.abort();
        reject(new Error(reason));
      }, timeoutMs);
    });
    try {
      const request = async () => {
        const response = await fetcher('https://api.openai.com/v1/responses', {
          method: 'POST', signal: controller.signal,
          headers: {'Content-Type': 'application/json', Authorization: `Bearer ${key}`},
          body: JSON.stringify({model, store: false, max_output_tokens: 128,
            instructions: 'Compose an explanation plan for this fan. Select the evidence that best explains the stakes and order the claims. Use only the allowed IDs and the evidence in this checkpoint. The application renders all factual language.',
            input: JSON.stringify({team: context.team, checkpoint: context.frameId, facts: context.facts,
              evidenceChoices: context.explain, watchChoices: context.watch}),
            text: {format: {type: 'json_schema', name: 'match_insight', strict: true, schema: schema(context)}}})
        });
        if (!response.ok) {
          reason = `provider-http-${response.status}`;
          throw new Error(reason);
        }
        const body = await response.json();
        completions = Number(body.status === 'completed');
        reason = 'invalid-model-output';
        const verified = renderGroundedExplanation(context, decode(body));
        if (!verified) throw new Error(reason);
        return verified;
      };
      const enriched = await Promise.race([request(), timeout]);
      return {enriched, outcome: 'verified', latencyMs: now() - start, completions};
    } catch {
      return {outcome: 'fallback', reason, latencyMs: now() - start, completions};
    } finally {
      clearTimeout(timer);
    }
  }

  return async function explain(frameId, team) {
    const context = buildModelContext(frameId, team);
    if (!context) return null;
    const base = {id: context.insight.id, route: 'openai', attempts: 0, completions: 0, latencyMs: 0};
    const key = env.OPENAI_API_KEY;
    const model = env.PROACTIVE_OPENAI_MODEL || 'gpt-5.4-mini';
    if (!key) return {...base, cache: 'bypass', outcome: 'fallback', reason: 'missing-key'};
    const cacheKey = JSON.stringify([context.feed, schemaVersion, model, context.insight.kind, frameId, team]);
    const cached = cache.get(cacheKey);
    if (cached?.expires > now()) return {...base, model, cache: 'hit', outcome: 'verified', enriched: cached.enriched};
    if (cached) cache.delete(cacheKey);
    const started = pending.get(cacheKey);
    if (started) {
      const result = await started;
      return {...result, ...base, model, cache: 'joined'};
    }
    const request = generate(context, key, model);
    pending.set(cacheKey, request);
    try {
      const result = await request;
      if (result.enriched) {
        if (cache.size >= cacheLimit) cache.delete(cache.keys().next().value);
        cache.set(cacheKey, {enriched: result.enriched, expires: now() + cacheLifetime});
      }
      return {...base, ...result, model, cache: 'miss', attempts: 1};
    } finally {
      pending.delete(cacheKey);
    }
  };
}
