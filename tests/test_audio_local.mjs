import test from 'node:test';
import assert from 'node:assert/strict';
import { AudioClient } from '../app/services/audio-client.js';

test('standalone audio plays ranges, pauses, changes rate and reports playback failure', async () => {
  const previousWindow = globalThis.window, previousAudio = globalThis.Audio;
  globalThis.window = {}; window.parent = window;
  globalThis.Audio = class {
    constructor(src) { this.src = src; this.paused = true; this.currentTime = 0; this.playbackRate = 1; this.events = {}; }
    addEventListener(name, fn) { this.events[name] = fn; }
    pause() { this.paused = true; }
    async play() { this.paused = false; }
  };
  try {
    const client = new AudioClient('lesson');
    await assert.rejects(client.send('AUDIO_PLAY'), /音频/);
    client.setSource('https://example.com/audio.mp3');
    await client.send('AUDIO_PLAY_UNIT', { start:108, end:180 });
    assert.equal(client.player.currentTime, 108);
    assert.equal(client.player.paused, false);
    await client.send('AUDIO_PAUSE');
    assert.equal((await client.send('AUDIO_GET_STATE')).paused, true);
    await client.send('AUDIO_SET_RATE', { rate:0.75 });
    assert.equal(client.player.playbackRate, 0.75);
    await client.send('AUDIO_PLAY');
    client.player.currentTime = 180; client.player.events.timeupdate();
    assert.equal(client.player.paused, true);
    client.player.readyState = 0;
    await client.send('AUDIO_PLAY_UNIT', { start:224, end:289 });
    assert.equal(client.player.paused, false);
    client.player.events.loadedmetadata();
    assert.equal(client.player.currentTime, 224);
    await assert.rejects(client.send('AUDIO_PLAY_UNIT', { start:20, end:10 }), /range/);
    client.player.play = async () => { throw new Error('Playback blocked'); };
    await assert.rejects(client.send('AUDIO_PLAY'), /Playback blocked/);
  } finally { globalThis.window = previousWindow; globalThis.Audio = previousAudio; }
});
