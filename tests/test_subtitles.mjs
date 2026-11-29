import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCues,cuesForUnit,activeCue } from '../app/services/subtitles.js';
test('subtitle timestamps use seconds, reject invalid cues and sort by time',()=>{
 const result=normalizeCues([{BeginTime:2000,EndTime:4000,Text:' B '},{BeginTime:0,EndTime:1000,Text:'A'},{BeginTime:4000,EndTime:3000,Text:'bad'}]);
 assert.deepEqual(result,[{start:0,end:1,text:'A'},{start:2,end:4,text:'B'}]);
});
test('unit subtitle ranges include overlapping sentences, respect boundaries and support seeking',()=>{
 const cues=[{start:0,end:3},{start:3,end:5},{start:6,end:8}];
 const unit=cuesForUnit(cues,2,6);assert.equal(unit.length,2);
 assert.equal(activeCue(unit,2),0);assert.equal(activeCue(unit,3),1);assert.equal(activeCue(unit,5),-1);
 assert.equal(activeCue(unit,1),0);assert.equal(cuesForUnit(cues,8,10).length,0);
});
