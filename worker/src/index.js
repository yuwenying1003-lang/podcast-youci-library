import { LEGACY_SESSION_EVENT } from '../../app/services/legacy-identifiers.js';
import { allowedOrigins, buildPrompt, corsHeaders, feedbackSchema, isAllowedOrigin, validateFeedbackInput, validateGeminiFeedback } from './core.js';
import { issueSession, subjectHash, verifyAccess, verifySession } from './auth.js';
import { learningSync } from './learning-sync.js';
import { validateBatch, checkBatch } from './feedback-batch.js';

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
});

function sessionPage(token, allowedOrigin, state) {
  const safeToken = JSON.stringify(token).replace(/</g, '\\u003c');
  const safeOrigin = JSON.stringify(allowedOrigin).replace(/</g, '\\u003c');
  const safeState = JSON.stringify(state).replace(/</g, '\\u003c');
  return new Response(`<!doctype html><meta charset="utf-8"><title>Podlingora Login</title>
<style>body{font:16px system-ui;padding:2rem;color:#183326}p{max-width:35rem}</style>
<h1>AI Feedback 登录成功</h1><p>正在把安全会话交给学习页面，此窗口可以自动关闭。</p>
<script>if(window.opener){window.opener.postMessage({type:${JSON.stringify(LEGACY_SESSION_EVENT)},token:${safeToken},state:${safeState}},${safeOrigin});setTimeout(()=>window.close(),400)}<\/script>`, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
  });
}

async function useDailyQuota(db, hash, limit) {
  const date = new Date().toISOString().slice(0, 10);
  const result = await db.prepare(`INSERT INTO daily_usage (subject_hash, usage_date, request_count)
    VALUES (?, ?, 1)
    ON CONFLICT(subject_hash, usage_date) DO UPDATE SET request_count = request_count + 1
    WHERE request_count < ? RETURNING request_count`).bind(hash, date, limit).first();
  return result ? { allowed: true, remaining: Math.max(0, limit - result.request_count) } : { allowed: false, remaining: 0 };
}

export async function callGemini(input, env, fetcher = fetch, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), timeoutMs = 8000) {
  if (!env.GEMINI_API_KEY) throw new Error('Gemini API Key 尚未配置。');
  const models = [...new Set([
    env.GEMINI_MODEL || 'gemini-3.8-flash',
    env.GEMINI_FALLBACK_MODEL || 'gemini-3.5-flash-lite',
  ].filter(Boolean))];
  const request = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: buildPrompt(input) }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 900, responseMimeType: 'application/json', responseJsonSchema: feedbackSchema() },
    }),
  };
  let successfulData; let response; let model = models[0]; let lastTransportError;
  for (const candidate of models) {
    model = candidate;
    {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        response = await fetcher(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { ...request, signal: controller.signal });
        if (response.ok) successfulData = await response.json();
        lastTransportError = undefined;
      } catch (error) {
        lastTransportError = error;
        response = undefined;
      } finally { clearTimeout(timer); }
      if (response && response.status !== 503 && response.status !== 408 && response.status < 500) break;

    }
    if (response && response.status !== 503 && response.status !== 408 && response.status < 500) break;
    console.warn('gemini_model_fallback', JSON.stringify({ timestamp: new Date().toISOString(), model, status: response?.status || null, category: lastTransportError?.name === 'AbortError' ? 'api_timeout' : response ? 'api_unavailable' : 'api_network_error' }));
  }
  if (!response) throw new Error('Gemini 暂时无法连接，请稍后重试。');
  if (!response.ok) {
    const detail = await response.text();
    console.warn('gemini_feedback_upstream_failure', JSON.stringify({ timestamp: new Date().toISOString(), model, status: response.status, category: response.status === 503 ? 'api_unavailable' : response.status === 429 ? 'api_quota_or_rate_limit' : response.status === 401 || response.status === 403 ? 'api_configuration_or_key' : 'upstream_error' }));
    if (response.status === 429) throw new Error('Gemini 免费额度暂时用完，请稍后或明天再试。');
    if (response.status === 503) throw new Error('Gemini 当前繁忙，主模型和备用模型均不可用，请稍后再试。');
    throw new Error(`Gemini 请求失败 (${response.status}${detail.includes('API_KEY') ? ', key configuration' : ''})。`);
  }
  const data = successfulData;
  const text = data?.candidates?.[0]?.content?.parts?.map(part => part.text || '').join('');
  if (!text) throw new Error('Gemini 没有返回可用评价。');
  return validateGeminiFeedback(JSON.parse(text));
}

async function refundDailyQuota(db, hash) {
  const date = new Date().toISOString().slice(0, 10);
  await db.prepare('UPDATE daily_usage SET request_count = MAX(0, request_count - 1) WHERE subject_hash = ? AND usage_date = ?').bind(hash, date).run();
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const cors = corsHeaders(origin, env);
    if (request.method === 'OPTIONS') return isAllowedOrigin(origin, env) ? new Response(null, { status: 204, headers: cors }) : json({ error: 'Origin not allowed.' }, 403);
    if (url.pathname === '/health' && request.method === 'GET') return json({ ok: true, model: env.GEMINI_MODEL, auth: 'cloudflare-access-session' });
    if (url.pathname === '/session' && request.method === 'GET') {
      try {
        const requestedOrigin = url.searchParams.get('origin') || allowedOrigins(env)[0];
        if (!isAllowedOrigin(requestedOrigin, env)) return json({ error: 'Origin not allowed.' }, 403);
        const state = url.searchParams.get('state') || '';
        // Keep the deployed production client working during its cache/Pages rollout.
        if (state && !/^[a-f0-9]{32}$/.test(state)) return json({ error: 'Invalid login state.' }, 400);
        const identity = await verifyAccess(request, env);
        const token = await issueSession(String(identity.email || identity.sub), env);
        return sessionPage(token, requestedOrigin, state);
      } catch { return json({ error: 'Cloudflare Access authentication required.' }, 401); }
    }
    if (url.pathname === '/v1/learning') {
      if (!isAllowedOrigin(origin, env)) return json({ error:'Origin not allowed.' },403);
      return learningSync(request, env, cors);
    }
    if (url.pathname !== '/v1/feedback' || request.method !== 'POST') return json({ error: 'Not found.' }, 404, cors);
    if (!isAllowedOrigin(origin, env)) return json({ error: 'Origin not allowed.' }, 403);
    try {
      const identity = await verifySession(request, env);
      const hash = await subjectHash(identity.sub);
      const rate = await env.AI_RATE_LIMITER.limit({ key: hash });
      if (!rate.success) return json({ error: '请求过于频繁，请一分钟后再试。' }, 429, cors);
      const contentLength = Number(request.headers.get('Content-Length') || 0);
      if (contentLength > 30000) return json({ error: '请求内容过长。' }, 413, cors);
      const body = await request.json();
      const batch = body?.items !== undefined;
      const input = batch ? validateBatch(body.items) : validateFeedbackInput(body);
      const limit = Math.max(1, Math.min(100, Number(env.DAILY_LIMIT) || 20));
      const quota = await useDailyQuota(env.DB, hash, limit);
      if (!quota.allowed) return json({ error: `今日免费额度 ${limit} 次已用完，请明天再试。`, remaining: 0 }, 429, cors);
      if (batch) {
        const results = await checkBatch(input, item => callGemini(item, env));
        const refunded = results.every(result => !result.feedback);
        if (refunded) await refundDailyQuota(env.DB, hash);
        return json({results, charged:!refunded, remaining:quota.remaining + (refunded ? 1 : 0)},200,cors);
      }
      let feedback;
      try { feedback = await callGemini(input, env); }
      catch (error) { await refundDailyQuota(env.DB, hash); throw error; }
      return json({ ...feedback, remaining: quota.remaining }, 200, cors);
    } catch (error) {
      const authError = /登录|会话|JWT|JWS|signature|token/i.test(error.message);
      return json({ error: error.message || 'AI Feedback 暂时不可用。' }, authError ? 401 : 400, cors);
    }
  },
};
