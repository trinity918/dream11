// Live OpenAI check: runs the production inference paths against the real API.
//   OPENAI_API_KEY=sk-... npm run check:openai     (or put the key in backend/.env)
// Makes at most 4 small requests (max 40 / 128 output tokens). Never prints the key.
import {readFileSync, existsSync} from 'node:fs';
import {createExplainer} from './server/explain.mjs';
import {createInsightHarness} from './server/insight-harness.mjs';

const env = {...process.env};
if (!env.OPENAI_API_KEY && existsSync('backend/.env')) {
  for (const line of readFileSync('backend/.env', 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (match && !line.trim().startsWith('#')) env[match[1]] ??= match[2].replace(/^["']|["']$/g, '');
  }
}
if (!env.OPENAI_API_KEY) {
  console.log('No OPENAI_API_KEY found (environment or backend/.env). Nothing was sent.');
  process.exit(2);
}
delete env.INFERENCE_PROVIDER; // test the real provider, never the mock or the kill switch

const results = [];
const report = (name, ok, details) => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}\n     ${JSON.stringify(details)}`);
};

// 1. Typed questions (/api/chat path): OpenAI picks one permitted fact label.
const explainer = createExplainer({env});
const question = {question: 'Can Bangladesh still qualify?', team: 'Bangladesh', checkpoint: 'ball-72'};
const first = (await explainer.explain(question)).body;
report(`/api/chat question via ${first.model}`, first.provider === 'openai' && first.outcome === 'verified',
  {provider: first.provider, outcome: first.outcome, reason: first.reason, topic: first.topic, latencyMs: first.latencyMs});
const repeat = (await explainer.explain(question)).body;
report('Repeat question served from cache', repeat.cache === 'hit', {cache: repeat.cache});
const unrelated = (await explainer.explain({...question, question: 'What is the capital of France?'})).body;
report('Unrelated question is declined, not invented', unrelated.topic === null || unrelated.outcome === 'fallback',
  {outcome: unrelated.outcome, topic: unrelated.topic, reason: unrelated.reason});

// 2. Pulse rain update (/api/insights path): strict JSON-schema plan, validated.
const harness = createInsightHarness({env});
const insight = await harness('rain', 'Australia');
report(`/api/insights rain update via ${insight.model}`, insight.outcome === 'verified',
  {outcome: insight.outcome, reason: insight.reason, attempts: insight.attempts, completions: insight.completions,
    latencyMs: insight.latencyMs, addedFact: insight.enriched?.addedFact});

const failed = results.filter(ok => !ok).length;
console.log(failed ? `\n${failed} check(s) failed. A reason like provider-http-404 usually means the model id is not available to this key: set CHAT_OPENAI_MODEL / PROACTIVE_OPENAI_MODEL.`
  : '\nOpenAI inference works end to end, and every answer was validated against the match facts.');
process.exit(failed ? 1 : 0);
