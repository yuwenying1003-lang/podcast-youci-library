import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/src/index.js';
import { issueSession } from '../worker/src/auth.js';
import { validateBatch } from '../worker/src/feedback-batch.js';
const items = ['daily','social','work'].map(type=>({type,sentence:'I can help.',target_pattern:'I can',scenario_zh:'Offer help.',reference_answer:'I can help you.'}));
test('batch validation limits a click to three distinct scenes of one pattern',()=>{
  assert.equal(validateBatch(items).length,3);
  for(const invalid of [[],[...items,items[0]],[items[0],items[0]],[items[0],{...items[1],sentence:''}],[items[0],{...items[1],target_pattern:'Different'}]]) assert.throws(()=>validateBatch(invalid));
});
test('one or three sentences charge one quota; all failed refunds; partial success charges one',async()=>{
  let count=0;
  const env={ALLOWED_ORIGIN:'https://example.com',SESSION_SECRET:'a'.repeat(40),GEMINI_API_KEY:'test',DAILY_LIMIT:'20',AI_RATE_LIMITER:{limit:async()=>({success:true})},DB:{prepare:sql=>({bind:()=>({first:async()=>({request_count:++count}),run:async()=>{count--;}})})}};
  const token=await issueSession('test@example.com',env);
  const run=async value=>worker.fetch(new Request('https://worker.test/v1/feedback',{method:'POST',headers:{Origin:env.ALLOWED_ORIGIN,Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({items:value})}),env);
  const old=globalThis.fetch;
  const good=()=>new Response(JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify({status:'correct',grammar_feedback_zh:'OK',pattern_usage_feedback_zh:'OK',corrected_sentence:'I can help.',natural_alternative:'I can assist.',brief_explanation_zh:'OK'})}]}}]}));
  try{
    globalThis.fetch=async()=>good();
    let result=await (await run(items)).json();assert.equal(count,1);assert.equal(result.remaining,19);assert.equal(result.results.length,3);
    await run(items.slice(0,1));assert.equal(count,2);
    globalThis.fetch=async()=>new Response('unavailable',{status:503});
    result=await (await run(items)).json();assert.equal(count,2);assert.equal(result.charged,false);assert.equal(result.remaining,18);
    let calls=0;globalThis.fetch=async()=>++calls===1?good():new Response('unavailable',{status:503});
    result=await (await run(items)).json();assert.equal(count,3);assert.equal(result.charged,true);assert.equal(result.results.filter(r=>r.feedback).length,1);
    assert.equal((await run([])).status,400);assert.equal(count,3);
  }finally{globalThis.fetch=old;}
});
