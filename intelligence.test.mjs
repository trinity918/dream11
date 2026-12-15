import assert from 'node:assert/strict';
import {test} from 'node:test';
import {frames} from './src/event-stream.mjs';
import {checkpoints, counterfactual, explanationPlan, impact, matchState, qualification, resolveCheckpoint, teams, transition} from './src/intelligence.mjs';
import {cutoff, state, winnerOfBangladeshChase} from './src/replay.mjs';
import {createExplainer, providerFor} from './server/explain.mjs';
import {buildInsight} from './src/proactive.mjs';
import {decideNotification} from './src/notification-policy.mjs';
import {frameFor} from './src/event-stream.mjs';

const future = /105\/10|105 all out|won by|South Africa|Afghanistan take the seat/i;

test('ball 71 to ball 72 separates winning the match from qualifying', () => {
  const at71 = qualification('ball-71');
  const at72 = qualification('ball-72');
  assert.equal(matchState('71').balls, 71);
  assert.deepEqual([at71.bangladesh.canWinMatch, at71.bangladesh.canQualify, at71.bangladesh.needsExtrasOnly], [true, true, true]);
  assert.deepEqual([at72.bangladesh.canWinMatch, at72.bangladesh.canQualify], [true, false]);
  assert.equal(at71.bangladesh.lastQualifyingBallWithSix, 71);
  assert.equal(at72.routes.Bangladesh.reason, 'Too late to qualify');
  assert.deepEqual(at71.boundaryTest.atCutoff.order.map(row => row.team)[0], 'Bangladesh');
  assert.deepEqual(at71.boundaryTest.oneBallLater.order.map(row => row.team)[0], 'Australia');

  const change = transition('ball-71', 'ball-72');
  assert.deepEqual(change.semanticChanges, ['route-closed:Bangladesh', 'preferred-outcome:Australia']);
  assert.deepEqual(change.bangladesh, {canWinMatch: [true, true], canQualify: [true, false]});
  assert.deepEqual(Object.fromEntries(teams.map(team => [team, change.notifications[team].notify])),
    {Australia: true, Bangladesh: true, Afghanistan: false});
  assert.equal(transition('rain', 'ball-71').significant, false, 'An ordinary single is not a semantic change');
  assert.equal(transition('ball-72', 'ball-71').error, 'not-forward');
});

test('engine cutoffs agree with the original replay rules for every total', () => {
  for (const [checkpoint, target, quota] of [['first-four', 116, 120], ['rain', 114, 114]]) {
    const q = qualification(checkpoint);
    for (const {total, lastBall} of q.bangladesh.cutoffsByTotal) assert.equal(lastBall, cutoff(target, quota, total));
    for (const outcome of q.outcomes.filter(item => item.result === 'Bangladesh win')) {
      assert.equal(winnerOfBangladeshChase(outcome.lowestTotal, outcome.earliestBall, target, quota) === outcome.qualifier ||
        winnerOfBangladeshChase(outcome.highestTotal, outcome.latestBall, target, quota) === outcome.qualifier, true);
    }
  }
  assert.equal(qualification('first-four').bangladesh.lastQualifyingBallExactTarget, 73);
  assert.equal(qualification('rain').bangladesh.lastQualifyingBallExactTarget, 67);
  assert.equal(qualification('result').qualifier, 'Afghanistan');
  assert.deepEqual(qualification('result').outcomes, []);
});

test('every fan cohort sees identical facts and a consistent interpretation', () => {
  for (const {id} of checkpoints) {
    const views = teams.map(team => impact(id, team));
    for (const view of views.slice(1)) assert.deepEqual(view.facts, views[0].facts, id);
    for (const view of views) {
      assert.equal(view.interpretation.yourRoute === 'open', view.facts.routes[view.team].open, `${id} ${view.team}`);
    }
  }
  assert.match(impact('ball-72', 'Bangladesh').interpretation.cheerFor, /for pride: the semifinal seat has gone/);
  assert.match(impact('ball-72', 'Australia').interpretation.cheerFor, /Any Bangladesh win/);
  assert.match(impact('ball-72', 'Afghanistan').interpretation.cheerFor, /Afghanistan win/);
  assert.equal(impact('ball-72', 'India'), null);
});

test('the same four means different things by moment and by fan', () => {
  const verdicts = checkpoint => Object.fromEntries(teams.map(team => [team, impact(checkpoint, team).interpretation.scoringEvent.verdict]));
  assert.deepEqual(verdicts('first-four'), {Australia: 'mixed', Bangladesh: 'good', Afghanistan: 'bad'});
  assert.deepEqual(verdicts('second-four'), {Australia: 'good', Bangladesh: 'neutral', Afghanistan: 'bad'});
  assert.deepEqual(verdicts('ball-71'), verdicts('first-four'), 'Ball 71: the qualification route is still open');
  assert.deepEqual(verdicts('turn'), verdicts('second-four'), 'Ball 72: one ball later, the meaning flips');
  assert.equal(verdicts('result').Australia, 'settled');
});

test('new explanations are generated only on changes in meaning', () => {
  const plans = Object.fromEntries(teams.map(team => [team, explanationPlan(team)]));
  for (const plan of Object.values(plans)) {
    assert.equal(plan.events, 52, '50 deliveries, the rain revision and the result');
    assert.equal(plan.generate + plan.reuse, plan.events);
  }
  const generated = team => plans[team].rows.filter(row => row.action === 'generate').map(row => row.id);
  assert.deepEqual(generated('Australia'), ['rain', 'ball-72', 'result']);
  assert.deepEqual(generated('Bangladesh'), ['rain', 'ball-72', 'result']);
  assert.deepEqual(generated('Afghanistan'), ['rain', 'result']);
  assert.equal(plans.Australia.modelCalls, 1, 'Only the compound rain revision uses the model');
  assert.equal(plans.Australia.rows.find(row => row.id === 'ball-71').action, 'reuse', 'A single that changes nothing reuses the explanation');
  assert.equal(explanationPlan('India'), null);
});

test('no checkpoint before the result exposes the result or the semifinal fixture', () => {
  for (const {id} of checkpoints.filter(item => item.id !== 'result')) {
    const outputs = [matchState(id), qualification(id), ...teams.map(team => impact(id, team))];
    assert.doesNotMatch(JSON.stringify(outputs), future, id);
  }
  for (const frame of frames.filter(item => item.event.kind === 'delivery' && item.reason === 'accepted')) {
    assert.doesNotMatch(JSON.stringify(qualification(frame.id)), future, frame.id);
  }
  const closure = frameFor('ball-72');
  for (const team of ['Australia', 'Bangladesh']) {
    const insight = buildInsight(closure, decideNotification(closure, team).candidate);
    assert.match(insight.reason, /ball 71/);
    assert.doesNotMatch(insight.reason, future);
  }
  assert.equal(resolveCheckpoint('../etc'), null);
  assert.equal(resolveCheckpoint('duplicate-turn'), null);
  assert.equal(resolveCheckpoint('pre-match'), null);
});

test('counterfactuals use the shared rules, validate inputs and never touch recorded state', () => {
  const before = JSON.stringify(frames);
  assert.equal(counterfactual({runs: 116, balls: 73}).qualifier, 'Bangladesh');
  assert.equal(counterfactual({runs: 116, balls: 74}).qualifier, 'Australia');
  assert.equal(counterfactual({runs: 121, balls: 77}).qualifier, 'Bangladesh');
  assert.equal(counterfactual({runs: 121, balls: 78}).qualifier, 'Australia');
  assert.equal(counterfactual({from: 'ball-71', runs: 119, balls: 71}).qualifier, 'Bangladesh');
  assert.equal(counterfactual({from: 'ball-71', runs: 119, balls: 72}).qualifier, 'Australia');
  assert.equal(counterfactual({winner: 'Afghanistan'}).qualifier, 'Afghanistan');
  const fields = input => counterfactual(input).errors?.map(error => error.field);
  assert.deepEqual(fields({runs: 115, balls: 80}), ['runs']);
  assert.deepEqual(fields({runs: 122, balls: 80}), ['runs']);
  assert.deepEqual(fields({runs: 116, balls: 57}), ['balls']);
  assert.deepEqual(fields({runs: 116, balls: 121}), ['balls']);
  assert.deepEqual(fields({quota: 150, runs: 116, balls: 80}), ['quota']);
  assert.deepEqual(fields({target: 70, runs: 116, balls: 80}), ['target']);
  assert.deepEqual(fields({winner: 'Tie'}), ['winner']);
  assert.deepEqual(fields({from: 'result'}), ['from']);
  assert.deepEqual(fields({runs: '116', balls: 73}), ['runs']);
  assert.equal(JSON.stringify(frames), before, 'Recorded frames are unchanged');
  assert.equal(state(frameFor('ball-72').stream.match).bangladeshOpen, false);
});

test('/api/chat only serves its own origin and local development', async () => {
  const {default: chat} = await import('./api/chat.mjs');
  const call = async origin => {
    const res = {headers: {}, setHeader(name, value) { this.headers[name] = value; },
      status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; }, end() { return this; }};
    await chat({method: 'POST', headers: {host: 'one-seat-left.vercel.app', ...(origin && {origin})},
      socket: {remoteAddress: `test-${origin}`}, body: {question: 'What is the score?', context: {id: 'rain'}}}, res);
    return res;
  };
  for (const origin of ['https://evil.example', 'http://one-seat-left.vercel.app.evil.example', 'http://localhost:9999']) {
    assert.equal((await call(origin)).code, 403, origin);
  }
  const own = await call('https://one-seat-left.vercel.app');
  assert.deepEqual([own.code, own.headers['Access-Control-Allow-Origin']], [200, 'https://one-seat-left.vercel.app']);
  assert.equal((await call('http://127.0.0.1:4173')).code, 200);
  assert.equal((await call(undefined)).code, 200, 'Same-origin requests without an Origin header still work');
});

test('explainer caches by full context, coalesces, labels providers and falls back', async () => {
  let now = 0;
  let calls = 0;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const reply = label => ({ok: true, json: async () => ({choices: [{message: {content: label}}]})});
  const explainer = createExplainer({env: {OPENAI_API_KEY: 'stub'}, now: () => now, fetcher: async (_url, options) => {
    calls++;
    const {messages} = JSON.parse(options.body);
    const {question} = JSON.parse(messages[1].content);
    await gate;
    return reply(/score/i.test(question) ? 'What does the score mean?' : 'Who needs to win?');
  }});
  const ask = (question, extra = {}) => explainer.explain({question, team: 'Australia', checkpoint: 'ball-72', ...extra});
  const first = ask('Who needs to win?');
  const joined = ask('who needs to win');
  release();
  const [miss, join] = await Promise.all([first, joined]);
  assert.deepEqual([miss.body.cache, join.body.cache, calls], ['miss', 'joined', 1]);
  assert.equal(miss.body.source, 'AI-selected match facts');
  assert.equal((await ask('Who needs to win?')).body.cache, 'hit');
  assert.equal((await ask('What is the score?')).body.cache, 'miss', 'An unrelated question never reuses a cached answer');
  assert.equal((await ask('Who needs to win?', {team: 'Bangladesh'})).body.cache, 'miss', 'Cohorts are isolated');
  assert.equal((await ask('Who needs to win?', {checkpoint: 'ball-71'})).body.cache, 'miss', 'Checkpoints are isolated');
  assert.equal(calls, 4);
  const m = explainer.metrics();
  assert.deepEqual([m.cacheHits, m.coalesced, m.llmAttempts, m.llmCompletions], [1, 1, 4, 4]);
  now += 15 * 60_000 + 1;
  assert.equal((await ask('Who needs to win?')).body.cache, 'miss', 'Expired entries are regenerated');

  const invalid = createExplainer({env: {OPENAI_API_KEY: 'stub'}, fetcher: async () => reply('Afghanistan already qualified')});
  const rejected = await invalid.explain({question: 'Who needs to win?', checkpoint: 'rain'});
  assert.deepEqual([rejected.body.outcome, rejected.body.reason, rejected.body.topic], ['fallback', 'invalid-model-output', 'Who needs to win?']);
  assert.equal((await invalid.explain({question: 'Who needs to win?', checkpoint: 'rain'})).body.cache, 'miss', 'Rejected output is never cached');

  const down = createExplainer({env: {OPENAI_API_KEY: 'stub'}, fetcher: async () => ({ok: false, status: 503})});
  assert.equal((await down.explain({question: 'score?', checkpoint: 'rain'})).body.reason, 'provider-http-503');

  const none = createExplainer({env: {}, fetcher: async () => assert.fail('No provider call without a key')});
  const offline = await none.explain({question: 'What is the score?', checkpoint: 'rain', team: 'Afghanistan'});
  assert.deepEqual([offline.body.provider, offline.body.outcome, offline.body.cache], ['none', 'fallback', 'bypass']);
  assert.match(offline.body.answer, /33 more runs/);
  for (const question of ['what is nrr', 'What is net run rate?', 'how does the tiebreak work']) {
    assert.equal((await none.explain({question, checkpoint: 'rain'})).body.topic, 'What is net run rate?', question);
  }

  const production = createExplainer({env: {INFERENCE_PROVIDER: 'mock'}, fetcher: async () => assert.fail('No provider without a key')});
  assert.equal((await production.explain({question: 'Who needs to win?', checkpoint: 'rain'})).body.provider, 'none',
    'Production callers (Vercel) can never be switched to the mock: OpenAI or deterministic only');
  const mock = createExplainer({env: {INFERENCE_PROVIDER: 'mock'}, allowMock: true, mockLatencyMs: 1, fetcher: async () => assert.fail('Mock never calls a provider')});
  const mocked = await mock.explain({question: 'How does timing matter?', checkpoint: 'ball-71'});
  assert.deepEqual([mocked.body.provider, mocked.body.source, mocked.body.cache], ['mock', 'Mock-selected match facts', 'miss']);
  assert.equal((await mock.explain({question: 'How does timing matter?', checkpoint: 'ball-71'})).body.cache, 'hit');
  assert.equal(mock.metrics().llmAttempts, 0, 'Mock selections are not counted as LLM attempts');
  assert.equal(providerFor({OPENAI_API_KEY: 'x', INFERENCE_PROVIDER: 'none'}), 'none');
  assert.equal(providerFor({OPENAI_API_KEY: 'x', INFERENCE_PROVIDER: 'mock'}), 'openai');
  assert.equal(providerFor({INFERENCE_PROVIDER: 'mock'}, {allowMock: true}), 'mock');

  for (const body of [null, {question: ''}, {question: 'x'.repeat(301), checkpoint: 'rain'}, {question: 'Hi', checkpoint: 'rain', team: 'India'},
    {question: 'Hi', checkpoint: 'nowhere'}, {question: 'Hi', checkpoint: 'rain', language: 'fr'}]) {
    assert.equal((await none.explain(body)).status, 400, JSON.stringify(body));
  }
});
