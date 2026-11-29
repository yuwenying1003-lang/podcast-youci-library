import { validateFeedbackInput } from './core.js';
export function validateBatch(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 3) throw new Error('每次检查需要 1–3 个场景。');
  const types = new Set();
  const clean = value.map(item => {
    if (!['daily','social','work'].includes(item?.type) || types.has(item.type)) throw new Error('场景无效或重复。');
    types.add(item.type);
    return { type:item.type, ...validateFeedbackInput(item) };
  });
  if (new Set(clean.map(item => item.target_pattern)).size !== 1) throw new Error('一次只能检查同一句型。');
  return clean;
}
export async function checkBatch(items, check) {
  return Promise.all(items.map(async item => {
    try { return { type:item.type, feedback:await check(item) }; }
    catch (error) { return { type:item.type, error:error.message || '检查失败，请稍后重试。' }; }
  }));
}
