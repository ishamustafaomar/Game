// Fully procedural WebAudio: sound effects, ambient wind, and a gentle
// generative music loop. No audio assets required. `init()` must be called
// from a user gesture so the AudioContext is allowed to start.

export class AudioFX {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  init() {
    if (this.ctx) {
      this.unlock();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    // Safari can hand back a suspended context even inside a click handler.
    this.unlock();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.5;
    this.master.connect(this.ctx.destination);

    this.sfx = this.ctx.createGain();
    this.sfx.gain.value = 1.0;
    this.sfx.connect(this.master);

    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = 0.34;
    this.musicGain.connect(this.master);

    // Shared white-noise buffer for whooshes, hits and explosions.
    const len = this.ctx.sampleRate * 2;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    this._startAmbient();
    this._startMusic();
  }

  // Call from any user gesture: resumes a suspended/interrupted context.
  unlock() {
    if (this.ctx && this.ctx.state !== 'running') {
      const p = this.ctx.resume();
      if (p && p.catch) p.catch(() => {});
    }
  }

  toggleMute() {
    // Works before init() too — the preference is applied when the context is created.
    this.muted = !this.muted;
    if (this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.5, this.ctx.currentTime, 0.05);
    }
    return this.muted;
  }

  // ---- primitive builders -------------------------------------------------

  _tone({ freq = 440, end = null, type = 'sine', dur = 0.2, vol = 0.2, attack = 0.005, when = 0 }) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + when;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (end !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(20, end), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(this.sfx);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  _noise({ dur = 0.2, vol = 0.2, type = 'bandpass', freq = 1000, end = null, q = 1, when = 0 }) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + when;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t0);
    if (end !== null) f.frequency.exponentialRampToValueAtTime(Math.max(30, end), t0 + dur);
    f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f).connect(g).connect(this.sfx);
    src.start(t0);
    src.stop(t0 + dur + 0.05);
  }

  // ---- game events ---------------------------------------------------------

  sword() {
    this._noise({ dur: 0.16, vol: 0.22, freq: 2600, end: 500, q: 1.6 });
  }

  fireball() {
    this._noise({ dur: 0.45, vol: 0.2, type: 'lowpass', freq: 2200, end: 300 });
    this._tone({ freq: 300, end: 90, type: 'sawtooth', dur: 0.4, vol: 0.1 });
  }

  explosion() {
    this._noise({ dur: 0.55, vol: 0.4, type: 'lowpass', freq: 900, end: 90 });
    this._tone({ freq: 110, end: 35, type: 'sine', dur: 0.5, vol: 0.3 });
  }

  hitEnemy() {
    this._noise({ dur: 0.09, vol: 0.25, freq: 900, end: 300, q: 2 });
    this._tone({ freq: 180, end: 90, type: 'square', dur: 0.08, vol: 0.12 });
  }

  hurt() {
    this._tone({ freq: 220, end: 90, type: 'sawtooth', dur: 0.25, vol: 0.2 });
    this._noise({ dur: 0.15, vol: 0.15, type: 'lowpass', freq: 700, end: 150 });
  }

  boltCast() {
    this._tone({ freq: 900, end: 350, type: 'triangle', dur: 0.22, vol: 0.09 });
  }

  pickup() {
    this._tone({ freq: 659, type: 'sine', dur: 0.12, vol: 0.16 });
    this._tone({ freq: 988, type: 'sine', dur: 0.2, vol: 0.16, when: 0.09 });
  }

  crystal() {
    const notes = [523, 659, 784, 1047, 1319];
    notes.forEach((f, i) => this._tone({ freq: f, type: 'sine', dur: 0.5, vol: 0.14, when: i * 0.09 }));
  }

  levelup() {
    const notes = [392, 494, 587, 784];
    notes.forEach((f, i) => this._tone({ freq: f, type: 'triangle', dur: 0.4, vol: 0.16, when: i * 0.11 }));
  }

  bossRoar() {
    this._tone({ freq: 70, end: 45, type: 'sawtooth', dur: 1.4, vol: 0.35 });
    this._noise({ dur: 1.2, vol: 0.3, type: 'lowpass', freq: 400, end: 60 });
  }

  stomp() {
    this._tone({ freq: 80, end: 30, type: 'sine', dur: 0.4, vol: 0.4 });
    this._noise({ dur: 0.3, vol: 0.3, type: 'lowpass', freq: 500, end: 80 });
  }

  death() {
    const notes = [330, 262, 220, 165];
    notes.forEach((f, i) => this._tone({ freq: f, type: 'triangle', dur: 0.6, vol: 0.18, when: i * 0.28 }));
  }

  victory() {
    const notes = [523, 659, 784, 1047, 784, 1047, 1319];
    notes.forEach((f, i) => this._tone({ freq: f, type: 'triangle', dur: 0.5, vol: 0.18, when: i * 0.16 }));
  }

  // ---- ambience + music ----------------------------------------------------

  _startAmbient() {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 320;
    f.Q.value = 0.4;
    const g = this.ctx.createGain();
    g.gain.value = 0.035;
    // Slow swell so the wind breathes.
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 0.02;
    lfo.connect(lfoGain).connect(g.gain);
    src.connect(f).connect(g).connect(this.master);
    src.start();
    lfo.start();
  }

  _startMusic() {
    // A m — F — C — G, gentle pads with a sparse harp-like arpeggio on top.
    this.chords = [
      [220.0, 261.63, 329.63],
      [174.61, 220.0, 261.63],
      [130.81, 196.0, 261.63],
      [196.0, 246.94, 293.66],
    ];
    this.chordIdx = 0;
    this._nextBarAt = this.ctx.currentTime + 0.1;
    // Look-ahead scheduler; interval throttling in background tabs is fine
    // because scheduling is anchored to AudioContext time.
    this._musicTimer = setInterval(() => this._scheduleMusic(), 400);
    this._scheduleMusic();
  }

  _scheduleMusic() {
    if (!this.ctx) return;
    const BAR = 3.6;
    // If the timer was throttled (hidden tab, long stall), skip the missed
    // bars instead of stacking them all at "now" as one dissonant wall.
    if (this._nextBarAt < this.ctx.currentTime - BAR) {
      const missed = Math.ceil((this.ctx.currentTime - this._nextBarAt) / BAR);
      this._nextBarAt += missed * BAR;
      this.chordIdx += missed;
    }
    while (this._nextBarAt < this.ctx.currentTime + 1.0) {
      const t0 = Math.max(this._nextBarAt, this.ctx.currentTime + 0.02);
      const chord = this.chords[this.chordIdx % this.chords.length];
      for (const f of chord) {
        const osc = this.ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = f;
        const det = this.ctx.createOscillator();
        det.type = 'triangle';
        det.frequency.value = f * 1.004;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(0.045, t0 + 1.3);
        g.gain.linearRampToValueAtTime(0.0001, t0 + BAR);
        osc.connect(g);
        det.connect(g);
        g.connect(this.musicGain);
        osc.start(t0);
        det.start(t0);
        osc.stop(t0 + BAR + 0.1);
        det.stop(t0 + BAR + 0.1);
      }
      // Arpeggio: root-fifth-octave sparkle two octaves up.
      const arp = [chord[0] * 4, chord[2] * 4, chord[0] * 8, chord[1] * 4];
      arp.forEach((f, i) => {
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = f;
        const g = this.ctx.createGain();
        const ts = t0 + 0.4 + i * 0.75;
        g.gain.setValueAtTime(0.0001, ts);
        g.gain.linearRampToValueAtTime(0.05, ts + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, ts + 0.9);
        osc.connect(g).connect(this.musicGain);
        osc.start(ts);
        osc.stop(ts + 1.0);
      });
      this._nextBarAt += BAR;
      this.chordIdx++;
    }
  }
}
