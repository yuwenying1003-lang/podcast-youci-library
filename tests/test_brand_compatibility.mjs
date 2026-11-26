import test from 'node:test';
import assert from 'node:assert/strict';
import { SignJWT } from 'jose';
import { issueSession, verifySession } from '../worker/src/auth.js';
import { ProgressStore } from '../app/services/progress.js';
import { LEGACY_ISSUER, LEGACY_AUDIENCE, LEGACY_PROGRESS_PREFIX } from '../app/services/legacy-identifiers.js';

test('Podlingora accepts old signed sessions and issues newly branded sessions', async () => {
  const env={SESSION_SECRET:'compatibility-test-secret-at-least-32-characters'};
  const legacy=await new SignJWT({scope:'speaking:feedback'}).setProtectedHeader({alg:'HS256'}).setSubject('user@example.com').setIssuer(LEGACY_ISSUER).setAudience(LEGACY_AUDIENCE).setExpirationTime('1h').sign(new TextEncoder().encode(env.SESSION_SECRET));
  for(const token of [legacy,await issueSession('user@example.com',env)]){
    const identity=await verifySession(new Request('https://example.com',{headers:{Authorization:`Bearer ${token}`}}),env);
    assert.equal(identity.sub,'user@example.com');
  }
});
test('existing browser learning data remains readable after rebranding',()=>{
  const previous=globalThis.localStorage;
  globalThis.localStorage={getItem:key=>key===`${LEGACY_PROGRESS_PREFIX}episode`?' {"unit":3,"ratings":{"word":true}}':null};
  try { assert.equal(new ProgressStore('episode').load().unit,3); }
  finally { globalThis.localStorage=previous; }
});
