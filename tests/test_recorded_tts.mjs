import test from 'node:test';
import assert from 'node:assert/strict';
import { TtsService } from '../app/services/tts.js';

test('recordings work without speech synthesis and start within the tap; switching stops old audio', async () => {
  const oldWindow = globalThis.window, oldAudio = globalThis.Audio;
  const players = [];
  globalThis.window = {};
  globalThis.Audio = class {
    constructor(url) { this.url = url; players.push(this); }
    play() { this.started = true; return Promise.resolve(); }
    pause() { this.paused = true; }
  };
  try {
    const service = new TtsService();
    service.setRecordings({ hello:'hello.wav', world:'world.wav' });
    const first = service.speak('hello', '', .8);
    const stopped = assert.rejects(first, /stopped/);
    assert.equal(players[0].started, true);
    assert.equal(players[0].playbackRate, .8);
    const second = service.speak('world');
    await stopped;
    assert.equal(players[0].paused, true);
    players[1].onended(); await second;
    const failed = service.speak('hello');
    players[2].onerror();
    await assert.rejects(failed, /加载失败/);
  } finally { globalThis.window = oldWindow; globalThis.Audio = oldAudio; }
});
