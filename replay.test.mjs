import {test} from 'node:test';
import assert from 'node:assert/strict';
import {moments,state,overs,cutoff,winnerOfBangladeshChase} from './src/replay.mjs';

test('original target and a full winning boundary have different limits', () => {
  assert.equal(overs(73), '12.1');
  assert.equal(cutoff(116,120),73);
  assert.equal(cutoff(116,120,119),75);
  assert.equal(cutoff(116,120,121),77);
  assert.equal(winnerOfBangladeshChase(121,78,116,120),'Australia');
});

test('rain revision and the balls immediately around the closure', () => {
  const rain = moments[1];
  assert.equal(cutoff(114,114),67);
  assert.equal(cutoff(114,114,119),71);
  assert.equal(state(rain).bangladeshOpen,true);
  assert.equal(state({...rain,runs:82,balls:71}).bangladeshOpen,true);
  assert.equal(winnerOfBangladeshChase(119,71,114,114),'Bangladesh');
  assert.equal(winnerOfBangladeshChase(119,72,114,114),'Australia');
  assert.deepEqual(state(moments[2]).open,{Bangladesh:false,Australia:true,Afghanistan:true});
  assert.equal(state(moments[2]).matchOpen,true);
  assert.equal(state(moments[2]).runsNeeded,32);
  assert.equal(state(moments[2]).ballsLeft,42);
});

test('all checkpoints are sourced and only the final checkpoint has the winner', () => {
  assert.ok(moments.every(moment => moment.source.length >= 2));
  assert.ok(moments.slice(0,-1).every(moment => !moment.winner));
  assert.deepEqual(state(moments.at(-1)).open,{Bangladesh:false,Australia:false,Afghanistan:true});
});


import { changesBetween, ball71, perspectives } from './src/replay.mjs';
import { fanGuide, localTopic } from './src/fan-guide.mjs';
import handler from './api/chat.mjs';

test('semantic events distinguish rain, an ordinary single, closure and result', () => {
  assert.deepEqual(changesBetween(moments[0],moments[1]), ['Target revised']);
  assert.deepEqual(changesBetween(moments[1],ball71), []);
  assert.deepEqual(changesBetween(ball71,moments[2]), ['Bangladesh route closed']);
  assert.deepEqual(changesBetween(moments[3],moments[4]), ['Australia route closed','Match decided']);
  for (const team of perspectives) {
    const facts = fanGuide(moments[2],team);
    assert.equal(localTopic('Who won?',facts),'Who needs to win?');
    assert.doesNotMatch(JSON.stringify(facts),/won by|finished on 105/);
  }
  assert.match(fanGuide(moments[2],'Bangladesh')['Who needs to win?'], /route has closed/);
});

test('API reconstructs the checkpoint and rejects unverified model copy', async t => {
  const previousKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'test';
  t.after(() => { if (previousKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previousKey; });
  let payload;
  t.mock.method(globalThis,'fetch',async (url, options) => {
    payload = options.body;
    return {ok:true,json:async () => ({choices:[{message:{content:'unverified answer'}}]})};
  });
  const req = {method:'POST',headers:{},body:{question:'Who won?',context:{id:'rain',winner:'Afghanistan'}}};
  const res = {setHeader(){},status(code){this.code=code;return this;},json(body){this.body=body;}};
  await handler(req,res);
  assert.ok(payload);
  assert.doesNotMatch(payload,/finished on 105|Afghanistan won/);
  assert.equal(res.code,200);
  assert.deepEqual(res.body,{topic:'Who needs to win?',source:'Match facts'});
  delete process.env.OPENAI_API_KEY;
  req.body.question = 'What is the score?';
  await handler(req,res);
  assert.deepEqual(res.body,{topic:'What does the score mean?',source:'Match facts'});
  req.body.context.id = 'unknown';
  await handler(req,res);
  assert.equal(res.code,400);
});
