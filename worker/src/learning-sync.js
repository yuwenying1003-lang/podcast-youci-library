import { LEGACY_PROGRESS_PREFIX } from '../../app/services/legacy-identifiers.js';
import { verifySession, subjectHash } from './auth.js';

export function validateSnapshot(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid learning snapshot');
  const entries = Object.entries(value);
  if (entries.length > 300) throw new Error('Too many courses');
  for (const [key, item] of entries) {
    if (!new RegExp(`^${LEGACY_PROGRESS_PREFIX}[A-Za-z0-9_-]{1,128}$`).test(key) && key !== 'podlingora-learning-collection-v1') throw new Error('Invalid learning key');
    if (typeof item !== 'string') throw new Error('Invalid learning value');
    const parsed = JSON.parse(item);
    if (!parsed || typeof parsed !== 'object' || (key === 'podlingora-learning-collection-v1' ? !Array.isArray(parsed) : Array.isArray(parsed))) throw new Error('Invalid learning data');
  }
  if (new TextEncoder().encode(JSON.stringify(value)).length > 1500000) throw new Error('Learning data exceeds sync limit');
  return value;
}

export async function learningSync(request, env, cors) {
  const reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers:{ ...cors, 'Content-Type':'application/json', 'Cache-Control':'no-store' } });
  let hash;
  try { hash = await subjectHash((await verifySession(request, env)).sub); }
  catch { return reply({ error:'登录已过期，请重新登录同步。' },401); }
  if (request.method === 'GET') {
    const row = await env.DB.prepare('SELECT revision, payload, updated_at FROM learning_sync WHERE subject_hash = ?').bind(hash).first();
    return reply(row ? { revision:row.revision, snapshot:JSON.parse(row.payload), updatedAt:row.updated_at } : { revision:0, snapshot:{} });
  }
  if (request.method !== 'POST') return reply({ error:'Method not allowed' },405);
  try {
    if (Number(request.headers.get('Content-Length')) > 1600000) return reply({ error:'Learning data exceeds sync limit' },413);
    // Bound streamed bodies as well as Content-Length.
    const reader = request.body?.getReader();
    if (!reader) return reply({ error:'Missing body' },400);
    const chunks = []; let size = 0;
    while (true) {
      const { value, done } = await reader.read(); if (done) break;
      size += value.length;
      if (size > 1600000) { await reader.cancel(); return reply({ error:'Learning data exceeds sync limit' },413); }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size); let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk,offset); offset += chunk.length; }
    const body = JSON.parse(new TextDecoder().decode(bytes));
    if (!Number.isSafeInteger(body.revision) || body.revision < 0) throw new Error('Invalid revision');
    const payload = JSON.stringify(validateSnapshot(body.snapshot));
    const now = new Date().toISOString();
    const row = body.revision === 0
      ? await env.DB.prepare('INSERT INTO learning_sync (subject_hash, revision, payload, updated_at) VALUES (?, 1, ?, ?) ON CONFLICT(subject_hash) DO NOTHING RETURNING revision').bind(hash,payload,now).first()
      : await env.DB.prepare('UPDATE learning_sync SET payload = ?, updated_at = ?, revision = revision + 1 WHERE subject_hash = ? AND revision = ? RETURNING revision').bind(payload,now,hash,body.revision).first();
    if (!row) return reply({ error:'其他设备已更新，请先处理版本冲突。' },409);
    return reply({ revision:row.revision, updatedAt:now });
  } catch { return reply({ error:'学习数据格式或大小不符合要求，本地记录仍保留。' },400); }
}
