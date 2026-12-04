import {test} from 'node:test';
import assert from 'node:assert/strict';
import {moments,state,overs,cutoff,winnerOfBangladeshChase} from './dist/replay.mjs';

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

