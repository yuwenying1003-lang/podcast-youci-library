import test from 'node:test';
import assert from 'node:assert/strict';
import { practiceState, filledScenarios } from '../app/services/chunk-practice.js';
const scenes = [{type:'daily'},{type:'social'},{type:'work'}];
test('legacy sentences migrate to their selected scenario only', () => {
  const state = practiceState({sentence:'My work sentence.',scenario:2},scenes);
  assert.deepEqual(state.sentences,{work:'My work sentence.'});
  assert.equal(state.sentences.daily,undefined);
  assert.equal(state.sentences.social,undefined);
  assert.equal(practiceState('Old sentence.',scenes).sentences.daily,'Old sentence.');
});
test('saved scenario drafts survive reload independently and blanks are omitted from checks', () => {
  let state = practiceState(null,scenes);
  state.sentences.daily='I cook at home.';
  state.sentences.work='I work with a team.';
  state.sentences.social='   ';
  state.scenario=1;
  state=practiceState(JSON.parse(JSON.stringify(state)),scenes);
  assert.deepEqual(filledScenarios(state,scenes).map(s=>s.type),['daily','work']);
  state.sentences.daily='';
  assert.equal(state.sentences.work,'I work with a team.');
  assert.equal(filledScenarios(state,scenes).length,1);
});
test('migration never replaces a newer saved scenario sentence', () => {
  const state=practiceState({sentence:'Old',scenario:0,sentences:{daily:'New'}},scenes);
  assert.equal(state.sentences.daily,'New');
  assert.equal(state.sentence,undefined);
});
