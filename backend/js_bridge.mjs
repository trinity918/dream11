// Warm Node worker for the FastAPI service.
//
// Protocol: newline-delimited JSON over stdin/stdout.
//   request  {"id": 7, "method": "qualification", "params": {"checkpoint": "ball-71"}}
//   response {"id": 7, "ok": true, "result": {...}}  |  {"id": 7, "ok": false, "error": {"code", "message"}}
// Requests are handled concurrently; responses may arrive out of order and are
// correlated by id. stdout carries protocol lines only; diagnostics go to stderr.
//
// The worker imports the same engine the React app ships, so the FastAPI service
// can never drift from the frontend's sporting rules.
import readline from 'node:readline';
import * as engine from '../src/intelligence.mjs';
import {buildModelContext} from '../src/proactive.mjs';
import {createExplainer, providerFor} from '../server/explain.mjs';
import {createInsightHarness} from '../server/insight-harness.mjs';

const env = process.env;
// The FastAPI demo (and only it) may opt into the labelled mock stand-in.
const provider = providerFor(env, {allowMock: true});
const mockLatencyMs = Number(env.MOCK_LATENCY_MS ?? 120);

// Mock provider for the proactive harness: answers like the Responses API with the
// first permitted plan. Labelled 'mock' everywhere; never contacts a provider.
async function mockResponses(_url, options) {
  const body = JSON.parse(options.body);
  const schema = body.text.format.schema.properties;
  await new Promise(resolve => setTimeout(resolve, mockLatencyMs));
  const plan = {explanation: schema.explanation.enum[0], order: 'evidence-first', watch: schema.watch.enum[0]};
  return {ok: true, json: async () => ({status: 'completed', output: [{content: [{type: 'output_text', text: JSON.stringify(plan)}]}]})};
}

const explainer = createExplainer({env, mockLatencyMs, allowMock: true});
const harness = provider === 'mock'
  ? createInsightHarness({env: {OPENAI_API_KEY: 'mock', PROACTIVE_OPENAI_MODEL: 'mock-plan-selector'}, fetcher: mockResponses})
  : provider === 'openai' ? createInsightHarness({env}) : createInsightHarness({env: {}});

const tallies = {
  insights: {requests: 0, llmAttempts: 0, llmCompletions: 0, verified: 0, cacheHits: 0, coalesced: 0, fallbacks: 0},
  policy: {evaluations: 0, delivered: 0, suppressed: 0},
  counterfactual: {valid: 0, rejected: 0}
};

class EngineError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const notFound = what => { throw new EngineError('not-found', what); };

const methods = {
  health: () => ({status: 'ok', pid: process.pid, node: process.version, provider, match: engine.matchInfo.id,
    rulesVersion: engine.rulesVersion}),
  matches: () => [{...engine.matchInfo, checkpoints: engine.checkpoints, recordedBalls: engine.recordedBalls}],
  state: ({checkpoint}) => engine.matchState(checkpoint) ?? notFound(`Unknown checkpoint '${checkpoint}'.`),
  qualification: ({checkpoint}) => engine.qualification(checkpoint) ?? notFound(`Unknown checkpoint '${checkpoint}'.`),
  impact: ({checkpoint, team}) => {
    if (!engine.resolveCheckpoint(checkpoint)) notFound(`Unknown checkpoint '${checkpoint}'.`);
    return engine.impact(checkpoint, team) ?? (() => { throw new EngineError('invalid', `Unknown team '${team}'.`); })();
  },
  transition: ({from, to}) => {
    const result = engine.transition(from, to);
    if (result.error === 'unknown-checkpoint') notFound(`Unknown checkpoint '${from}' or '${to}'.`);
    if (result.error === 'not-forward') throw new EngineError('invalid', 'A transition must move forward in the recorded match: choose an earlier "from" checkpoint.');
    for (const team of engine.teams) {
      tallies.policy.evaluations++;
      tallies.policy[result.notifications[team].notify ? 'delivered' : 'suppressed']++;
    }
    return result;
  },
  explanationPlan: ({team}) => engine.explanationPlan(team) ?? (() => { throw new EngineError('invalid', `Unknown team '${team}'.`); })(),
  counterfactual: params => {
    const result = engine.counterfactual(params);
    tallies.counterfactual[result.valid ? 'valid' : 'rejected']++;
    return result;
  },
  explain: async params => {
    const result = await explainer.explain(params);
    if (result.status !== 200) throw new EngineError('invalid', result.body.error);
    return {mode: 'question', ...result.body};
  },
  // Proactive update explanation through the inference harness (rain revision).
  explainUpdate: async ({checkpoint, team}) => {
    const cp = engine.resolveCheckpoint(checkpoint);
    if (!cp) notFound(`Unknown checkpoint '${checkpoint}'.`);
    const context = buildModelContext(cp.frame.id, team);
    if (!context) throw new EngineError('invalid', 'No model-enriched update exists for this checkpoint and team. The notification policy only routes compound changes (the rain revision, for Australia and Bangladesh fans) to the model; every other update is deterministic.');
    const result = await harness(cp.frame.id, team);
    const t = tallies.insights;
    t.requests++;
    t.llmAttempts += provider === 'openai' ? result.attempts ?? 0 : 0;
    t.llmCompletions += provider === 'openai' ? result.completions ?? 0 : 0;
    t.verified += Number(result.outcome === 'verified');
    t.fallbacks += Number(result.outcome === 'fallback');
    t.cacheHits += Number(result.cache === 'hit');
    t.coalesced += Number(result.cache === 'joined');
    return {mode: 'update', checkpoint: cp.id, team, provider, deterministic: context.insight.text,
      enriched: result.enriched?.text ?? null, addedFact: result.enriched?.addedFact ?? null,
      outcome: result.outcome, reason: result.reason ?? null, cache: result.cache, latencyMs: result.latencyMs, model: result.model ?? null};
  },
  metrics: () => ({provider, inference: explainer.metrics(), insights: tallies.insights, policy: tallies.policy,
    counterfactual: tallies.counterfactual}),
  ...(env.BRIDGE_TEST_HOOKS === '1' && {
    sleep: ({ms}) => new Promise(resolve => setTimeout(() => resolve({slept: ms}), ms)),
    crash: () => process.exit(3)
  })
};

function send(message) {
  process.stdout.write(JSON.stringify(message) + '\n');
}

async function handle(line) {
  let request;
  try {
    request = JSON.parse(line);
  } catch {
    return send({id: null, ok: false, error: {code: 'bad-request', message: 'Invalid JSON line.'}});
  }
  const {id, method, params = {}} = request ?? {};
  const fn = Object.hasOwn(methods, method) ? methods[method] : null;
  if (!fn) return send({id, ok: false, error: {code: 'bad-request', message: `Unknown method '${method}'.`}});
  try {
    send({id, ok: true, result: await fn(params)});
  } catch (error) {
    if (!(error instanceof EngineError)) process.stderr.write(`[js_bridge] ${method} failed: ${error?.stack ?? error}\n`);
    send({id, ok: false, error: {code: error instanceof EngineError ? error.code : 'internal', message: error instanceof EngineError ? error.message : 'Engine error.'}});
  }
}

// Clean shutdown: when FastAPI closes stdin, finish in-flight requests, then exit.
let inFlight = 0;
let closing = false;
const exitIfDrained = () => { if (closing && inFlight === 0) process.exit(0); };
const input = readline.createInterface({input: process.stdin, crlfDelay: Infinity});
input.on('line', line => {
  if (!line.trim()) return;
  inFlight++;
  handle(line).finally(() => { inFlight--; exitIfDrained(); });
});
input.on('close', () => { closing = true; exitIfDrained(); });
process.stderr.write(`[js_bridge] ready pid=${process.pid} provider=${provider}\n`);
