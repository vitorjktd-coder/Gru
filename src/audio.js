// Procedural Web Audio score and combat SFX. No external audio assets.

const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);
// D minor-ish palette
const D2 = NOTE(38), F2 = NOTE(41), G2 = NOTE(43), A2 = NOTE(45), C3 = NOTE(48), D3 = NOTE(50);
const D4 = NOTE(62), F4 = NOTE(65), A4 = NOTE(69), C5 = NOTE(72), D5 = NOTE(74), E5 = NOTE(76), F5 = NOTE(77), A5 = NOTE(81);

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicBus = null;
    this.sfxBus = null;
    this.delay = null;
    this.noise = null;
    this.muted = false;
    this.musicOn = false;
    this.intensity = 1;
    this.step = 0;
    this.nextTime = 0;
    this.timer = null;
    this.tempo = 100;
    this.ambientStarted = false;
    this._musicFilter = null;
  }

  async ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => {});
      return this.ctx;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    const ctx = new AC();
    this.ctx = ctx;

    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.85;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 24;
    comp.ratio.value = 5;
    comp.attack.value = 0.005;
    comp.release.value = 0.24;
    this.master.connect(comp).connect(ctx.destination);

    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0.42;
    this._musicFilter = ctx.createBiquadFilter();
    this._musicFilter.type = 'lowpass';
    this._musicFilter.frequency.value = 1800;
    this._musicFilter.Q.value = 0.4;
    this.musicBus.connect(this._musicFilter).connect(this.master);

    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = 0.9;
    this.sfxBus.connect(this.master);

    // dotted delay for arps
    this.delay = ctx.createDelay(1.2);
    this.delay.delayTime.value = 0.28;
    const fb = ctx.createGain(); fb.gain.value = 0.28;
    const wet = ctx.createGain(); wet.gain.value = 0.3;
    const dlp = ctx.createBiquadFilter(); dlp.type = 'highpass'; dlp.frequency.value = 420;
    this.delay.connect(dlp).connect(fb).connect(this.delay);
    dlp.connect(wet).connect(this.musicBus);
    this.delayWet = wet;

    this.noise = this._makeNoise(2.4);
    await ctx.resume().catch(() => {});
    this._startAmbient();
    return ctx;
  }

  _makeNoise(seconds) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      d[i] = last * 3.2 + white * 0.45;
    }
    return buf;
  }

  _startAmbient() {
    if (this.ambientStarted) return;
    this.ambientStarted = true;
    const ctx = this.ctx;
    // rain wash
    const src = ctx.createBufferSource();
    src.buffer = this.noise; src.loop = true;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 850;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 6500;
    const g = ctx.createGain(); g.gain.value = 0.028;
    src.connect(hp).connect(lp).connect(g).connect(this.master);
    src.start();
    // city hum
    const hum = ctx.createOscillator(); hum.type = 'sine'; hum.frequency.value = 52;
    const hg = ctx.createGain(); hg.gain.value = 0.022;
    const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 0.09;
    const lg = ctx.createGain(); lg.gain.value = 0.012;
    lfo.connect(lg).connect(hg.gain);
    hum.connect(hg).connect(this.master);
    hum.start(); lfo.start();
    // neon buzz
    const bz = ctx.createOscillator(); bz.type = 'triangle'; bz.frequency.value = 120;
    const bg = ctx.createGain(); bg.gain.value = 0.0035;
    bz.connect(bg).connect(this.master); bz.start();
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.85, this.ctx.currentTime, 0.05);
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  startMusic() {
    if (!this.ctx || this.musicOn) return;
    this.musicOn = true;
    this.nextTime = this.ctx.currentTime + 0.08;
    this.step = 0;
    this.master.gain.setTargetAtTime(this.muted ? 0 : 0.85, this.ctx.currentTime, 0.2);
    this.musicBus.gain.setTargetAtTime(0.36, this.ctx.currentTime, 0.6);
    this.timer = setInterval(() => this._scheduler(), 25);
  }

  stopMusic() {
    this.musicOn = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  setIntensity(v) {
    this.intensity = v;
    if (this._musicFilter) {
      const f = v >= 2 ? 3200 : v <= 0 ? 850 : 1900;
      this._musicFilter.frequency.setTargetAtTime(f, this.ctx.currentTime, 0.8);
    }
    if (this.musicBus) this.musicBus.gain.setTargetAtTime(v >= 2 ? 0.46 : 0.36, this.ctx.currentTime, 0.8);
  }

  _scheduler() {
    if (!this.ctx || !this.musicOn) return;
    const ahead = 0.14;
    while (this.nextTime < this.ctx.currentTime + ahead) {
      this._scheduleStep(this.step, this.nextTime);
      this.nextTime += 60 / this.tempo / 4; // 16th note
      this.step = (this.step + 1) % 64;
    }
  }

  _scheduleStep(step, t) {
    const ctx = this.ctx;
    const bar = Math.floor(step / 16);
    const s = step % 16;
    const boss = this.intensity >= 2;

    // kick
    if (s === 0 || s === 7 || s === 8 || (boss && s === 14)) this._kick(t, boss ? 1.1 : 0.85);
    // snare
    if (s === 4 || s === 12) this._snare(t, boss ? 0.24 : 0.16);
    // hats
    if (s % 2 === 0) this._hat(t, s % 4 === 0 ? 0.045 : 0.025, s === 14);
    if (boss && s % 4 === 3) this._hat(t, 0.02, false);

    // bass pattern, 8th notes
    if (s % 2 === 0) {
      const roots = [D2, D2, F2, D2, G2, G2, A2, C3];
      const idx = (Math.floor(step / 2) + bar * 2) % roots.length;
      this._bass(t, roots[idx], 0.18, s % 4 === 0 ? 0.13 : 0.09);
    }

    // arp on 16ths, sparse
    if (s % 2 === 0) {
      const scale = bar === 3 ? [A4, C5, E5, A5] : [D4, F4, A4, D5, F5];
      const note = scale[(step * 3 + bar) % scale.length];
      this._pluck(t, note, 0.075, bar === 3 ? 0.05 : 0.038);
    }

    // pad chord on bar
    if (s === 0) {
      const chords = [[D3, F4, A4], [NOTE(46), D4, F4], [G2 * 2, NOTE(58), D4], [A2 * 2, NOTE(57), C5]];
      const c = chords[bar % chords.length];
      this._pad(t, c, (60 / this.tempo) * 4, boss ? 0.05 : 0.036);
    }

    // boss bell
    if (boss && (s === 0 || s === 10)) this._bell(t, bar % 2 ? A4 : D5, 0.035);
  }

  _env(t, a, d, peak) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    return g;
  }

  _kick(t, v) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    const g = this._env(t, 0.004, 0.24, v);
    o.connect(g).connect(this.musicBus);
    o.start(t); o.stop(t + 0.3);
  }
  _snare(t, v) {
    const ctx = this.ctx;
    const n = ctx.createBufferSource(); n.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 1500;
    const g = this._env(t, 0.002, 0.13, v);
    n.connect(f).connect(g).connect(this.musicBus);
    n.start(t); n.stop(t + 0.16);
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = 180;
    const og = this._env(t, 0.002, 0.08, v * 0.5);
    o.connect(og).connect(this.musicBus); o.start(t); o.stop(t + 0.1);
  }
  _hat(t, v, open) {
    const ctx = this.ctx;
    const n = ctx.createBufferSource(); n.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000;
    const g = this._env(t, 0.001, open ? 0.09 : 0.028, v);
    n.connect(f).connect(g).connect(this.musicBus);
    n.start(t); n.stop(t + (open ? 0.1 : 0.04));
  }
  _bass(t, freq, v, dur) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = freq;
    const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = freq / 2;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 6;
    f.frequency.setValueAtTime(520, t); f.frequency.exponentialRampToValueAtTime(180, t + dur);
    const g = this._env(t, 0.008, dur, v);
    o.connect(f); o2.connect(f); f.connect(g).connect(this.musicBus);
    o.start(t); o2.start(t); o.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
  }
  _pluck(t, freq, v, dur) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = freq;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2600; f.Q.value = 2;
    const g = this._env(t, 0.003, dur, v);
    o.connect(f).connect(g);
    g.connect(this.musicBus);
    g.connect(this.delay);
    o.start(t); o.stop(t + dur + 0.05);
  }
  _pad(t, notes, dur, v) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v, t + dur * 0.35);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 950;
    for (const n of notes) {
      for (let det = -1; det <= 1; det += 2) {
        const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = n;
        o.detune.value = det * 7;
        o.connect(f);
        o.start(t); o.stop(t + dur + 0.1);
      }
    }
    f.connect(g).connect(this.musicBus);
  }
  _bell(t, freq, v) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = freq;
    const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = freq * 2.01;
    const g = this._env(t, 0.002, 0.7, v);
    const g2 = this._env(t, 0.002, 0.35, v * 0.3);
    o.connect(g).connect(this.musicBus); o2.connect(g2).connect(this.musicBus);
    o.start(t); o2.start(t); o.stop(t + 0.8); o2.stop(t + 0.45);
  }

  // ---------- SFX ----------
  _noiseBurst({ dur = 0.2, freq = 1200, q = 0.9, type = 'bandpass', gain = 0.2, sweep = null }) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime;
    const n = ctx.createBufferSource(); n.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(60, sweep), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    n.connect(f).connect(g).connect(this.sfxBus);
    n.start(t, Math.random() * 1.5); n.stop(t + dur + 0.03);
  }

  _tone({ freq = 200, end = 50, dur = 0.16, gain = 0.2, type = 'sine', when = 0, filter = 0 }) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, end), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = o;
    if (filter) {
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = filter;
      o.connect(f); node = f;
    }
    node.connect(g).connect(this.sfxBus);
    o.start(t); o.stop(t + dur + 0.03);
  }

  sfx(name, opt = {}) {
    if (!this.ctx || this.muted) return;
    const p = opt.power ?? 1;
    switch (name) {
      case 'whoosh':
        this._noiseBurst({ dur: 0.16, freq: 900 + Math.random() * 500, q: 1.4, gain: 0.11, sweep: 240 });
        break;
      case 'hit': {
        const f = 120 + Math.random() * 40;
        this._tone({ freq: f, end: 42, dur: 0.16, gain: 0.3 * p, type: 'sine' });
        this._noiseBurst({ dur: 0.1, freq: 1800, q: 0.7, gain: 0.16 * p, sweep: 400 });
        this._tone({ freq: 440, end: 220, dur: 0.05, gain: 0.09 * p, type: 'square' });
        break;
      }
      case 'heavy':
        this._tone({ freq: 90, end: 30, dur: 0.28, gain: 0.42 * p, type: 'sine' });
        this._noiseBurst({ dur: 0.2, freq: 1200, q: 0.6, gain: 0.22 * p, sweep: 200 });
        this._tone({ freq: 620, end: 120, dur: 0.16, gain: 0.08, type: 'triangle' });
        break;
      case 'guard':
        this._tone({ freq: 900, end: 500, dur: 0.1, gain: 0.13, type: 'triangle' });
        this._noiseBurst({ dur: 0.07, freq: 4200, q: 2, gain: 0.1 });
        break;
      case 'dodge':
        this._noiseBurst({ dur: 0.25, freq: 500, q: 0.8, gain: 0.12, sweep: 1800 });
        break;
      case 'special': {
        this._tone({ freq: 90, end: 600, dur: 0.5, gain: 0.16, type: 'sawtooth', filter: 1800 });
        this._noiseBurst({ dur: 0.5, freq: 600, q: 0.7, gain: 0.2, sweep: 4000 });
        setTimeout(() => {
          if (!this.ctx) return;
          this._tone({ freq: 70, end: 26, dur: 0.7, gain: 0.5, type: 'sine' });
          this._noiseBurst({ dur: 0.6, freq: 1800, q: 0.5, gain: 0.24, sweep: 120 });
        }, 250);
        break;
      }
      case 'spawn':
        this._tone({ freq: 60, end: 140, dur: 0.7, gain: 0.18, type: 'sawtooth', filter: 600 });
        this._noiseBurst({ dur: 0.7, freq: 300, q: 0.5, gain: 0.12, sweep: 1800 });
        break;
      case 'death':
        this._tone({ freq: 260, end: 40, dur: 0.6, gain: 0.18, type: 'sawtooth', filter: 1200 });
        this._noiseBurst({ dur: 0.4, freq: 800, q: 0.6, gain: 0.1, sweep: 100 });
        break;
      case 'pickup':
        this._tone({ freq: 880, end: 1320, dur: 0.2, gain: 0.12, type: 'sine' });
        this._tone({ freq: 1320, end: 1760, dur: 0.3, gain: 0.08, type: 'sine', when: 0.09 });
        break;
      case 'ui':
        this._tone({ freq: 520, end: 700, dur: 0.07, gain: 0.06, type: 'triangle' });
        break;
      case 'deny':
        this._tone({ freq: 180, end: 120, dur: 0.12, gain: 0.1, type: 'square' });
        break;
      case 'wave':
        this._tone({ freq: 110, end: 220, dur: 0.5, gain: 0.1, type: 'sawtooth', filter: 800 });
        break;
      case 'victory':
        [0, 0.16, 0.32, 0.52].forEach((w, i) => this._tone({ freq: [D5, F5, A5, D5 * 2][i], end: [D5, F5, A5, D5 * 2][i], dur: 0.4, gain: 0.1, type: 'triangle', when: w }));
        break;
      default: break;
    }
  }
}
