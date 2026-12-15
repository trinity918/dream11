import assert from 'node:assert/strict';
import { test } from 'node:test';
import insightHandler, { respondToInsight } from './api/insights.mjs';
import { createInsightHarness } from './server/insight-harness.mjs';
import { frameFor, frames, initialStream, readFrames, reduceEvent } from './src/event-stream.mjs';
import { cooldownSeconds, decideNotification, semanticChanges } from './src/notification-policy.mjs';
import { buildInsight, buildModelContext } from './src/proactive.mjs';
import { state } from './src/replay.mjs';

const score = ({ runs, wickets, balls, target, quota }) => [runs, wickets, balls, target, quota];

test('historical stream reconstructs every legal ball from the first four to the result', () => {
  const deliveries = frames.filter(frame => frame.event.kind === 'delivery' && frame.reason === 'accepted');
  assert.deepEqual(deliveries.map(frame => frame.event.ball), Array.from({length: 50}, (_, index) => 58 + index));
  assert.ok(deliveries.every(frame => frame.event.legal && frame.event.provenance === 'historical'));
  assert.deepEqual(deliveries.filter(frame => frame.event.extra).map(frame => frame.event.ball), [89, 97]);
  assert.deepEqual(deliveries.filter(frame => frame.event.wickets).map(frame => frame.event.ball), [65, 66, 86, 106, 107]);

  const checkpoints = {
    'ball-58': [77, 5, 58, 116, 120],
    'ball-66': [80, 7, 66, 116, 120],
    'ball-70': [81, 7, 70, 116, 120],
    rain: [81, 7, 70, 114, 114],
    'ball-71': [82, 7, 71, 114, 114],
    'ball-72': [82, 7, 72, 114, 114],
    'ball-84': [91, 7, 84, 114, 114],
    'ball-90': [94, 8, 90, 114, 114],
    'ball-92': [98, 8, 92, 114, 114],
    'ball-102': [102, 8, 102, 114, 114],
    'ball-105': [105, 8, 105, 114, 114],
    'ball-106': [105, 9, 106, 114, 114],
    'ball-107': [105, 10, 107, 114, 114],
    result: [105, 10, 107, 114, 114]
  };
  for (const [id, expected] of Object.entries(checkpoints)) {
    assert.deepEqual(score(frameFor(id).stream.match), expected, id);
  }
  const before = state(frameFor('ball-71').stream.match);
  const after = state(frameFor('ball-72').stream.match);
  assert.equal(before.bangladeshOpen, true);
  assert.deepEqual(after.open, {Bangladesh: false, Australia: true, Afghanistan: true});
  assert.equal(after.matchOpen, true);
  assert.equal(after.runsNeeded, 32);
  assert.equal(after.ballsLeft, 42);
  assert.ok(frames.slice(0, frameFor('result').position).every(frame => !frame.stream.match?.winner));
  assert.deepEqual({winner: frameFor('result').stream.match.winner, margin: frameFor('result').stream.match.margin},
    {winner: 'Afghanistan', margin: 8});
});

test('repeated and invalid envelopes preserve state, and gaps can be retried in order', () => {
  const one = initialStream();
  const pre = frameFor('pre-match').event;
  const seed = frameFor('chase-seed').event;
  const ball58 = frameFor('ball-58').event;
  const reject = (stream, event, reason) => {
    const result = reduceEvent(stream, event);
    assert.equal(result.reason, reason);
    assert.equal(result.stream, stream);
  };
  reject(one, seed, 'out-of-order-event');
  reject(one, {...pre, id: '../unknown'}, 'invalid-envelope');
  reject(one, {...pre, provenance: 'historical'}, 'invalid-clock');

  const two = reduceEvent(one, pre).stream;
  const three = reduceEvent(two, seed).stream;
  reject(three, seed, 'duplicate-event');
  reject(three, {...seed, sequence: ball58.sequence}, 'conflicting-event-id');
  reject(three, {...pre, id: 'old-clock-with-new-id'}, 'delayed-event');
  reject(three, {...ball58, ball: 59}, 'invalid-delivery');
  reject(three, {...ball58, runs: -1}, 'invalid-delivery');
  reject(three, {...ball58, kind: 'result', winner: 'Afghanistan', margin: 8}, 'invalid-result');
  reject(three, {...ball58, kind: 'revision', quota: 114, target: 114}, 'invalid-revision');
  assert.equal(reduceEvent(three, ball58).stream.match.runs, 77);

  const beforeResult = frameFor('result').previous;
  const finalRecord = frameFor('result').event;
  reject(beforeResult, {...finalRecord, winner: 'Australia'}, 'invalid-result');
  reject(beforeResult, {...finalRecord, winner: 'Bangladesh'}, 'invalid-result');
  reject(beforeResult, {...finalRecord, margin: 7}, 'invalid-result');

  const duplicate = frameFor('duplicate-turn');
  assert.equal(duplicate.reason, 'duplicate-event');
  assert.equal(duplicate.previous, duplicate.stream);
  assert.equal(duplicate.stream, frameFor('ball-72').stream);
  assert.equal(duplicate.event.id, 'ball-72');
  assert.equal(duplicate.event.replayEnvelope, 'duplicate-turn');
});

test('simulated clock advances without editing facts and the sourced fixture starts after the result', () => {
  const timed = frameFor('chase-clock');
  assert.equal(timed.reason, 'accepted');
  assert.equal(timed.event.provenance, 'synthetic');
  assert.equal(timed.stream.match, timed.previous.match);
  assert.equal(timed.stream.match.balls, 58);
  assert.ok(timed.stream.at > timed.previous.at);

  const result = frameFor('result');
  const before = frameFor('result-clock');
  const confirmed = frameFor('fixture-confirmed');
  assert.deepEqual(result.stream.fixtures, []);
  assert.deepEqual(before.stream.fixtures, []);
  assert.ok(confirmed.position > result.position);
  assert.equal(confirmed.event.provenance, 'historical');
  assert.deepEqual(confirmed.stream.fixtures[0].teams, ['Afghanistan', 'South Africa']);
  assert.equal(new Date(confirmed.stream.fixtures[0].startsAt).toISOString(), '2024-06-27T00:30:00.000Z');
  assert.match(confirmed.stream.fixtures[0].source, /^https:\/\/www\.icc-cricket\.com\//);
  const unverified = {...confirmed.event, fixture: {...confirmed.event.fixture, source: 'https://example.org/calendar'}};
  const rejected = reduceEvent(confirmed.previous, unverified);
  assert.equal(rejected.reason, 'unverified-fixture');
  assert.equal(rejected.stream, confirmed.previous);
});

test('clock-only, qualification, and ordinary-play decisions are distinct', () => {
  const clock = frameFor('chase-clock');
  const ordinary = frameFor('ball-71');
  const closure = frameFor('ball-72');
  assert.deepEqual(semanticChanges(clock), []);
  assert.equal(decideNotification(clock, 'Australia').reason, 'schedule-not-due');
  assert.equal(decideNotification(clock, 'Australia', {mode: 'timed'}).candidate?.kind, 'summary');
  assert.equal(decideNotification(clock, 'Australia', {mode: 'timed'}).candidate?.trigger, 'time');
  assert.equal(decideNotification(clock, 'Australia', {mode: 'timed'}).route, 'deterministic');

  assert.deepEqual(semanticChanges(ordinary), []);
  for (const team of ['Australia', 'Bangladesh', 'Afghanistan']) {
    const quiet = decideNotification(ordinary, team, {mode: 'timed'});
    assert.equal(quiet.reason, 'no-semantic-change');
    assert.equal(quiet.route, 'none');
    assert.equal(quiet.candidate, undefined);
  }

  assert.deepEqual(semanticChanges(closure), ['route-closed:Bangladesh', 'preferred-outcome:Australia']);
  const australian = decideNotification(closure, 'Australia');
  const bangladeshi = decideNotification(closure, 'Bangladesh');
  assert.equal(australian.candidate?.kind, 'qualification');
  assert.equal(bangladeshi.candidate?.kind, 'qualification');
  assert.equal(australian.candidate?.trigger, 'event');
  assert.notEqual(australian.candidate?.id, bangladeshi.candidate?.id);
  assert.deepEqual({reason: decideNotification(closure, 'Afghanistan').reason, route: decideNotification(closure, 'Afghanistan').route},
    {reason: 'irrelevant-to-fan', route: 'none'});
  assert.equal(decideNotification(closure, 'Australia', {enabled: false}).reason, 'updates-muted');
  assert.equal(decideNotification(closure, 'India').reason, 'unknown-cohort');
  assert.equal(decideNotification(closure, 'Australia', {ledger: [australian.candidate]}).reason, 'duplicate-notification');
  assert.equal(decideNotification(frameFor('duplicate-turn'), 'Australia').reason, 'duplicate-event');
});

test('higher priority qualification bypasses the same cooldown that suppresses a due update', () => {
  const prior = decideNotification(frameFor('rain'), 'Australia');
  const closure = frameFor('ball-72');
  assert.equal(prior.route, 'openai');
  const justBeforeClosure = {...prior.candidate, at: closure.stream.at - cooldownSeconds + 1};
  assert.equal(decideNotification(closure, 'Australia', {ledger: [justBeforeClosure]}).reason, 'delivered');

  const summary = frameFor('chase-clock');
  const recent = {...prior.candidate, at: summary.stream.at - cooldownSeconds + 1};
  assert.equal(decideNotification(summary, 'Australia', {mode: 'timed', ledger: [recent]}).reason, 'cooldown');
  assert.equal(decideNotification(summary, 'Australia', {mode: 'timed', ledger: [{...recent, at: recent.at - 1}]}).reason, 'delivered');

  const ledger = [];
  const observed = new Map();
  for (const frame of frames) {
    const result = decideNotification(frame, 'Australia', {mode: 'timed', ledger});
    observed.set(frame.id, [result.reason, result.route]);
    if (result.candidate) ledger.unshift(result.candidate);
  }
  assert.deepEqual(observed.get('chase-clock'), ['delivered', 'deterministic']);
  assert.deepEqual(observed.get('rain'), ['delivered', 'openai']);
  assert.deepEqual(observed.get('cooldown-clock'), ['cooldown', 'none']);
  assert.deepEqual(observed.get('ball-71'), ['no-semantic-change', 'none']);
  assert.deepEqual(observed.get('ball-72'), ['delivered', 'deterministic']);
  assert.deepEqual(observed.get('duplicate-turn'), ['duplicate-event', 'none']);
  assert.ok(frameFor('ball-72').stream.at - frameFor('rain').stream.at < cooldownSeconds);
});

test('opening briefs, definitive results, and confirmed fixture reminders use appropriate evidence windows', () => {
  const pre = decideNotification(frameFor('pre-match'), 'Bangladesh', {mode: 'timed'});
  assert.equal(pre.candidate?.kind, 'briefing');
  assert.equal(frameFor('pre-match').stream.match, null);
  assert.deepEqual(semanticChanges(frameFor('ball-107')), []);
  assert.equal(decideNotification(frameFor('ball-107'), 'Australia').reason, 'no-semantic-change');
  assert.deepEqual(semanticChanges(frameFor('result')), ['match-decided']);

  const results = Object.fromEntries(['Australia', 'Bangladesh', 'Afghanistan'].map(team => [team, decideNotification(frameFor('result'), team).candidate]));
  const resultTimer = frameFor('result-clock');
  assert.equal(decideNotification(resultTimer, 'Australia', {mode: 'timed'}).candidate?.kind, 'result');
  assert.equal(decideNotification(resultTimer, 'Australia', {mode: 'timed', ledger: [results.Australia]}).reason, 'duplicate-notification');
  assert.equal(decideNotification(resultTimer, 'Afghanistan', {mode: 'timed', ledger: [results.Afghanistan]}).reason, 'duplicate-notification');
  const reminder = frameFor('fixture-clock');
  assert.deepEqual(decideNotification(reminder, 'Afghanistan', {mode: 'timed', ledger: [results.Afghanistan]}).candidate?.fixture.teams,
    ['Afghanistan', 'South Africa']);
  assert.equal(decideNotification(reminder, 'Bangladesh', {mode: 'timed', ledger: [results.Bangladesh]}).reason, 'duplicate-notification');

  const unrelated = {...reminder, stream: {...reminder.stream, fixtures: [{...reminder.stream.fixtures[0], teams: ['India', 'South Africa']}]}};
  assert.equal(decideNotification(unrelated, 'Afghanistan', {mode: 'timed', ledger: [results.Afghanistan]}).reason, 'duplicate-notification');
  const anotherOpponent = {...reminder, stream: {...reminder.stream,
    fixtures: [{...reminder.stream.fixtures[0], teams: ['Afghanistan', 'England']}]}};
  const hypothetical = decideNotification(anotherOpponent, 'Afghanistan', {mode: 'timed', ledger: [results.Afghanistan]});
  assert.match(buildInsight(anotherOpponent, hypothetical.candidate).headline, /meet England/);
});

test('a synthetic revision can reopen a route and reverse the preferred outcome', () => {
  const before = frameFor('ball-72').stream;
  const synthetic = {
    id: 'hypothetical-revision', reason: 'accepted',
    previous: before, event: {kind: 'revision', provenance: 'synthetic'},
    stream: {...before, at: before.at + 1, match: {...before.match, target: 116, quota: 120}}
  };
  assert.deepEqual(semanticChanges(synthetic), ['target-revised', 'route-opened:Bangladesh', 'preferred-outcome:Australia']);
  assert.equal(decideNotification(synthetic, 'Bangladesh').candidate?.kind, 'qualification');
  assert.equal(decideNotification(synthetic, 'Australia').candidate?.kind, 'qualification');
});

test('a synthetic Bangladesh match win uses wickets and can qualify Bangladesh or Australia', () => {
  for (const [winningBall, qualifier] of [[67, 'Bangladesh'], [72, 'Australia']]) {
    const [seed, winningDelivery, result] = readFrames([
      {id: 'synthetic-seed', kind: 'seed', sequence: 1, at: 0, provenance: 'synthetic',
        score: {runs: 113, wickets: 7, balls: winningBall - 1, target: 114, quota: 114}},
      {id: 'synthetic-winning-ball', kind: 'delivery', sequence: 2, at: 12, provenance: 'synthetic',
        ball: winningBall, legal: true, runs: 1, wickets: 0},
      {id: 'synthetic-result', kind: 'result', sequence: 3, at: 12, provenance: 'synthetic',
        ball: winningBall, winner: 'Bangladesh', margin: 3}
    ]);
    assert.ok([seed, winningDelivery, result].every(frame => frame.reason === 'accepted'));
    assert.deepEqual(semanticChanges(winningDelivery), []);
    assert.deepEqual(semanticChanges(result), ['match-decided']);
    assert.equal(state(result.stream.match).qualifier, qualifier);
    const fan = buildInsight(result, decideNotification(result, qualifier).candidate);
    assert.equal(fan.headline, 'Bangladesh won by 3 wickets.');
    assert.equal(fan.why, 'Your team takes the semifinal seat.');
  }
});

const validPlan = {explanation: 'quota', order: 'evidence-first', watch: 'chase'};
const exampleEnv = {OPENAI_API_KEY: 'test-provider-stub', PROACTIVE_OPENAI_MODEL: 'test-model'};

function completion(draft, status = 'completed') {
  return {ok: true, json: async () => ({status, output: [{content: [{type: 'output_text', text: JSON.stringify(draft)}]}]})};
}

test('the grounding context preserves cohort and checkpoint boundaries', () => {
  const closure = frameFor('ball-72');
  const aus = buildInsight(closure, decideNotification(closure, 'Australia').candidate);
  const ban = buildInsight(closure, decideNotification(closure, 'Bangladesh').candidate);
  assert.notEqual(aus.why, ban.why);
  assert.match(aus.why, /any Bangladesh win/i);
  assert.match(ban.headline, /route.*closed/i);
  assert.match(ban.why, /still win this match/i);
  for (const insight of [aus, ban]) {
    assert.match(insight.watch, /32 runs.*42 balls/i);
    assert.doesNotMatch(insight.text, /105\/10|won by|South Africa/i);
  }

  const briefing = frameFor('pre-match');
  const brief = buildInsight(briefing, decideNotification(briefing, 'Afghanistan', {mode: 'timed'}).candidate);
  assert.doesNotMatch(brief.text, /\b11[46]\b|\b\d+\/\d+\b|won by|South Africa/i);
  for (const team of ['Australia', 'Bangladesh']) {
    const allowed = buildModelContext('rain', team);
    assert.equal(allowed.team, team);
    assert.match(allowed.facts.target, /Target 114 in 19 overs/);
    assert.match(allowed.facts.chase, /33 runs.*44 balls/);
    assert.match(allowed.facts.deadline, /ball 77 to ball 71/);
    assert.doesNotMatch(JSON.stringify(allowed.facts), /82\/7|42 balls|105\/10|won by|South Africa/i);
  }
  assert.equal(buildModelContext('rain', 'Afghanistan'), null);
  assert.equal(decideNotification(frameFor('rain'), 'Afghanistan').route, 'deterministic');
});

test('invalid or forged trigger input cannot start the provider', async () => {
  let fetches = 0;
  const harness = createInsightHarness({env: exampleEnv, fetcher: async () => { fetches++; return completion(validPlan); }});
  for (const input of [null, [], 'rain', {team: 'Australia'}, {checkpoint: 'missing', team: 'Australia'},
    {checkpoint: 'rain', team: 'India'}, {checkpoint: 'rain', team: 'Afghanistan'}, {checkpoint: 'ball-71', team: 'Australia'},
    {checkpoint: 'ball-72', team: 'Afghanistan'}, {checkpoint: 'duplicate-turn', team: 'Australia'},
    {checkpoint: 'pre-match', team: 'Australia'}, {checkpoint: 'result', team: 'Australia'},
    {checkpoint: 'rain', team: 'Australia', match: 'Afghanistan won by eight runs in a chase on 105/10'}]) {
    assert.equal((await respondToInsight(input, harness)).status, 400, JSON.stringify(input));
  }
  assert.equal(fetches, 0);

  const invoke = async req => {
    let payload;
    const headers = {};
    const res = {setHeader(name, value) { headers[name] = value; }, end(value) { payload = JSON.parse(value); }};
    await insightHandler({headers: {'content-type': 'application/json'}, ...req}, res);
    return {status: res.statusCode, headers, payload};
  };
  assert.equal((await invoke({method: 'GET'})).status, 405);
  assert.equal((await invoke({method: 'POST', headers: {'content-type': 'text/plain'}, body: '{}'})).status, 415);
  assert.equal((await invoke({method: 'POST', body: 'x'})).status, 400);
  assert.equal((await invoke({method: 'POST', body: 'x'.repeat(1025)})).status, 400);
  assert.equal((await invoke({method: 'POST', body: {checkpoint: 'ball-72', team: 'Afghanistan'}})).headers['Cache-Control'], 'no-store');
});

test('concurrent equal state keys coalesce, warm results hit, and cohorts stay isolated', async () => {
  let now = 1;
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const requests = [];
  const harness = createInsightHarness({env: exampleEnv, now: () => now, fetcher: async (url, config) => {
    requests.push({url, body: JSON.parse(config.body)});
    await pending;
    now += 5;
    return completion(validPlan);
  }});
  const input = {checkpoint: 'rain', team: 'Australia'};
  const first = respondToInsight(input, harness);
  const concurrent = respondToInsight(input, harness);
  release();
  const [miss, joined] = await Promise.all([first, concurrent]);
  const hit = await respondToInsight(input, harness);
  assert.deepEqual([miss, joined, hit].map(response => response.status), [200, 200, 200]);
  assert.deepEqual([miss, joined, hit].map(response => [response.body.cache, response.body.attempts, response.body.completions]),
    [['miss', 1, 1], ['joined', 0, 0], ['hit', 0, 0]]);
  assert.deepEqual(hit.body.enriched, miss.body.enriched);
  assert.equal(miss.body.latencyMs, 5);
  assert.equal(requests.length, 1);
  assert.match(hit.body.enriched.text, /114 legal balls, down from 120/);

  const different = await respondToInsight({...input, team: 'Bangladesh'}, harness);
  assert.equal(different.body.cache, 'miss');
  assert.notEqual(different.body.enriched.text, hit.body.enriched.text);
  assert.equal(different.body.attempts, 1);
  assert.equal(requests[0].url, 'https://api.openai.com/v1/responses');
  assert.equal(requests[0].body.model, 'test-model');
  assert.equal(requests[0].body.store, false);
  assert.equal(requests[0].body.max_output_tokens, 128);
  assert.equal(requests[0].body.text.format.strict, true);
  assert.equal(requests[0].body.text.format.schema.additionalProperties, false);
  const asSent = requests.map(({body}) => JSON.parse(body.input));
  assert.deepEqual(asSent.map(item => [item.checkpoint, item.team]), [['rain', 'Australia'], ['rain', 'Bangladesh']]);
  assert.ok(asSent.every(item => !/105\/10|82\/7|South Africa|won by/.test(JSON.stringify(item))));

  now += 15 * 60_000 + 1;
  assert.equal((await respondToInsight(input, harness)).body.cache, 'miss');
  assert.equal(requests.length, 3);
});

test('unavailable, invalid, and timed-out provider responses retain deterministic fallback', async () => {
  const input = {checkpoint: 'rain', team: 'Australia'};
  const missingKey = createInsightHarness({env: {}, fetcher: async () => assert.fail('No provider request without a key')});
  const missing = await respondToInsight(input, missingKey);
  assert.deepEqual([missing.status, missing.body.outcome, missing.body.reason, missing.body.attempts, missing.body.completions],
    [200, 'fallback', 'missing-key', 0, 0]);

  for (const draft of [{...validPlan, invented: 'Afghanistan are already in the semifinal'},
    {...validPlan, explanation: 'invented-fact'}, {...validPlan, watch: 'quota'}, {...validPlan, order: 'future-first'}]) {
    let fetches = 0;
    const invalid = createInsightHarness({env: exampleEnv, fetcher: async () => { fetches++; return completion(draft); }});
    const fallback = await respondToInsight(input, invalid);
    const next = await respondToInsight(input, invalid);
    assert.deepEqual([fallback.status, fallback.body.outcome, fallback.body.reason, fallback.body.attempts, fallback.body.completions],
      [200, 'fallback', 'invalid-model-output', 1, 1]);
    assert.equal(next.body.cache, 'miss');
    assert.equal(fetches, 2, 'A rejected explanation is never cached');
  }

  const unavailable = createInsightHarness({env: exampleEnv, fetcher: async () => ({ok: false, status: 503})});
  const upstream = await respondToInsight(input, unavailable);
  assert.deepEqual([upstream.body.outcome, upstream.body.reason, upstream.body.attempts, upstream.body.completions],
    ['fallback', 'provider-http-503', 1, 0]);

  let observedSignal;
  const timeout = createInsightHarness({env: exampleEnv, timeoutMs: 15, fetcher: async (_url, {signal}) => {
    observedSignal = signal;
    return await new Promise(() => {});
  }});
  const late = await respondToInsight(input, timeout);
  assert.deepEqual([late.body.outcome, late.body.reason, late.body.attempts, late.body.completions], ['fallback', 'timeout', 1, 0]);
  assert.equal(observedSignal.aborted, true);
});
