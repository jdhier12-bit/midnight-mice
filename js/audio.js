
// Web Audio API sound engine for Midnight Mice
// Lake Como music: Suno take 1 2f271d7d-5986-4397-946b-53f92522899e (selected).
// Unused Lake Como take 2: d0a6c825-8630-41af-a9dd-2e950923eea2.
// SFX are intentionally punchy & loud over the moody midnight coastal soundtrack.

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.initialized = false;
    this.masterGain = null;
    this.sfxGain = null;
    this.musicGain = null;

    this.engineOsc1 = null;
    this.engineOsc2 = null;
    this.engineFilter = null;
    this.engineGain = null;

    this.rainNode = null;
    this.rainGain = null;

    this.musicTimer = null;
    this.musicStep = 0;

    // Real Suno audio files (with synth fallback if a file is missing/undecodable)
    this.buffers = {};
    this.filesRequested = false;
    this.filesLoaded = [];
    this.musicSrc = null;
    this.engineSrc = null;
    this.engineFileGain = null;
    this.driftSrc = null;
    this.driftGain = null;
    this.driftActive = false;
    this.synthDrift = null;
    this.musicEl = null;
    this.musicTracks = null;
    this.musicTrack = 'como';
    this.musicStarted = false;
    this.musicFadeTimer = null;
    this.silentUnlocked = false;
  }

  ensureContext() {
    if (this.ctx) return this.ctx;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.92;
    this.masterGain.connect(this.ctx.destination);
    this.sfxGain = this.ctx.createGain();
    this.sfxGain.gain.value = 1.0;
    this.sfxGain.connect(this.masterGain);
    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = 0.0;
    this.musicGain.connect(this.masterGain);
    return this.ctx;
  }

  _allMusic() {
    return this.musicTracks ? [...new Set(Object.values(this.musicTracks))] : [];
  }

  _playMusic(el) {
    try {
      const playPromise = el.play();
      if (playPromise && typeof playPromise.catch === 'function') playPromise.catch(() => {});
    } catch {}
  }

  bindMusicElement() {
    if (this.musicEl) return;
    const coast = document.getElementById('music-audio');
    if (!coast) return;
    const como = document.getElementById('music-audio-como') || coast;
    this.musicTracks = { coast, como };
    this.musicEl = this.musicTracks[this.musicTrack] || coast;
    for (const el of this._allMusic()) {
      el.loop = true;
      el.volume = 0.30;
      el.muted = this.muted;
      const mark = () => { if (!this.filesLoaded.includes('music')) this.filesLoaded.push('music'); };
      el.addEventListener('canplaythrough', mark);
      el.addEventListener('loadeddata', mark);
      if (el.readyState >= 2) mark();
      try { el.load(); } catch {}
    }
  }

  _finishMusicFade() {
    if (this.musicFadeTimer) {
      clearInterval(this.musicFadeTimer);
      this.musicFadeTimer = null;
    }
    for (const el of this._allMusic()) {
      if (el !== this.musicEl && !el.paused) el.pause();
      el.volume = el === this.musicEl ? 0.30 : 0;
    }
  }

  // Called synchronously from track selection so play() stays inside the user gesture.
  setMusicTrack(id) {
    const key = id === 'coast' ? 'coast' : 'como';
    this.bindMusicElement();
    this.musicTrack = key;
    if (!this.musicTracks) return;
    const next = this.musicTracks[key];
    if (next === this.musicEl) return;

    const els = this._allMusic();
    const from = new Map(els.map((el) => [el, el.paused ? 0 : el.volume]));
    if (this.musicFadeTimer) {
      clearInterval(this.musicFadeTimer);
      this.musicFadeTimer = null;
    }
    this.musicEl = next;
    if (!this.musicStarted || this.muted) {
      this._finishMusicFade();
      for (const el of els) {
        if (!el.paused) el.pause();
        el.muted = this.muted;
      }
      return;
    }

    const hadPlayingMusic = els.some((el) => !el.paused);
    next.loop = true;
    next.muted = false;
    next.volume = hadPlayingMusic ? from.get(next) : 0.30;
    this._playMusic(next);
    if (!hadPlayingMusic) {
      this._finishMusicFade();
      return;
    }
    // iPhone ignores scripted media-element volume; the outgoing track still
    // pauses at the end of the transition there.
    const started = performance.now();
    const duration = 650;
    this.musicFadeTimer = setInterval(() => {
      const t = Math.min(1, (performance.now() - started) / duration);
      for (const el of els) {
        const target = el === this.musicEl ? 0.30 : 0;
        el.volume = Math.max(0, Math.min(1, from.get(el) + (target - from.get(el)) * t));
      }
      if (t >= 1) this._finishMusicFade();
    }, 25);
  }

  preload() {
    this.bindMusicElement();
    this.ensureContext();
    this.loadFiles();
  }

  // Must run synchronously inside a user gesture. No awaits before play/resume.
  unlockAndStartMusic() {
    this.bindMusicElement();
    this.ensureContext();
    try {
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
    } catch {}
    if (this.ctx) {
      if (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted') {
        try { this.ctx.resume(); } catch {}
      }
      if (!this.silentUnlocked) {
        try {
          const buf = this.ctx.createBuffer(1, 1, 22050);
          const src = this.ctx.createBufferSource();
          src.buffer = buf;
          src.connect(this.ctx.destination);
          src.start(0);
          this.silentUnlocked = true;
        } catch {}
      }
    }
    this.musicStarted = true;
    if (this.musicEl && !this.muted) {
      this.musicEl.loop = true;
      if (!this.musicFadeTimer) this.musicEl.volume = 0.30;
      this.musicEl.muted = false;
      if (this.musicEl.paused) this._playMusic(this.musicEl);
    }
    this.init();
    this.loadFiles();
  }

  resumeIfSuspended() {
    if (this.ctx && (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted')) {
      try { this.ctx.resume(); } catch {}
    }
  }

  loadFiles() {
    if (this.filesRequested) return;
    if (!this.ensureContext()) return;
    this.filesRequested = true;
    const names = ['sfx_engine', 'sfx_boost', 'sfx_drift', 'sfx_crash'];
    for (const name of names) {
      fetch('./assets/audio/' + name + '.mp3')
        .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error('missing'))))
        .then((ab) => new Promise((resolve, reject) => {
          const p = this.ctx.decodeAudioData(ab, resolve, reject);
          if (p && typeof p.then === 'function') p.then(resolve, reject);
        }))
        .then((buf) => {
          this.buffers[name] = buf;
          this.filesLoaded.push(name);
          this._onFileReady(name);
        })
        .catch(() => { /* fall back to synth for this sound */ });
    }
  }

  _onFileReady(name) {
    if (name === 'music') this._startFileMusic();
    if (name === 'sfx_engine') this._startFileEngine();
    if (name === 'sfx_drift') this._startFileDrift();
  }

  _startFileMusic() {
    if (this.musicTimer) { clearInterval(this.musicTimer); this.musicTimer = null; }
  }

  _startFileEngine() {
    if (!this.ctx || this.engineSrc || !this.buffers.sfx_engine) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffers.sfx_engine;
    src.loop = true;
    this.engineFileGain = this.ctx.createGain();
    this.engineFileGain.gain.value = 0.0;
    src.connect(this.engineFileGain);
    this.engineFileGain.connect(this.sfxGain);
    src.start();
    this.engineSrc = src;
    if (this.engineGain) this.engineGain.gain.value = 0; // silence synth engine
  }

  _startFileDrift() {
    if (!this.ctx || this.driftSrc || !this.buffers.sfx_drift) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffers.sfx_drift;
    src.loop = true;
    this.driftGain = this.ctx.createGain();
    this.driftGain.gain.value = 0;
    src.connect(this.driftGain);
    this.driftGain.connect(this.sfxGain);
    src.start();
    this.driftSrc = src;
  }

  _playBuffer(name, volume, rate = 1) {
    this.resumeIfSuspended();
    if (!this.ctx || !this.buffers[name]) return false;
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffers[name];
    src.playbackRate.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = volume;
    src.connect(g);
    g.connect(this.sfxGain);
    src.start();
    return true;
  }

  setDrifting(active) {
    active = !!active;
    if (!this.initialized || !this.ctx) { this.driftActive = active; return; }
    if (active === this.driftActive) return;
    this.driftActive = active;
    const now = this.ctx.currentTime;
    if (this.driftGain) {
      this.driftGain.gain.setTargetAtTime(active ? 0.85 : 0, now, active ? 0.05 : 0.12);
    } else {
      this._setSynthDrift(active);
    }
  }

  _setSynthDrift(active) {
    const ctx = this.ctx;
    if (!this.synthDrift) {
      const bufferSize = ctx.sampleRate * 2;
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      noise.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 2400;
      filter.Q.value = 3.5;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      noise.connect(filter);
      filter.connect(gain);
      gain.connect(this.sfxGain);
      noise.start();
      this.synthDrift = gain;
    }
    this.synthDrift.gain.setTargetAtTime(active ? 0.32 : 0, ctx.currentTime, 0.08);
  }

  debugInfo() {
    return {
      initialized: this.initialized,
      ctxState: this.ctx ? this.ctx.state : null,
      filesLoaded: [...this.filesLoaded].sort(),
      musicTrack: this.musicTrack,
      musicSource: this.musicEl ? this.musicEl.getAttribute('src') : null,
      musicFromFile: !!(this.musicEl && this.musicEl.readyState >= 2),
      musicPaused: this.musicEl ? this.musicEl.paused : null,
      musicVolume: this.musicEl ? this.musicEl.volume : null,
      musicLoop: this.musicEl ? this.musicEl.loop : null,
      engineFromFile: !!this.engineSrc,
      enginePlaybackRate: this.engineSrc ? Number(this.engineSrc.playbackRate.value.toFixed(3)) : null,
      driftFromFile: !!this.driftSrc,
      drifting: this.driftActive,
    };
  }

  init() {
    this.bindMusicElement();
    if (this.initialized) {
      this.resumeIfSuspended();
      return;
    }
    if (!this.ensureContext()) return;

    this._setupEngine();
    this._setupRainAmbience();
    this.loadFiles();
    if (this.buffers.sfx_engine) this._startFileEngine();
    if (this.buffers.sfx_drift) this._startFileDrift();

    this.initialized = true;
  }

  setMuted(muted) {
    this.muted = !!muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.92, this.ctx.currentTime, 0.03);
    }
    if (this.musicEl) {
      this._finishMusicFade();
      for (const el of this._allMusic()) el.muted = this.muted;
      if (this.muted) this.musicEl.pause();
      else {
        this.musicStarted = true;
        if (this.musicEl.paused) this._playMusic(this.musicEl);
      }
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  _setupEngine() {
    const ctx = this.ctx;
    this.engineOsc1 = ctx.createOscillator();
    this.engineOsc2 = ctx.createOscillator();
    this.engineOsc1.type = 'sawtooth';
    this.engineOsc2.type = 'triangle';
    this.engineOsc1.frequency.value = 62;
    this.engineOsc2.frequency.value = 124;

    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 320;
    this.engineFilter.Q.value = 2.4;

    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.0;

    this.engineOsc1.connect(this.engineFilter);
    this.engineOsc2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.sfxGain);

    this.engineOsc1.start();
    this.engineOsc2.start();
  }

  _setupRainAmbience() {
    const ctx = this.ctx;
    const bufferSize = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * 0.4;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1350;
    filter.Q.value = 0.7;

    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0.055;

    noise.connect(filter);
    filter.connect(this.rainGain);
    this.rainGain.connect(this.sfxGain);
    noise.start();
    this.rainNode = noise;
  }

  updateEngine(speedRatio, isBoosting, isRacing) {
    if (!this.initialized || !this.ctx) return;
    this.resumeIfSuspended();
    const now = this.ctx.currentTime;
    if (this.engineSrc && this.engineFileGain) {
      const clampedR = Math.max(0, Math.min(1.35, speedRatio));
      const rate = 0.72 + clampedR * 0.62 + (isBoosting ? 0.16 : 0);
      this.engineSrc.playbackRate.setTargetAtTime(rate, now, 0.06);
      const g = isRacing ? (0.62 + clampedR * 0.33 + (isBoosting ? 0.1 : 0)) : 0.34;
      this.engineFileGain.gain.setTargetAtTime(g, now, 0.08);
      if (this.rainGain) {
        this.rainGain.gain.setTargetAtTime(isRacing ? 0.06 + clampedR * 0.05 : 0.035, now, 0.15);
      }
      return;
    }
    const clamped = Math.max(0, Math.min(1.35, speedRatio));
    const baseFreq = 58 + clamped * 112 + (isBoosting ? 36 : 0);
    this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.05);
    this.engineOsc2.frequency.setTargetAtTime(baseFreq * 1.99, now, 0.05);
    this.engineFilter.frequency.setTargetAtTime(280 + clamped * 920 + (isBoosting ? 650 : 0), now, 0.06);
    const targetGain = isRacing ? (0.14 + clamped * 0.14 + (isBoosting ? 0.09 : 0)) : 0.03;
    this.engineGain.gain.setTargetAtTime(targetGain, now, 0.08);
    if (this.rainGain) {
      this.rainGain.gain.setTargetAtTime(isRacing ? 0.075 + clamped * 0.06 : 0.04, now, 0.15);
    }
  }

  playCountdown(isGo = false) {
    if (!this.initialized || !this.ctx) return;
    this.resumeIfSuspended();
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = isGo ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(isGo ? 880 : 440, now);
    if (isGo) {
      osc.frequency.exponentialRampToValueAtTime(1174.66, now + 0.14);
    }
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(isGo ? 0.48 : 0.36, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (isGo ? 0.42 : 0.22));
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + (isGo ? 0.45 : 0.25));
  }

  playBoostStart() {
    if (!this.initialized || !this.ctx) return;
    this.resumeIfSuspended();
    if (this._playBuffer('sfx_boost', 1.0)) return;
    const now = this.ctx.currentTime;
    // Punchy turbine whoosh + rising harmonic chord
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(180, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.28);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(1800, now + 0.28);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.45, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.45);
  }

  // Boost takedown: full-volume crash impact + punchy rising hit/chime layer
  playTakedown() {
    if (!this.initialized || !this.ctx) return;
    this.resumeIfSuspended();
    if (!this._playBuffer('sfx_crash', 1.0)) this.playBump(1.0);
    const now = this.ctx.currentTime;
    // Low punch
    const k = this.ctx.createOscillator();
    const kg = this.ctx.createGain();
    k.type = 'sine';
    k.frequency.setValueAtTime(160, now);
    k.frequency.exponentialRampToValueAtTime(40, now + 0.22);
    kg.gain.setValueAtTime(0.9, now);
    kg.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    k.connect(kg); kg.connect(this.sfxGain);
    k.start(now); k.stop(now + 0.3);
    // Bright takedown chime
    [659.25, 987.77, 1318.5, 1975.5].forEach((freq, i) => {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = i % 2 ? 'square' : 'triangle';
      const t = now + 0.04 + i * 0.06;
      o.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(i % 2 ? 0.16 : 0.34, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      o.connect(g); g.connect(this.sfxGain);
      o.start(t); o.stop(t + 0.36);
    });
  }

  playBump(intensity = 0.7) {
    if (!this.initialized || !this.ctx) return;
    this.resumeIfSuspended();
    if (this._playBuffer('sfx_crash', Math.min(1.0, 0.7 + intensity * 0.3), 0.96 + Math.random() * 0.08)) return;
    const now = this.ctx.currentTime;
    const vol = Math.min(0.65, Math.max(0.2, intensity * 0.55));
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(135, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.16);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  playOvertake() {
    if (!this.initialized || !this.ctx) return;
    this.resumeIfSuspended();
    const now = this.ctx.currentTime;
    [587.33, 880].forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.07;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.28, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  playLapChime() {
    if (!this.initialized || !this.ctx) return;
    this.resumeIfSuspended();
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + i * 0.075;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.34, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.30);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.32);
    });
  }

  playFinishFanfare(won = true) {
    if (!this.initialized || !this.ctx) return;
    this.resumeIfSuspended();
    const now = this.ctx.currentTime;
    const notes = won
      ? [523.25, 659.25, 783.99, 1046.5, 1318.5]
      : [440, 523.25, 659.25, 587.33];
    notes.forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + i * 0.10;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.38, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.48);
    });
  }

  _startMusicLoop() {
    // Moody midnight coastal drive progression in D minor (Dm - Bb - C - Am)
    const bassLine = [
      73.42, 73.42, 73.42, 87.31,
      58.27, 58.27, 58.27, 65.41,
      65.41, 65.41, 65.41, 73.42,
      55.00, 55.00, 65.41, 82.41,
    ];
    const arpNotes = [
      293.66, 349.23, 440.00, 523.25,
      233.08, 293.66, 349.23, 466.16,
      261.63, 329.63, 392.00, 523.25,
      220.00, 261.63, 329.63, 440.00,
    ];

    const stepMs = 195; // ~154 BPM eighth-notes feel
    this.musicTimer = window.setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running' || this.muted) return;
      const now = this.ctx.currentTime;
      const s = this.musicStep % 16;

      // Warm midnight bass pulse
      if (s % 2 === 0) {
        const bOsc = this.ctx.createOscillator();
        const bGain = this.ctx.createGain();
        const bFilt = this.ctx.createBiquadFilter();
        bOsc.type = 'sawtooth';
        bOsc.frequency.setValueAtTime(bassLine[s], now);
        bFilt.type = 'lowpass';
        bFilt.frequency.setValueAtTime(260, now);
        bGain.gain.setValueAtTime(0.001, now);
        bGain.gain.linearRampToValueAtTime(0.32, now + 0.015);
        bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
        bOsc.connect(bFilt);
        bFilt.connect(bGain);
        bGain.connect(this.musicGain);
        bOsc.start(now);
        bOsc.stop(now + 0.36);
      }

      // Coastal night plucked synth arpeggio
      const aOsc = this.ctx.createOscillator();
      const aGain = this.ctx.createGain();
      aOsc.type = 'triangle';
      const note = arpNotes[s] * (this.musicStep % 32 >= 16 && s % 4 === 3 ? 1.5 : 1.0);
      aOsc.frequency.setValueAtTime(note, now);
      aGain.gain.setValueAtTime(0.001, now);
      aGain.gain.linearRampToValueAtTime(0.16, now + 0.012);
      aGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      aOsc.connect(aGain);
      aGain.connect(this.musicGain);
      aOsc.start(now);
      aOsc.stop(now + 0.26);

      // Soft kick on beats 0, 4, 8, 12
      if (s % 4 === 0) {
        const kOsc = this.ctx.createOscillator();
        const kGain = this.ctx.createGain();
        kOsc.type = 'sine';
        kOsc.frequency.setValueAtTime(115, now);
        kOsc.frequency.exponentialRampToValueAtTime(42, now + 0.11);
        kGain.gain.setValueAtTime(0.34, now);
        kGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
        kOsc.connect(kGain);
        kGain.connect(this.musicGain);
        kOsc.start(now);
        kOsc.stop(now + 0.14);
      }

      this.musicStep++;
    }, stepMs);
  }
}
