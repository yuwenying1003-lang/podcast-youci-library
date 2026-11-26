import { LEGACY_PROGRESS_PREFIX } from './legacy-identifiers.js';
export class ProgressStore {
  constructor(podcastId) { this.key = `${LEGACY_PROGRESS_PREFIX}${podcastId}`; }
  load() { try { return JSON.parse(localStorage.getItem(this.key) || '{}'); } catch { return {}; } }
  save(value) { localStorage.setItem(this.key, JSON.stringify(value)); }
}
