import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSnapshot, learningSync } from '../worker/src/learning-sync.js';
import { issueSession } from '../worker/src/auth.js';
import { snapshot } from '../app/services/learning-sync.js';

test('sync only collects learning records, never sessions or secrets', () => {
  const data = {'podcast-youci-progress-v3-abc':'{}','podcast-youci-ai-session':'secret','podlingora-learning-collection-v1':'[]'};
  const storage = {length:3,key:i=>Object.keys(data)[i],getItem:k=>data[k]};
  assert.equal(Object.keys(snapshot(storage)).length,2);
  assert.throws(()=>validateSnapshot({'podcast-youci-ai-session':'secret'}));
  assert.throws(()=>validateSnapshot({'podlingora-learning-collection-v1':'{}'}));
  assert.deepEqual(validateSnapshot({'podcast-youci-progress-v3-abc':'{}'}),{'podcast-youci-progress-v3-abc':'{}'});
});

test('sync isolates users and rejects stale revisions',async () => {
  const rows = new Map();
  const env={SESSION_SECRET:'a'.repeat(48),DB:{prepare(sql){return {bind(...args){return {async first(){
    if(sql.startsWith('SELECT')) return rows.get(args[0]) || null;
    if(sql.startsWith('INSERT')) { if(rows.has(args[0])) return null; rows.set(args[0],{revision:1,payload:args[1]}); return {revision:1}; }
    const row=rows.get(args[2]); if(!row || row.revision!==args[3]) return null;
    row.revision++; row.payload=args[0]; return {revision:row.revision};
  }}}}}}};
  const token=await issueSession('one@example.com',env), other=await issueSession('two@example.com',env);
  const request=(method,body,bearer=token)=>new Request('https://example.com/v1/learning',{method,headers:{Authorization:`Bearer ${bearer}`},...(body ? {body:JSON.stringify(body)}:{})});
  assert.equal((await learningSync(request('GET',null,''),env,{})).status,401);
  const value={revision:0,snapshot:{'podcast-youci-progress-v3-abc':'{"unit":2}'}};
  assert.equal((await learningSync(request('POST',value),env,{})).status,200);
  assert.equal((await learningSync(request('POST',value),env,{})).status,409);
  const mine=await (await learningSync(request('GET'),env,{})).json();
  assert.equal(mine.revision,1);
  const theirs=await (await learningSync(request('GET',null,other),env,{})).json();
  assert.equal(theirs.revision,0);
});
