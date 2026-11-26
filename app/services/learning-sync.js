import { LEGACY_PROGRESS_PREFIX } from './legacy-identifiers.js';
const COLLECTION = 'podlingora-learning-collection-v1';
const PREFIX = LEGACY_PROGRESS_PREFIX;
const META = 'podlingora-cloud-sync-v1';
const equal = (a,b) => JSON.stringify(Object.entries(a || {}).sort()) === JSON.stringify(Object.entries(b || {}).sort());
export function snapshot(storage) {
  const result = {};
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key === COLLECTION || key.startsWith(PREFIX)) result[key] = storage.getItem(key);
  }
  return result;
}

export function mountLearningSync(auth, onApply) {
  const box = document.createElement('section'); box.className = 'card';
  box.innerHTML = '<div class="section-header"><h3>云同步</h3></div><p class="muted help">同一账号同步收藏、造句、笔记和学习进度。离线修改保存在本机。</p><div class="buttons"><button type="button" class="primary" data-action="login">登录并同步</button><button type="button" class="outline" data-action="sync">立即同步</button><button type="button" class="outline" data-action="backup">下载本机备份</button></div><p role="status" aria-live="polite"></p><div class="buttons" data-conflict hidden><button type="button" class="outline" data-action="remote">使用云端版本</button><button type="button" class="outline" data-action="local">使用本机版本</button></div>';
  document.querySelector('.settings').before(box);
  const status = box.querySelector('[role=status]'), conflict = box.querySelector('[data-conflict]');
  let busy = false, blocked = false;
  const say = text => { status.textContent = text; };
  function account() {
    try { return JSON.parse(atob(auth.token().split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).sub; } catch { return ''; }
  }
  function metadata() { try { return JSON.parse(localStorage.getItem(META) || 'null'); } catch { return null; } }
  function remember(owner, revision, base) { localStorage.setItem(META,JSON.stringify({ owner, revision, base })); }
  function backup() {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(snapshot(localStorage),null,2)],{type:'application/json'}));
    link.download = `podlingora-backup-${Date.now()}.json`; link.click();
    setTimeout(() => URL.revokeObjectURL(link.href),1000);
  }
  async function call(method, body, token) {
    const response = await fetch(`${auth.baseUrl}/v1/learning`, { method, headers:{ Authorization:`Bearer ${token}`, 'Content-Type':'application/json' }, ...(body ? {body:JSON.stringify(body)} : {}), signal:AbortSignal.timeout(15000) });
    const data = await response.json();
    if (!response.ok) { const error = new Error(data.error || `同步失败 (${response.status})`); error.status = response.status; throw error; }
    return data;
  }
  function showConflict() {
    blocked = true; conflict.hidden = false;
    say('本机与云端存在不同记录，尚未覆盖。先下载备份，再选择要保留的整份版本。');
  }
  async function sync(choice) {
    if (busy || (blocked && !choice)) return;
    if (document.querySelector('#chunkArea [aria-busy="true"]')) return;
    if (!auth.signedIn()) { say('尚未登录：当前记录仅保存在本机。'); return; }
    if (!navigator.onLine) { say('离线：记录已保存在本机，联网后继续同步。'); return; }
    busy = true;
    const owner = account(), token = auth.token(), before = snapshot(localStorage), meta = metadata();
    say('正在同步…');
    try {
      const remote = await call('GET',null,token);
      if (auth.token() !== token || !equal(before,snapshot(localStorage))) { say('本机有新修改，稍后继续同步。'); return; }
      if (meta && meta.owner !== owner && !choice) { showConflict(); return; }
      const known = meta?.owner === owner;
      const changed = known ? !equal(before,meta.base) : Object.keys(before).length > 0;
      if (choice === 'remote' || (!changed && remote.revision > 0) || equal(before,remote.snapshot)) {
        if (!equal(before,remote.snapshot)) {
          if (document.activeElement?.matches('input,textarea,select') && !choice) { say('云端有更新，结束编辑后同步。'); return; }
          // Persist a recovery copy before replacing any local data.
          localStorage.setItem('podlingora-before-cloud-restore',JSON.stringify({ at:Date.now(), snapshot:before }));
          for (const key of Object.keys(before)) localStorage.removeItem(key);
          for (const [key,value] of Object.entries(remote.snapshot)) {
            if (key === COLLECTION || key.startsWith(PREFIX)) localStorage.setItem(key,value);
          }
          remember(owner,remote.revision,remote.snapshot);
          onApply();
        } else remember(owner,remote.revision,before);
      } else {
        if (!choice && remote.revision > 0 && (!known || remote.revision !== meta.revision)) { showConflict(); return; }
        if (choice === 'local') {
          localStorage.setItem('podlingora-before-cloud-overwrite',JSON.stringify(remote));
        }
        const saved = await call('POST',{ revision:remote.revision, snapshot:before },token);
        if (auth.token() !== token) return;
        remember(owner,saved.revision,before);
      }
      blocked = false; conflict.hidden = true;
      say(`已同步 · ${new Date().toLocaleTimeString()}。请在其他设备使用同一登录账号。`);
    } catch (error) {
      if (error.status === 409) showConflict();
      else { say(`${error.message || '网络连接失败'}；本机记录仍保留。`); if (error.status === 401) auth.signOut(); }
    } finally { busy = false; }
  }
  box.querySelector('[data-action=login]').onclick = async () => {
    try { await auth.signIn(); blocked = false; await sync(); } catch (error) { say(error.message); }
  };
  box.querySelector('[data-action=sync]').onclick = () => { blocked = false; sync(); };
  box.querySelector('[data-action=backup]').onclick = backup;
  for (const choice of ['remote','local']) box.querySelector(`[data-action=${choice}]`).onclick = () => {
    if (confirm(choice === 'remote' ? '用云端整份记录替换本机？旧记录会保留本地恢复副本。' : '用本机整份记录替换云端？其他设备独有的内容不会合并，请先下载备份。')) sync(choice);
  };
  window.addEventListener('online',() => sync());
  window.addEventListener('focus',() => sync());
  setInterval(() => { if (!document.hidden) sync(); },15000);
  sync();
}
