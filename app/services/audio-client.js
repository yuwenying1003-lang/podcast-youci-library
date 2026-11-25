import { APP_ORIGIN, request, validResponse } from './protocol.js';

export class AudioClient {
  constructor(podcastId, timeout = 5000) {
    this.podcastId = podcastId;
    this.timeout = timeout;
  }

  setSource(url) {
    this.player?.pause();
    this.player = null;
    this.rangeEnd = null;
    if (!url || window.parent !== window) return;
    const source = new URL(url);
    if (source.protocol !== 'https:') throw new Error('Audio source must use HTTPS.');
    this.player = new Audio(source.href);
    this.player.setAttribute?.('playsinline', '');
    this.player.preload = 'metadata';
    this.pendingStart = null;
    this.player.addEventListener('loadedmetadata', () => {
      if (this.pendingStart !== null) {
        this.player.currentTime = this.pendingStart;
        this.pendingStart = null;
      }
    });
    this.player.addEventListener('timeupdate', () => {
      if (this.rangeEnd !== null && this.player.currentTime >= this.rangeEnd) {
        this.player.pause();
        this.rangeEnd = null;
      }
    });
  }

  async sendLocal(action, payload) {
    const player = this.player;
    if (!player) throw new Error('本课程尚未提供可直接播放的音频。');
    const seek = value => {
      if (!Number.isFinite(value) || value < 0) throw new Error('Invalid audio position');
      player.currentTime = value;
    };
    switch (action) {
      case 'AUDIO_GET_STATE': break;
      case 'AUDIO_PLAY': await player.play(); break;
      case 'AUDIO_PAUSE': player.pause(); break;
      case 'AUDIO_SEEK': this.rangeEnd = null; seek(payload.time ?? payload.start); break;
      case 'AUDIO_CLEAR_RANGE': this.rangeEnd = null; break;
      case 'AUDIO_SET_RATE':
        if (!Number.isFinite(payload.rate) || payload.rate < .25 || payload.rate > 4) throw new Error('Invalid playback rate');
        player.playbackRate = payload.rate;
        break;
      case 'AUDIO_PLAY_UNIT':
      case 'AUDIO_PLAY_RANGE':
        if (!Number.isFinite(payload.end) || payload.end <= payload.start) throw new Error('Invalid audio range');
        if (!Number.isFinite(payload.start) || payload.start < 0) throw new Error('Invalid audio position');
        // Begin playback inside the user's tap before waiting for mobile metadata.
        if (player.readyState === 0) {
          this.pendingStart = payload.start;
        } else {
          seek(payload.start);
        }
        this.rangeEnd = payload.end;
        await player.play();
        break;
      default: throw new Error('Unsupported audio command');
    }
    return { paused:player.paused, currentTime:player.currentTime, rate:player.playbackRate,
      message:player.paused ? '已暂停' : '正在播放原播客' };
  }

  send(action, payload = {}) {
    if (window.parent === window) return this.sendLocal(action, payload);
    const message = request(action, this.podcastId, payload);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { cleanup(); reject(new Error('Extension response timed out')); }, this.timeout);
      const onMessage = event => {
        if (event.source !== window.parent || event.origin !== 'https://app.listenleap.com') return;
        if (!validResponse(event.data, message.requestId)) return;
        cleanup();
        event.data.success ? resolve(event.data.payload || {}) : reject(new Error(event.data.error?.message || 'Audio request failed'));
      };
      const cleanup = () => { clearTimeout(timer); window.removeEventListener('message', onMessage); };
      window.addEventListener('message', onMessage);
      window.parent.postMessage(message, 'https://app.listenleap.com');
    });
  }
}
