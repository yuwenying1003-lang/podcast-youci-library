import { mountSubtitles } from './services/subtitles.js';
import { mountNotebook } from './services/notebook.js';
import { LEGACY_VOICE_KEY, LEGACY_RATE_KEY } from './services/legacy-identifiers.js';
import { practiceState, filledScenarios } from './services/chunk-practice.js?v=1';
import { AudioClient } from './services/audio-client.js?v=mobile-audio-2';
import { loadCourse } from './services/course-loader.js';
import { ProgressStore } from './services/progress.js';
import { TtsService } from './services/tts.js?v=recorded-tts-6';
import { SpeakingFeedbackClient } from './services/speaking-feedback.js?v=fast-check-3';
import { validPodcastId } from './services/protocol.js';
import { AI_API_URL } from './config.js';
import { mountLearningSync } from './services/learning-sync.js?v=2';

const $ = id => document.getElementById(id);
const SVG_NS = 'http://www.w3.org/2000/svg';
const COLLECTION_KEY = 'podlingora-learning-collection-v1';
const ICONS = {
  volume2: [['path', { d: 'M11 5 6 9H2v6h4l5 4V5Z' }], ['path', { d: 'M15.5 8.5a5 5 0 0 1 0 7' }], ['path', { d: 'M18 6a8.5 8.5 0 0 1 0 12' }]],
  audioLines: [['path', { d: 'M2 10v3' }], ['path', { d: 'M6 6v11' }], ['path', { d: 'M10 3v18' }], ['path', { d: 'M14 8v7' }], ['path', { d: 'M18 5v13' }], ['path', { d: 'M22 10v3' }]],
  lightbulb: [['path', { d: 'M9 18h6' }], ['path', { d: 'M10 22h4' }], ['path', { d: 'M8.5 14.5A6 6 0 1 1 15.5 14.5C14.5 15.3 14.2 16 14 17h-4c-.2-1-.5-1.7-1.5-2.5Z' }]],
  star: [['path', { d: 'm12 2.7 2.85 5.78 6.38.93-4.62 4.5 1.09 6.35L12 17.97 6.3 20.96l1.09-6.35-4.62-4.5 6.38-.93L12 2.7Z' }]],
  headphones: [['path', { d: 'M4 14v-2a8 8 0 0 1 16 0v2' }], ['path', { d: 'M18 19h-1a2 2 0 0 1-2-2v-3h5v3a2 2 0 0 1-2 2Z' }], ['path', { d: 'M6 19H5a2 2 0 0 1-2-2v-3h5v3a2 2 0 0 1-2 2Z' }]],
};

const params = new URLSearchParams(location.search);
const podcastId = params.get('podcastId') || params.get('episode') || '';
const audio = validPodcastId(podcastId) ? new AudioClient(podcastId) : null;
const progressStore = validPodcastId(podcastId) ? new ProgressStore(podcastId) : null;
const tts = new TtsService();
const feedbackClient = new SpeakingFeedbackClient(AI_API_URL);
let course;
let notebook;
let subtitles;
let unit = 0;
let tab = 'words';
let difficulty = 'All';
let query = '';
let selectedChunk = 0;
let words = [];
let phrases = [];
let chunks = [];
let controller;
let progress = progressStore?.load() || {};
let collection = loadCollection();
const openMemory = new Set();
const scrollPositions = {};

function node(tag, className = '', text = '') {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== '') element.textContent = text;
  return element;
}

function icon(name) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.classList.add('icon', `icon-${name}`);
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const [tag, attributes] of ICONS[name]) {
    const child = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attributes)) child.setAttribute(key, value);
    svg.append(child);
  }
  return svg;
}

function button(label, className, handler) {
  const element = node('button', className, label);
  element.type = 'button';
  if (handler) element.addEventListener('click', handler);
  return element;
}

function iconButton(name, label, handler, className = 'icon-btn') {
  const element = button('', className, handler);
  element.append(icon(name));
  element.title = label;
  element.setAttribute('aria-label', label);
  return element;
}

function toast(message) {
  const element = $('toast');
  element.textContent = message;
  element.style.display = 'block';
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { element.style.display = 'none'; }, 3000);
}

const seconds = value => String(value).split(':').reduce((total, part) => total * 60 + Number(part), 0);
const normalize = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
const itemText = (kind, item) => kind === 'words' ? item.word : kind === 'phrases' ? item.text : item.text;
const itemMeaning = item => item.cn || item.definition || '';
const lesson = () => (progress.lessons ??= {}, progress.lessons[unit] ??= {});
const save = () => { progress.unit = unit; progress.ui = { tab, difficulty }; progressStore?.save(progress); };

function loadCollection() {
  try {
    const parsed = JSON.parse(localStorage.getItem(COLLECTION_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

function saveCollection() {
  try { localStorage.setItem(COLLECTION_KEY, JSON.stringify(collection)); }
  catch { toast('Collection could not be saved in this browser.'); }
}

function stableId(kind, item) { return `${podcastId}:${kind}:${normalize(itemText(kind, item))}`; }
function isSaved(kind, item) { return collection.some(entry => entry.id === stableId(kind, item)); }

function toggleSaved(kind, item, trigger) {
  const id = stableId(kind, item);
  const existing = collection.findIndex(entry => entry.id === id);
  if (existing >= 0) collection.splice(existing, 1);
  else collection.unshift({ id, podcastId, episodeTitle: course.meta.title, unit, unitTitle: course.units[unit].title, kind, text: itemText(kind, item), meaning: itemMeaning(item), savedAt: new Date().toISOString() });
  saveCollection();
  const saved = existing < 0;
  trigger?.setAttribute('aria-pressed', String(saved));
  trigger?.setAttribute('aria-label', saved ? 'Remove from My Learning Collection' : 'Save to My Learning Collection');
  trigger?.setAttribute('title', saved ? 'Remove from My Learning Collection' : 'Save to My Learning Collection');
  renderCollection();
  toast(saved ? 'Saved to My Learning Collection.' : 'Removed from My Learning Collection.');
}

function bookmarkButton(kind, item) {
  const saved = isSaved(kind, item);
  const result = iconButton('star', saved ? 'Remove from My Learning Collection' : 'Save to My Learning Collection', event => toggleSaved(kind, item, event.currentTarget), 'icon-btn star');
  result.setAttribute('aria-pressed', String(saved));
  result.dataset.bookmarkId = stableId(kind, item);
  return result;
}

async function speak(text, trigger) {
  trigger?.classList.add('is-speaking');
  trigger?.setAttribute('aria-busy', 'true');
  try {
    $('voiceStatus').textContent = `Speaking: ${text}`;
    await tts.speak(text, $('voiceSelect').value, Number($('ttsRate').value));
    $('voiceStatus').textContent = 'Ready.';
  } catch (error) {
    if (error.message !== 'Speech was stopped.') { $('voiceStatus').textContent = error.message; toast(error.message); }
  } finally {
    trigger?.classList.remove('is-speaking');
    trigger?.removeAttribute('aria-busy');
  }
}

function speechButton(text, sentence = false, label) {
  return iconButton(sentence ? 'audioLines' : 'volume2', label || `Pronounce ${text}`, event => speak(text, event.currentTarget), 'icon-btn speech-btn');
}

function verifiedClip(item) {
  const clip = item?.clip;
  if (!clip || clip.verified !== true || typeof clip.quote !== 'string' || !clip.quote.trim()) return null;
  const start = seconds(clip.start), end = seconds(clip.end);
  return Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start && end - start <= 90 ? { start, end, verified: true } : null;
}

async function command(action, payload = {}) {
  if (!audio) { $('audioStatus').textContent = 'Open this page from a supported ListenLeap episode.'; return null; }
  try {
    const state = await audio.send(action, payload);
    $('audioStatus').textContent = state.message || 'Audio command completed.';
    return state;
  } catch (error) { $('audioStatus').textContent = error.message; toast(error.message); return null; }
}

function originalButton(item) {
  const clip = verifiedClip(item);
  if (!clip) return null;
  return iconButton('headphones', 'Play verified original podcast segment', () => command('AUDIO_PLAY_RANGE', clip));
}

function selectItems() {
  const current = course.units[unit];
  const start = seconds(current.start), end = seconds(current.end);
  words = course.vocab.filter(item => item.unit === unit || (item.unit === undefined && seconds(item.time) >= start && seconds(item.time) < end));
  phrases = course.expressions.filter(item => item.unit === unit || (seconds(item.time) >= start && seconds(item.time) < end));
  chunks = course.patterns[unit] || [];
}

function wordLevel(item) { return item.difficulty || item.level || 'Useful'; }

function collocations(item) {
  if (Array.isArray(item.collocations) && item.collocations.length) return item.collocations.slice(0, 3).map(value => {
    if (Array.isArray(value)) return value;
    if (value && typeof value === 'object') return [value.text, value.meaning_zh || (value.source_kind === 'original' ? '原文搭配' : '教学搭配')];
    return [value, '教学搭配'];
  });
  const fromTip = String(item.tip || '').match(/(?:collocations?|combinations?|partners?|objects?|patterns?):\s*([^.!]+)/i)?.[1];
  if (fromTip) return fromTip.split(/,|\band\b/i).map(value => value.trim()).filter(Boolean).slice(0, 3).map(value => [value, '教学搭配']);
  const example = String(item.example || '');
  const match = example.match(new RegExp(`(?:\\b\\w+\\b\\s+){0,2}\\b${String(item.word).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b(?:\\s+\\b\\w+\\b){0,2}`, 'i'));
  return match ? [[match[0], '来自教学例句']] : [];
}

function memoryType(item) {
  if (item.mnemonic_type) return item.mnemonic_type;
  return /prefix|suffix|root|comes? from|word family|\b[a-z]+\s*[→↔+]\s*[a-z]+/i.test(item.tip || '') ? 'word-family / morphology' : 'context + collocation';
}

function buildWord(item, index) {
  const wrap = node('article', 'entry');
  const row = node('div', 'entry-row');
  const main = node('div', 'entry-main');
  main.append(node('div', 'entry-title', item.word), node('div', 'entry-desc', `${item.cn || ''}${item.ipa ? ` · ${item.ipa}` : ''}`));
  const actions = node('div', 'entry-actions');
  actions.append(speechButton(item.word, false, `Pronounce ${item.word}`));
  const memoryId = `${unit}:word:${index}`;
  const expanded = openMemory.has(memoryId);
  const tipButton = iconButton('lightbulb', expanded ? `Hide memory coach for ${item.word}` : `Show memory coach for ${item.word}`, null, `small-btn${expanded ? ' active' : ''}`);
  tipButton.setAttribute('aria-expanded', String(expanded));
  const panel = node('div', 'memory-coach');
  panel.hidden = !expanded;
  tipButton.onclick = () => {
    const top = $('list').scrollTop;
    const willOpen = panel.hidden;
    panel.hidden = !willOpen;
    tipButton.classList.toggle('active', willOpen);
    tipButton.setAttribute('aria-expanded', String(willOpen));
    tipButton.setAttribute('aria-label', willOpen ? `Hide memory coach for ${item.word}` : `Show memory coach for ${item.word}`);
    openMemory[willOpen ? 'add' : 'delete'](memoryId);
    $('list').scrollTop = top;
  };
  actions.append(tipButton, bookmarkButton('words', item));
  row.append(main, actions);
  wrap.append(row);

  panel.append(node('div', 'section-label', 'NATURAL COLLOCATIONS'));
  const itemCollocations = collocations(item);
  if (itemCollocations.length) for (const [phrase, gloss] of itemCollocations) { const line = node('div', 'collocation'); const strong = node('b', '', phrase); line.append(strong, node('span', 'muted', ` — ${gloss || '教学搭配'}`)); panel.append(line); }
  else panel.append(node('p', 'muted', 'No verified collocation has been added yet.'));
  panel.append(node('div', 'rule'), node('div', 'section-label', 'MEMORY TRICK'));
  panel.append(node('p', '', item.memory_trick || item.tip || `Focus on the spelling and sound of “${item.word}”.`));
  const anchor = itemCollocations[0]?.[0] || item.example || item.word;
  panel.append(node('div', 'section-label', 'MEMORY HOOK'), node('p', '', item.memory_hook || `${item.word}: ${String(anchor).split(/\s+/).slice(0, 10).join(' ')}`));
  const mentalImage = item.mental_image_zh || item.mental_image;
  if (mentalImage) panel.append(node('div', 'section-label', 'MENTAL IMAGE'), node('p', '', mentalImage));
  panel.append(node('div', 'section-label', 'MNEMONIC TYPE'), node('p', 'origin', memoryType(item)));
  if (item.source_excerpt) {
    panel.append(node('div', 'rule'), node('div', 'section-label', `ORIGINAL PODCAST · PAGE ${item.source_page}`), node('p', '', item.source_excerpt));
  }
  panel.append(node('div', 'rule'), node('div', 'section-label', ['transcript', 'verified_transcript'].includes(item.example_source) ? 'EXAMPLE · PODCAST ORIGINAL' : 'EXAMPLE · TEACHING SENTENCE'));
  const example = node('div', 'example-row');
  const text = node('p', '', item.example || '');
  if (item.example_cn) text.append(node('span', 'muted', ` · ${item.example_cn}`));
  example.append(text, speechButton(item.example || item.word, true, `Read example sentence for ${item.word}`));
  const original = originalButton(item); if (original) example.append(original);
  panel.append(example);
  wrap.append(panel);
  const tail = node('div', 'entry-row');
  const rating = progress.ratings?.[item.word];
  const learned = button(rating === true ? '✓ Learned' : 'Mark as learned', 'learn', () => {
    const next = progress.ratings?.[item.word] === true ? undefined : true;
    (progress.ratings ??= {})[item.word] = next;
    learned.textContent = next ? '✓ Learned' : 'Mark as learned';
    learned.setAttribute('aria-pressed', String(next === true));
    save(); toast(next ? 'Marked as learned.' : 'Learned mark removed.');
  });
  learned.setAttribute('aria-pressed', String(rating === true));
  tail.append(learned, node('span', 'level', wordLevel(item)));
  wrap.append(tail);
  return wrap;
}

function buildPhrase(item) {
  const wrap = node('article', 'entry');
  const row = node('div', 'entry-row');
  const main = node('div', 'entry-main');
  main.append(node('div', 'entry-title', item.text), node('div', 'entry-desc', item.cn || item.definition || ''));
  const actions = node('div', 'entry-actions');
  actions.append(speechButton(item.text, false, `Pronounce expression: ${item.text}`), bookmarkButton('phrases', item));
  row.append(main, actions); wrap.append(row);
  if (item.example) {
    const example = node('div', 'example-row');
    const exampleText = node('p', '', item.example);
    if (item.example_cn) exampleText.append(node('span', 'muted', ` · ${item.example_cn}`));
    example.append(exampleText, speechButton(item.example, true, `Read expression example: ${item.example}`));
    const original = originalButton(item); if (original) example.append(original);
    wrap.append(example, node('div', 'origin', ['transcript', 'verified_transcript'].includes(item.example_source) ? 'Podcast original' : 'Teaching example'));
  }
  if (item.source_excerpt && !['transcript', 'verified_transcript'].includes(item.example_source)) wrap.append(node('div', 'origin', `Original Podcast · Page ${item.source_page}: ${item.source_excerpt}`));
  return wrap;
}

function renderCollection() {
  const destination = $('collectionList');
  const top = destination.scrollTop;
  destination.replaceChildren();
  $('collectionCount').textContent = `${collection.length} saved`;
  if (!collection.length) destination.append(node('p', 'muted', '点击 ☆ 收藏单词、短语或语块。'));
  for (const entry of collection) {
    const row = node('div', 'collection-item');
    const text = node('div', 'entry-main');
    text.append(node('div', 'entry-title', entry.text), node('div', 'entry-desc', `${entry.meaning || ''} · ${entry.episodeTitle || entry.podcastId} · Unit ${Number(entry.unit) + 1}`));
    const controls = node('div', 'entry-actions');
    const remove = button('×', 'icon-btn', () => {
      collection = collection.filter(item => item.id !== entry.id);
      saveCollection();
      document.querySelectorAll('[data-bookmark-id]').forEach(control => {
        if (control.dataset.bookmarkId !== entry.id) return;
        control.setAttribute('aria-pressed','false');
        control.setAttribute('aria-label','Save to My Learning Collection');
        control.title = 'Save to My Learning Collection';
      });
      renderCollection();
      toast('已从收藏中移除');
    });
    remove.setAttribute('aria-label', `移除收藏：${entry.text}`);
    remove.title = `移除收藏：${entry.text}`;
    remove.style.fontSize = '24px';
    controls.append(speechButton(entry.text, false, `Pronounce saved item: ${entry.text}`), remove);
    row.append(text, controls);
    destination.append(row);
  }
  destination.scrollTop = top;
}

function showFeedback(destination, feedback) {
  destination.replaceChildren();
  destination.className = 'ai-feedback';
  const title = node('strong', '', ({ correct:'✓ 表达自然正确', needs_improvement:'△ 可以改进', incorrect:'× 需要修改' })[feedback.status] || 'AI Feedback');
  destination.append(title);
  for (const [label, value] of [['原因', feedback.brief_explanation_zh], ['修正', feedback.corrected_sentence], ['更自然的表达', feedback.natural_alternative]]) {
    if (!value) continue;
    const row = node('p'); const strong = node('b', '', `${label}：`); row.append(strong, document.createTextNode(value)); destination.append(row);
  }
  const audioTools = node('div', 'buttons');
  if (feedback.corrected_sentence) audioTools.append(speechButton(feedback.corrected_sentence, true, 'Read corrected sentence'));
  if (feedback.natural_alternative) audioTools.append(speechButton(feedback.natural_alternative, true, 'Read natural alternative'));
  destination.append(audioTools);
}

function renderChunks() {
  const area = $('chunkArea');
  const oldScroll = area.querySelector('.chunk-scroll')?.scrollTop || 0;
  area.replaceChildren();
  const list = node('div', 'chunk-scroll');
  chunks.forEach((item, index) => {
    const option = button('', `chunk-option${selectedChunk === index ? ' selected' : ''}`, () => { selectedChunk = index; renderChunks(); });
    option.append(node('div', 'entry-title', item.text), node('div', 'entry-desc', item.cn || ''));
    option.setAttribute('aria-pressed', String(selectedChunk === index));
    list.append(option);
  });
  area.append(list); list.scrollTop = oldScroll;
  const item = chunks[selectedChunk];
  if (!item) { area.append(node('p', 'muted', 'No speaking chunks in this unit.')); return; }
  const detail = node('div', 'detail');
  const head = node('div', 'entry-row');
  const name = node('div', 'entry-main'); name.append(node('div', 'entry-title', item.text), node('div', 'entry-desc', item.cn || ''));
  const actions = node('div', 'entry-actions'); actions.append(speechButton(item.text, false, `Pronounce chunk: ${item.text}`), bookmarkButton('chunks', item));
  head.append(name, actions); detail.append(head);
  if (item.source_excerpt) {
    detail.append(node('div', 'section-label', `ORIGINAL PODCAST · PAGE ${item.source_page}`));
    detail.append(node('p', '', item.source_excerpt));
  }
  const scenarios = item.scenarios || [{ type:'daily', label:'Daily life', scene_zh:item.prompt || '', reference_answer:item.example }];
  const ownerUnit = unit, ownerChunk = selectedChunk;
  const state = practiceState((lesson().patterns || {})[ownerChunk], scenarios);
  const persist = () => {
    const target = ((progress.lessons ??= {})[ownerUnit] ??= {});
    (target.patterns ??= {})[ownerChunk] = state;
    progressStore?.save(progress);
  };
  const scenarioRow = node('div', 'scenario-row');
  const scenarioSelect = document.createElement('select'); scenarioSelect.setAttribute('aria-label', 'Choose a speaking situation');
  const label = scenario => ({daily:'日常生活',social:'朋友社交',work:'工作场景'})[scenario.type] || scenario.label;
  scenarios.forEach((scenario,index) => { const option = node('option','',label(scenario)); option.value = index; scenarioSelect.append(option); });
  scenarioSelect.value = String(state.scenario);
  const exampleToggle = button('Show example','outline'); exampleToggle.setAttribute('aria-expanded','false');
  scenarioRow.append(scenarioSelect,exampleToggle); detail.append(scenarioRow);
  const scene = node('p','muted'), reference = node('div','example-row'); reference.hidden = true;
  const input = document.createElement('input'); input.type = 'text'; input.maxLength = 500;
  input.placeholder = '为当前场景写一句英语（选填）'; input.setAttribute('aria-label','Your English sentence');
  const summary = node('p','muted');
  const result = node('div','ai-feedback'); result.hidden = true; result.setAttribute('role','status'); result.setAttribute('aria-live','polite');
  const controls = node('div','buttons');
  const updateSummary = () => {
    const count = filledScenarios(state,scenarios).length;
    summary.textContent = `已填写 ${count} / ${scenarios.length} 个场景 · 可任选场景，AI Check 检查所有已填句子`;
    scenarios.forEach((scenario,index) => { scenarioSelect.options[index].textContent = `${label(scenario)}${state.sentences[scenario.type]?.trim() ? ' · 已填写' : ''}`; });
  };
  const renderFeedback = () => {
    result.replaceChildren();
    for (const scenario of scenarios) {
      const saved = state.feedbackByScenario[scenario.type];
      if (!saved) continue;
      const card = node('section','');
      card.append(node('div','section-label',label(scenario)),node('p','',saved.sentence));
      if (saved.sentence !== String(state.sentences[scenario.type] || '').trim()) card.append(node('p','muted','句子已修改，以下是上次检查结果。'));
      if (saved.feedback) { const body = node('div',''); showFeedback(body,saved.feedback); card.append(body); }
      else card.append(node('p','',saved.error || '尚未检查成功。'));
      result.append(card);
    }
    result.hidden = !result.childElementCount;
  };
  const storeInput = () => { state.sentences[scenarios[state.scenario].type] = input.value; persist(); updateSummary(); };
  const refreshScenario = () => {
    const selected = scenarios[state.scenario];
    scene.textContent = selected.scene_zh || '';
    input.value = state.sentences[selected.type] || '';
    reference.hidden = true; exampleToggle.textContent = 'Show example'; exampleToggle.setAttribute('aria-expanded','false');
    reference.replaceChildren(node('p','',selected.reference_answer || item.example || ''),speechButton(selected.reference_answer || item.example || item.text,true,'Read reference example'));
    updateSummary();
  };
  scenarioSelect.onchange = () => { storeInput(); state.scenario = Number(scenarioSelect.value); refreshScenario(); persist(); };
  input.oninput = () => { storeInput(); renderFeedback(); };
  exampleToggle.onclick = () => { const expanded = reference.hidden; reference.hidden = !expanded; exampleToggle.textContent = expanded ? 'Hide example' : 'Show example'; exampleToggle.setAttribute('aria-expanded',String(expanded)); };
  const saveSentence = button('Save Sentence','outline',() => { input.value = input.value.trim(); storeInput(); toast(input.value ? '当前场景句子已保存。' : '当前场景已清空，其他场景句子仍保留。'); });
  const check = button('✓ AI Check','primary',async () => {
    storeInput();
    const submitted = filledScenarios(state,scenarios);
    if (!submitted.length) { toast('请至少填写一个场景的英语句子。'); input.focus(); return; }
    check.disabled = true; scenarioSelect.disabled = true; input.disabled = true; saveSentence.disabled = true;
    result.setAttribute('aria-busy','true');
    check.textContent = `Checking ${submitted.length} scenarios`;
    try {
      const batch = await feedbackClient.check({items:submitted.map(selected => ({type:selected.type,sentence:selected.sentence,target_pattern:item.text,scenario_zh:selected.scene_zh,reference_answer:selected.reference_answer}))});
      for (const selected of submitted) {
        const checkedAt = new Date().toISOString();
        const response = batch.results.find(result => result.type === selected.type);
        if (response?.feedback) {
          const feedback = response.feedback;
          state.feedbackByScenario[selected.type] = {sentence:selected.sentence,feedback,checkedAt};
          const target = ((progress.lessons ??= {})[ownerUnit] ??= {});
          const history = (target.speakingHistory ??= []);
          history.unshift({pattern:item.text,scenario:selected.type,sentence:selected.sentence,feedback,checkedAt});
          if (history.length > 50) history.length = 50;
        } else state.feedbackByScenario[selected.type] = {sentence:selected.sentence,error:response?.error || 'No feedback returned.',checkedAt};
      }
      $('aiAuthStatus').textContent = `今日剩余 ${batch.remaining} 次检查${batch.charged ? ' · 本次扣除 1 次' : ' · 整批失败，未扣额度'}`;
      persist(); renderFeedback();
    } catch (error) {
      for (const selected of submitted) state.feedbackByScenario[selected.type] = {sentence:selected.sentence,error:error.message,checkedAt:new Date().toISOString()};
      persist(); renderFeedback();
    } finally {
      result.removeAttribute('aria-busy'); check.disabled = false; scenarioSelect.disabled = false; input.disabled = false; saveSentence.disabled = false;
      check.textContent = '✓ AI Check';
    }
  });
  refreshScenario(); renderFeedback();
  detail.append(scene,reference,node('div','section-label','MAKE IT YOURS'),input,summary);

  controls.append(saveSentence, check); detail.append(controls, result); area.append(detail);
}

function renderBody() {
  const groups = { words, phrases, chunks };
  const labels = { words:'Vocabulary Preview', phrases:'Expressions & Collocations', chunks:'Reusable Speaking Patterns' };
  const help = { words:'词汇、上下文释义、自然搭配与可逆向助记。', phrases:'听懂整块表达，并区分教学例句与已验证原文。', chunks:'选择可迁移语块，保存造句并使用真实 AI Check。' };
  $('sectionHeading').textContent = labels[tab]; $('itemCount').textContent = `${groups[tab].length} items`; $('sectionHelp').textContent = help[tab];
  $('searchRow').hidden = tab === 'chunks'; $('difficulty').hidden = tab !== 'words'; $('list').hidden = tab === 'chunks'; $('chunkArea').hidden = tab !== 'chunks';
  document.querySelectorAll('#sectionTabs button').forEach(item => { item.classList.toggle('active', item.dataset.tab === tab); item.setAttribute('aria-selected', String(item.dataset.tab === tab)); });
  if (tab === 'chunks') { renderChunks(); return; }
  const filters = $('difficulty'); filters.replaceChildren();
  if (tab === 'words') for (const label of ['All','Essential','Useful','Advanced']) filters.append(button(label, label === difficulty ? 'active' : '', () => { difficulty = label; save(); renderBody(); }));
  $('search').value = query;
  const key = `${unit}:${tab}`; const destination = $('list'); const oldTop = scrollPositions[key] || destination.scrollTop || 0; destination.replaceChildren();
  const items = tab === 'words' ? words : phrases;
  items.forEach((item, index) => {
    const searchable = `${itemText(tab, item)} ${item.cn || ''} ${item.definition || ''}`.toLowerCase();
    if (query && !searchable.includes(query.toLowerCase())) return;
    if (tab === 'words' && difficulty !== 'All' && wordLevel(item) !== difficulty) return;
    destination.append(tab === 'words' ? buildWord(item, index) : buildPhrase(item));
  });
  if (!destination.childElementCount) destination.append(node('p', 'muted', 'No matching entries.'));
  destination.scrollTop = oldTop;
}

function renderHeader() {
  selectItems();
  const current = course.units[unit];
  $('podcastTitle').textContent = course.meta.title || 'Podlingora';
  $('unitNav').replaceChildren(...course.units.map((item, index) => {
    const control = button(`Unit ${index + 1}`, `${index === unit ? 'active ' : ''}${progress.lessons?.[index]?.done ? 'complete' : ''}`.trim(), () => { scrollPositions[`${unit}:${tab}`] = $('list').scrollTop; unit = index; selectedChunk = 0; query = ''; save(); render(); });
    control.title = item.title; control.setAttribute('aria-current', index === unit ? 'step' : 'false'); return control;
  }));
  requestAnimationFrame(() => $('unitNav').querySelector('[aria-current="step"]')?.scrollIntoView({ block:'nearest', inline:'center' }));
  $('unitRange').textContent = `Original audio · ${current.start}–${current.end}`; $('unitTitle').textContent = current.title; $('counts').textContent = `${words.length} / ${phrases.length} / ${chunks.length}`;
  const zh = current.recap_zh || ''; $('storyZh').textContent = zh; $('storyZh').hidden = !zh; $('storyEn').textContent = current.preview;
  $('clues').textContent = [...phrases.slice(0, 4).map(item => item.text), ...words.slice(0, 2).map(item => item.word)].join(' · ');
  const state = lesson(); $('ready').checked = Boolean(state.listened);
  const complete = Object.values(progress.lessons || {}).filter(value => value.done).length; const percent = course.units.length ? Math.round(complete / course.units.length * 100) : 0;
  $('progressSummary').textContent = `${complete} of ${course.units.length} units completed.`; $('progressFill').style.transform = `scaleX(${percent / 100})`; $('progressFill').parentElement.setAttribute('aria-valuenow', String(percent));
}

function render() { renderHeader(); renderBody(); renderCollection(); notebook?.refresh(); subtitles?.refresh(); }

function syncAiAuth(message = '') {
  const signedIn = feedbackClient.signedIn(); $('aiLogin').hidden = signedIn; $('aiLogout').hidden = !signedIn; $('aiAuthStatus').textContent = message || (signedIn ? 'AI Feedback ready.' : '尚未登录');
}

function loadVoices() {
  const voices = tts.voices(), selected = localStorage.getItem(LEGACY_VOICE_KEY) || '';
  $('voiceSelect').replaceChildren(...voices.map(voice => { const option = node('option', '', `${voice.name} · ${voice.lang}`); option.value = voice.name; return option; }));
  const preferred = voices.find(voice => voice.name === selected) || voices.find(voice => /^en-US$/i.test(voice.lang)) || voices.find(voice => /^en-GB$/i.test(voice.lang)) || voices[0];
  if (preferred) $('voiceSelect').value = preferred.name;
  $('voiceSelect').disabled = !voices.length;
  $('voiceStatus').textContent = !tts.supported() ? 'English speech is unavailable in this browser.' : voices.length ? `${voices.length} English voices available.` : 'No English voice is available. Enable an English system voice, then refresh.';
}

function setupControls() {
  document.querySelectorAll('#sectionTabs button').forEach(control => { control.onclick = () => { scrollPositions[`${unit}:${tab}`] = $('list').scrollTop; tab = control.dataset.tab; query = ''; selectedChunk = 0; save(); renderBody(); }; });
  $('search').oninput = event => { query = event.target.value; scrollPositions[`${unit}:${tab}`] = 0; renderBody(); $('search').focus(); };
  $('list').addEventListener('scroll', () => { scrollPositions[`${unit}:${tab}`] = $('list').scrollTop; }, { passive:true });
  const playUnit = () => { const current = course.units[unit]; command('AUDIO_PLAY_UNIT', { start:seconds(current.start), end:seconds(current.end) }); };
  $('listenButton').onclick = playUnit; $('replayButton').onclick = playUnit;
  $('pauseButton').onclick = async () => { const state = await command('AUDIO_GET_STATE'); if (state) command(state.paused ? 'AUDIO_PLAY' : 'AUDIO_PAUSE'); };
  $('rate').onchange = event => command('AUDIO_SET_RATE', { rate:Number(event.target.value) });
  $('ready').onchange = event => { lesson().listened = event.target.checked; save(); toast(event.target.checked ? 'Listening marked complete.' : 'Listening mark removed.'); };
  $('saveUnit').onclick = () => { Object.assign(lesson(), { listened:true, done:true }); save(); render(); toast('Unit progress saved.'); };
  $('export').onclick = () => { const blob = new Blob([JSON.stringify({ format:'podlingora-progress-v3', podcastId, progress, collection }, null, 2)], { type:'application/json' }); const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `podlingora-${podcastId}-progress.json`; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 1000); };
  $('ttsRate').oninput = event => { $('ttsRateLabel').textContent = `${Number(event.target.value).toFixed(2)}×`; localStorage.setItem(LEGACY_RATE_KEY, event.target.value); };
  $('voiceSelect').onchange = event => localStorage.setItem(LEGACY_VOICE_KEY, event.target.value);
  $('refreshVoices').onclick = () => { loadVoices(); toast('English voice list refreshed.'); };
  $('testVoice').onclick = event => speak('Podlingora voice test.', event.currentTarget);
  $('aiLogin').onclick = async () => { syncAiAuth('正在登录…'); try { await feedbackClient.signIn(); syncAiAuth('AI Feedback ready.'); } catch (error) { syncAiAuth(error.message); } };
  $('aiLogout').onclick = () => { feedbackClient.signOut(); syncAiAuth('已退出 AI Feedback。'); };
  $('retryCourse').onclick = () => start(true);
}

function courseStatus(message, state = 'ready', retry = false) { $('courseNotice').dataset.state = state; $('courseNoticeText').textContent = message; $('retryCourse').classList.toggle('hidden', !retry); }

async function start(refresh = false) {
  $('app').hidden = false;
  controller?.abort(); controller = new AbortController();
  if (!validPodcastId(podcastId)) { courseStatus('No valid podcast ID supplied. Open this app from a ListenLeap episode.', 'error'); return; }
  courseStatus('Loading course…', 'loading');
  try {
    course = await loadCourse(podcastId, controller.signal, refresh);
    if (!course) { courseStatus('No course exists for this podcast yet.', 'empty', true); return; }
    tts.setRecordings(null);
    if (course.meta.speechManifest) {
      const response = await fetch(course.meta.speechManifest, { cache:'no-store', signal:controller.signal });
      if (!response.ok) throw new Error('课程发音文件加载失败，请刷新重试。');
      tts.setRecordings(await response.json());
    }
    subtitles?.destroy();
    audio?.setSource(course.meta.audioUrl);
    if (audio?.player) {
      document.getElementById('nativePodcastAudio')?.remove();
      const player = audio.player;
      player.id = 'nativePodcastAudio';
      player.controls = true;
      player.setAttribute('aria-label', '原播客音频播放器');
      player.style.cssText = 'display:block;width:100%;margin:12px 0;min-height:54px';
      $('audioStatus').closest('.player-toolbar').before(player);
      const status = text => { $('audioStatus').textContent = text; };
      player.addEventListener('playing', () => status('正在播放原播客'));
      player.addEventListener('waiting', () => status('音频缓冲中，请稍候…'));
      player.addEventListener('error', () => status(`音频加载失败（${player.error?.code || '未知'}），请尝试下方原音频链接。`));
      document.getElementById('podcastAudioLink')?.remove();
      const link = document.createElement('a');
      link.id = 'podcastAudioLink'; link.href = player.src;
      link.textContent = '直接打开原音频'; link.target = '_blank'; link.rel = 'noopener';
      player.after(link);
      status('点击上方播放器的 ▶ 收听原播客');
    }
    unit = Math.min(Number.isInteger(progress.unit) ? progress.unit : 0, Math.max(0, course.units.length - 1));
    tab = ['words','phrases','chunks'].includes(progress.ui?.tab) ? progress.ui.tab : 'words'; difficulty = progress.ui?.difficulty || 'All';
    courseStatus(`✓ ${course.units.length} semantic units loaded`);
    $('courseRevision').textContent = course.meta.revision || course.meta.verified || 'not specified'; $('sourceLink').href = course.meta.sourceUrl || `https://app.listenleap.com/read?id=${encodeURIComponent(podcastId)}`;
    render();
    subtitles = mountSubtitles({audio,url:course.meta.subtitlesUrl,getUnit:()=>course.units[unit],signal:controller.signal});
  } catch (error) { if (error.name !== 'AbortError') courseStatus(`Course load failed: ${error.message}`, 'error', true); }
}

notebook = mountNotebook({ getCourse:()=>course, getUnit:()=>unit, read:index=>progress.lessons?.[index]?.notes || '', write:(index,text)=>{ ((progress.lessons ??= {})[index] ??= {}).notes = text; progressStore?.save(progress); } });
setupControls();
const savedRate = Number(localStorage.getItem(LEGACY_RATE_KEY)); if (savedRate >= .7 && savedRate <= 1.15) $('ttsRate').value = String(savedRate); $('ttsRateLabel').textContent = `${Number($('ttsRate').value).toFixed(2)}×`;
loadVoices(); if ('speechSynthesis' in window) speechSynthesis.addEventListener?.('voiceschanged', loadVoices); syncAiAuth(); start();
mountLearningSync(feedbackClient, () => {
  progress = progressStore?.load() || {};
  collection = loadCollection();
  if (course) {
    unit = Math.min(Math.max(0,Number(progress.unit) || 0),course.units.length - 1);
    render();
  }
});
