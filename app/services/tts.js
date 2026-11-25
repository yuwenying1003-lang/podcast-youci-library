export class TtsService {
  setRecordings(recordings) {
    this.recordings = recordings;
    this.normalizedRecordings = Object.fromEntries(Object.entries(recordings || {}).map(([text, url]) => [text.trim().toLowerCase(), url]));
  }

  playRecording(url, rate) {
    this.stopRecording?.();
    window.speechSynthesis?.cancel();
    this.stopPending?.();
    const player = new Audio(url);
    this.recording = player;
    player.volume = 1;
    player.muted = false;
    player.playbackRate = Math.min(1.5, Math.max(.5, Number(rate) || .95));
    return new Promise((resolve, reject) => {
      let done = false;
      const finish = error => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        player.pause();
        if (this.recording === player) { this.recording = null; this.stopRecording = null; }
        error ? reject(error) : resolve();
      };
      const timer = setTimeout(() => finish(new Error('发音音频加载超时，请检查手机与电脑的网络连接。')), 12000);
      this.stopRecording = () => finish(new Error('Speech was stopped.'));
      player.onplaying = () => clearTimeout(timer);
      player.onended = () => finish();
      player.onerror = () => finish(new Error('发音音频加载失败，请刷新页面后重试。'));
      try { player.play().catch(finish); } catch (error) { finish(error); }
    });
  }

  supported() {
    return 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  }

  voices() {
    return this.supported() ? window.speechSynthesis.getVoices().filter(voice => /^en(?:[-_]|$)/i.test(voice.lang)) : [];
  }

  speak(text, voiceName, rate = .95) {
    const key = String(text || '').trim();
    const recording = this.recordings?.[key] || this.normalizedRecordings?.[key.toLowerCase()];
    if (recording) return this.playRecording(recording, rate);
    this.stopRecording?.();
    if (!this.supported()) return Promise.reject(new Error('English speech is unavailable in this browser.'));
    if (!String(text || '').trim()) return Promise.reject(new Error('There is no English text to read.'));
    window.speechSynthesis.cancel();
    this.stopPending?.();
    const utterance = new SpeechSynthesisUtterance(String(text).trim());
    const voice = this.voices().find(candidate => candidate.name === voiceName);
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang || 'en-US';
    utterance.rate = Math.min(1.5, Math.max(.5, Number(rate) || .95));
    this.utterance = utterance;
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = error => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (this.utterance === utterance) { this.utterance = null; this.stopPending = null; }
        error ? reject(error) : resolve();
      };
      const timer = setTimeout(() => {
        finish(new Error('手机朗读未启动，请用 Safari 或 Chrome 打开，并确认系统已安装英语语音。'));
        window.speechSynthesis.cancel();
      }, 8000);
      this.stopPending = () => finish(new Error('Speech was stopped.'));
      utterance.onstart = () => clearTimeout(timer);
      utterance.onend = () => finish();
      utterance.onerror = event => finish(new Error(['canceled', 'interrupted'].includes(event.error) ? 'Speech was stopped.' : `English speech failed (${event.error || 'unknown error'}).`));
      // Keep speech in the tap handler: iOS can silently reject delayed starts.
      try {
        window.speechSynthesis.resume?.();
        window.speechSynthesis.speak(utterance);
      } catch (error) { finish(error); }
    });
  }
}
