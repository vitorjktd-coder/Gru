// Procedural Web Audio score and a layered cinematic combat sound design.
// No external audio assets: every hit, riser, taiko and reverb tail is built
// from oscillators and filtered noise at runtime.

const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);
// D minor-ish palette
const D2 = NOTE(38), F2 = NOTE(41), G2 = NOTE(43), A2 = NOTE(45), C3 = NOTE(48), D3 = NOTE(50);
const D4 = NOTE(62), F4 = NOTE(65), A4 = NOTE(69), C5 = NOTE(72), D5 = NOTE(74), E5 = NOTE(76), F5 = NOTE(77), A5 = NOTE(81);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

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
    this._paused = false;
    this.reverb = null;
    this.reverbSend = null;
    this.reverbWet = null;
    this.sfxWet = null;
    this.limiter = null;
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
    this.master.gain.value = this.muted ? 0 : this._paused ? 0.55 : 0.85;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 24;
    comp.ratio.value = 5;
    comp.attack.value = 0.005;
    comp.release.value = 0.24;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 0;
    limiter.ratio.value = 18;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.14;
    this.limiter = limiter;
    this.master.connect(comp).connect(limiter).connect(ctx.destination);

    // A generated hall impulse gives every impact a cinematic tail without
    // shipping an audio file.
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this._makeImpulse(2.2, 2.5);
    this.reverbWet = ctx.createGain();
    this.reverbWet.gain.value = 0.17;
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 1;
    this.reverb.connect(this.reverbWet).connect(this.master);
    this.reverbSend.connect(this.reverb);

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
    this.sfxWet = ctx.createGain();
    this.sfxWet.gain.value = 0.16;
    this.sfxBus.connect(this.sfxWet).connect(this.reverbSend);

    // dotted delay for arps
    this.delay = ctx.createDelay(1.2);
    this.delay.delayTime.value = 0.28;
    const fb = ctx.createGain(); fb.gain.value = 0.28;
    const wet = ctx.createGain(); wet.gain.value = 0.3;
    const dlp = ctx.createBiquadFilter(); dlp.type = 'highpass'; dlp.frequency.value = 420;
    this.delay.connect(dlp).connect(fb).connect(this.delay);
    dlp.connect(wet).connect(this.musicBus);
    this.delayWet = wet;

    this.noise = this._makeNoise(3.2);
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

  _makeImpulse(seconds, decay) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const white = Math.random() * 2 - 1;
        last = last * 0.93 + white * 0.07;
        const attack = Math.min(1, i / (ctx.sampleRate * 0.012));
        d[i] = (white * 0.62 + last * 0.38) * Math.pow(1 - t, decay) * attack;
      }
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
    const g = ctx.createGain(); g.gain.value = 0.026;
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
    const bg = ctx.createGain(); bg.gain.value = 0.0032;
    bz.connect(bg).connect(this.master); bz.start();
    // distant market crowd
    const crowd = ctx.createBufferSource();
    crowd.buffer = this.noise; crowd.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 460; bp.Q.value = 0.7;
    const cg = ctx.createGain(); cg.gain.value = 0.011;
    const clfo = ctx.createOscillator(); clfo.type = 'sine'; clfo.frequency.value = 0.063;
    const clg = ctx.createGain(); clg.gain.value = 0.006;
    clfo.connect(clg).connect(cg.gain);
    crowd.connect(bp).connect(cg).connect(this.master);
    crowd.start(); clfo.start();
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) {
      const level = m ? 0 : this._paused ? 0.55 : 0.85;
      this.master.gain.setTargetAtTime(level, this.ctx.currentTime, 0.05);
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  setPaused(paused) {
    this._paused = !!paused;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : paused ? 0.55 : 0.85, t, 0.08);
    if (this._musicFilter) {
      const f = paused ? 620 : this.intensity >= 2 ? 3200 : this.intensity <= 0 ? 850 : 1900;
      this._musicFilter.frequency.setTargetAtTime(f, t, 0.14);
    }
  }

  startMusic() {
    if (!this.ctx || this.musicOn) return;
    this.musicOn = true;
    this.nextTime = this.ctx.currentTime + 0.08;
    this.step = 0;
    this.master.gain.setTargetAtTime(this.muted ? 0 : this._paused ? 0.55 : 0.85, this.ctx.currentTime, 0.2);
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
      const f = this._paused ? 620 : v >= 2 ? 3200 : v <= 0 ? 850 : 1900;
      this._musicFilter.frequency.setTargetAtTime(f, this.ctx.currentTime, 0.8);
    }
    if (this.musicBus) this.musicBus.gain.setTargetAtTime(v >= 2 ? 0.46 : 0.36, this.ctx.currentTime, 0.8);
  }

  duckMusic(amount = 0.4, seconds = 0.9) {
    if (!this.ctx || !this.musicBus) return;
    const t = this.ctx.currentTime;
    const base = this.intensity >= 2 ? 0.46 : 0.36;
    this.musicBus.gain.cancelScheduledValues(t);
    this.musicBus.gain.setTargetAtTime(base * amount, t, 0.04);
    this.musicBus.gain.setTargetAtTime(base, t + seconds, 0.35);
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

    // boss bell + taiko heartbeat
    if (boss && (s === 0 || s === 10)) this._bell(t, bar % 2 ? A4 : D5, 0.035);
    if (boss && (s === 0 || s === 8)) this._taikoAt(t, s === 0 ? 0.2 : 0.12);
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
  _taikoAt(t, v) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(96, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.2);
    const g = this._env(t, 0.003, 0.32, v);
    o.connect(g).connect(this.musicBus);
    o.start(t); o.stop(t + 0.36);
    const n = ctx.createBufferSource(); n.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 210; f.Q.value = 0.7;
    const ng = this._env(t, 0.002, 0.18, v * 0.55);
    n.connect(f).connect(ng).connect(this.musicBus);
    n.start(t, Math.random() * 2); n.stop(t + 0.2);
  }

  // ---------- routing ----------
  _route(node, { pan = 0, wet = 0.16 } = {}) {
    if (!this.ctx) return;
    let out = node;
    if (pan && this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = clamp(pan, -1, 1);
      out.connect(p);
      out = p;
    }
    out.connect(this.sfxBus);
    if (wet > 0) {
      const w = this.ctx.createGain();
      w.gain.value = wet;
      out.connect(w).connect(this.reverbSend);
    }
  }

  // ---------- SFX primitives ----------
  _noiseBurst({ dur = 0.2, freq = 1200, q = 0.9, type = 'bandpass', gain = 0.2, sweep = null, when = 0, pan = 0, wet = 0.16 }) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime + when;
    const n = ctx.createBufferSource(); n.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(60, sweep), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    n.connect(f).connect(g);
    this._route(g, { pan, wet });
    const offset = Math.random() * Math.max(0.01, this.noise.duration - dur - 0.1);
    n.start(t, offset); n.stop(t + dur + 0.03);
  }

  _tone({ freq = 200, end = 50, dur = 0.16, gain = 0.2, type = 'sine', when = 0, filter = 0, pan = 0, wet = 0.14 }) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, end), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = o;
    if (filter) {
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = filter;
      o.connect(f); node = f;
    }
    node.connect(g);
    this._route(g, { pan, wet });
    o.start(t); o.stop(t + dur + 0.03);
  }

  _boom(when = 0, gain = 0.45, pan = 0) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(96, t);
    o.frequency.exponentialRampToValueAtTime(24, t + 0.72);
    const g = this._env(t, 0.004, 0.82, gain);
    o.connect(g);
    this._route(g, { pan, wet: 0.3 });
    o.start(t); o.stop(t + 0.9);
    this._noiseBurst({ dur: 0.34, freq: 320, q: 0.6, gain: gain * 0.5, sweep: 80, when, pan, wet: 0.26 });
  }

  _riser(when = 0, dur = 0.48, gain = 0.18, pan = 0) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime + when;
    const n = ctx.createBufferSource(); n.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.1;
    f.frequency.setValueAtTime(260, t);
    f.frequency.exponentialRampToValueAtTime(6200, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.86);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    n.connect(f).connect(g);
    this._route(g, { pan, wet: 0.3 });
    n.start(t, Math.random() * 1.4); n.stop(t + dur + 0.04);

    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(70, t);
    o.frequency.exponentialRampToValueAtTime(540, t + dur);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1500;
    const og = this._env(t, dur * 0.7, dur * 0.35, gain * 0.45);
    o.connect(lp).connect(og);
    this._route(og, { pan, wet: 0.24 });
    o.start(t); o.stop(t + dur + 0.05);
  }

  _gong(when = 0, freq = D3, gain = 0.18, pan = 0, dur = 1.8) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime + when;
    const ratios = [1, 2.01, 2.98, 4.07, 5.42];
    const amps = [1, 0.5, 0.32, 0.18, 0.1];
    for (let i = 0; i < ratios.length; i++) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = freq * ratios[i];
      const g = this._env(t, 0.003, dur * (1 - i * 0.13), gain * amps[i]);
      o.connect(g);
      this._route(g, { pan, wet: 0.38 });
      o.start(t); o.stop(t + dur + 0.1);
    }
  }

  _metal(when = 0, freq = 1800, gain = 0.12, pan = 0) {
    const ctx = this.ctx; if (!ctx) return;
    this._noiseBurst({ dur: 0.16, freq, q: 5, gain, sweep: freq * 0.7, when, pan, wet: 0.2 });
    this._tone({ freq: freq * 0.8, end: freq * 0.55, dur: 0.13, gain: gain * 0.55, type: 'square', when, filter: 5200, pan, wet: 0.14 });
  }

  _shimmer(when = 0, base = D5, gain = 0.06, pan = 0) {
    for (let i = 0; i < 3; i++) {
      const f = base * [1, 1.5, 2][i];
      this._tone({ freq: f, end: f * 1.003, dur: 0.7 + i * 0.2, gain: gain / (i + 1), type: 'sine', when: when + i * 0.035, pan, wet: 0.45 });
    }
  }

  _horn(when = 0, freq = D3, gain = 0.08, dur = 0.8, pan = 0) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime + when;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.09);
    g.gain.setValueAtTime(gain, t + dur * 0.7);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1100; f.Q.value = 1.2;
    for (const det of [-6, 0, 7]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = freq; o.detune.value = det;
      o.connect(f); o.start(t); o.stop(t + dur + 0.05);
    }
    f.connect(g);
    this._route(g, { pan, wet: 0.24 });
  }

  // ---------- SFX ----------
  sfx(name, opt = {}) {
    if (!this.ctx || this.muted) return;
    const p = opt.power ?? 1;
    const pan = opt.pan ?? 0;
    switch (name) {
      case 'whoosh':
        this._noiseBurst({ dur: 0.16, freq: 900 + Math.random() * 500, q: 1.4, gain: 0.11, sweep: 240, pan, wet: 0.1 });
        this._tone({ freq: 210, end: 120, dur: 0.08, gain: 0.025, type: 'sine', pan, wet: 0.06 });
        break;
      case 'hit': {
        const f = 120 + Math.random() * 40;
        this._tone({ freq: f, end: 42, dur: 0.17, gain: 0.32 * p, type: 'sine', pan, wet: 0.08 });
        this._noiseBurst({ dur: 0.11, freq: 1900 + Math.random() * 700, q: 0.8, gain: 0.17 * p, sweep: 420, pan, wet: 0.12 });
        this._tone({ freq: 520 + Math.random() * 180, end: 240, dur: 0.06, gain: 0.07 * p, type: 'triangle', pan, wet: 0.06 });
        if (opt.crit) this._metal(0.01, 2400, 0.07 * p, pan);
        break;
      }
      case 'heavy':
        this._boom(0, 0.45 * p, pan);
        this._noiseBurst({ dur: 0.22, freq: 1400, q: 0.7, gain: 0.24 * p, sweep: 180, pan, wet: 0.22 });
        this._tone({ freq: 180, end: 60, dur: 0.2, gain: 0.16 * p, type: 'square', filter: 900, pan, wet: 0.12 });
        this._metal(0.02, 1600 + Math.random() * 500, 0.09 * p, pan);
        break;
      case 'guard':
        this._metal(0, 2600, 0.13 * p, pan);
        this._tone({ freq: 1200, end: 700, dur: 0.09, gain: 0.1 * p, type: 'triangle', pan, wet: 0.14 });
        this._noiseBurst({ dur: 0.07, freq: 4200, q: 2, gain: 0.1 * p, pan, wet: 0.12 });
        break;
      case 'dodge':
        this._noiseBurst({ dur: 0.25, freq: 500, q: 0.8, gain: 0.12, sweep: 1800, pan, wet: 0.1 });
        this._tone({ freq: 160, end: 90, dur: 0.12, gain: 0.035, type: 'sine', pan, wet: 0.06 });
        break;
      case 'step':
        // Weighted footfall: a short cloth/rain scuff over a low body thump.
        this._noiseBurst({ dur: 0.06, freq: 520 + Math.random() * 220, q: 0.8, gain: 0.032 * p, sweep: 150, pan, wet: 0.05 });
        this._tone({ freq: 92 + Math.random() * 26, end: 48, dur: 0.075, gain: 0.028 * p, type: 'sine', pan, wet: 0.04 });
        break;
      case 'special':
        this.duckMusic(0.35, 0.95);
        this._riser(0, 0.42, 0.2, pan);
        this._tone({ freq: 70, end: 180, dur: 0.45, gain: 0.1, type: 'sawtooth', filter: 900, pan, wet: 0.3 });
        this._gong(0.05, opt.dark ? NOTE(38) : D3, 0.07, pan, 1.2);
        break;
      case 'specialHit':
        this._boom(0, 0.6 * p, pan);
        this._noiseBurst({ dur: 0.7, freq: 2200, q: 0.5, gain: 0.3 * p, sweep: 100, pan, wet: 0.38 });
        this._gong(0, opt.dark ? NOTE(38) : D3, 0.19, pan, 2.0);
        this._shimmer(0.02, opt.dark ? NOTE(62) : D5, 0.08, pan);
        this._metal(0, 900, 0.1, pan);
        break;
      case 'spawn':
        this._tone({ freq: 60, end: 140, dur: 0.7, gain: 0.18, type: 'sawtooth', filter: 600, pan, wet: 0.26 });
        this._noiseBurst({ dur: 0.7, freq: 300, q: 0.5, gain: 0.12, sweep: 1800, pan, wet: 0.28 });
        this._boom(0.02, 0.12, pan);
        break;
      case 'death':
        this._tone({ freq: 260, end: 40, dur: 0.65, gain: 0.18, type: 'sawtooth', filter: 1200, pan, wet: 0.2 });
        this._noiseBurst({ dur: 0.45, freq: 700, q: 0.6, gain: 0.12, sweep: 80, pan, wet: 0.2 });
        this._boom(0.05, 0.2 * p, pan);
        break;
      case 'pickup':
        this._tone({ freq: 880, end: 880, dur: 0.2, gain: 0.1, type: 'sine', when: 0, pan, wet: 0.3 });
        this._tone({ freq: 1320, end: 1320, dur: 0.28, gain: 0.075, type: 'sine', when: 0.08, pan, wet: 0.34 });
        this._tone({ freq: 1760, end: 1760, dur: 0.34, gain: 0.05, type: 'sine', when: 0.16, pan, wet: 0.38 });
        this._shimmer(0.12, 1760, 0.03, pan);
        break;
      case 'ui':
        this._tone({ freq: 620, end: 760, dur: 0.055, gain: 0.05, type: 'triangle', wet: 0.05 });
        this._noiseBurst({ dur: 0.035, freq: 3400, q: 2, gain: 0.025, wet: 0.03 });
        break;
      case 'uiBack':
        this._tone({ freq: 420, end: 300, dur: 0.075, gain: 0.045, type: 'triangle', wet: 0.05 });
        break;
      case 'hover':
        this._tone({ freq: 880, end: 980, dur: 0.035, gain: 0.018, type: 'sine', wet: 0.03 });
        break;
      case 'deny':
        this._tone({ freq: 180, end: 110, dur: 0.14, gain: 0.1, type: 'square', wet: 0.08 });
        this._tone({ freq: 92, end: 70, dur: 0.16, gain: 0.08, type: 'sawtooth', filter: 500, wet: 0.1 });
        break;
      case 'wave':
        this._boom(0, 0.22, pan);
        this._noiseBurst({ dur: 0.25, freq: 220, q: 0.7, gain: 0.18, sweep: 90, wet: 0.2 });
        this._gong(0.12, NOTE(38), 0.12, pan, 1.8);
        this._horn(0.18, NOTE(45), 0.06, 0.7, pan);
        break;
      case 'boss':
        this._boom(0, 0.5, pan);
        this._gong(0, NOTE(38), 0.22, pan, 2.4);
        this._riser(0, 0.5, 0.15, pan);
        this._horn(0.15, NOTE(38), 0.1, 1.2, pan);
        this._shimmer(0.3, NOTE(62), 0.06, pan);
        break;
      case 'waveClear':
        this._gong(0, NOTE(50), 0.13, pan, 1.5);
        this._tone({ freq: D5, end: D5, dur: 0.5, gain: 0.07, type: 'triangle', wet: 0.35 });
        this._tone({ freq: F5, end: F5, dur: 0.55, gain: 0.06, type: 'triangle', when: 0.1, wet: 0.35 });
        this._tone({ freq: A5, end: A5, dur: 0.65, gain: 0.05, type: 'triangle', when: 0.2, wet: 0.38 });
        break;
      case 'fight':
        this._boom(0, 0.32, pan);
        this._gong(0, NOTE(38), 0.14, pan, 1.8);
        this._horn(0.1, NOTE(45), 0.08, 0.9, pan);
        this._riser(0.1, 0.4, 0.12, pan);
        break;
      case 'select':
        this._tone({ freq: 660, end: 990, dur: 0.16, gain: 0.07, type: 'triangle', wet: 0.2 });
        this._tone({ freq: 1320, end: 1320, dur: 0.4, gain: 0.045, type: 'sine', when: 0.07, wet: 0.3 });
        break;
      case 'victory':
        [0, 0.16, 0.32, 0.52].forEach((w, i) => {
          const f = [D5, F5, A5, D5 * 2][i];
          this._tone({ freq: f, end: f, dur: 0.4, gain: 0.1, type: 'triangle', when: w, wet: 0.3 });
        });
        this._gong(0.05, NOTE(50), 0.16, pan, 2.4);
        this._shimmer(0.24, D5, 0.07, pan);
        this._boom(0, 0.2, pan);
        break;
      case 'gameover':
        this.duckMusic(0.2, 1.4);
        this._tone({ freq: 110, end: 42, dur: 1.4, gain: 0.16, type: 'sawtooth', filter: 700, wet: 0.35 });
        this._gong(0, NOTE(38), 0.16, pan, 2.4);
        this._noiseBurst({ dur: 1.1, freq: 420, q: 0.6, gain: 0.08, sweep: 90, wet: 0.4 });
        break;
      case 'bossDown':
        this._boom(0, 0.55, pan);
        this._gong(0, NOTE(38), 0.22, pan, 2.6);
        this._noiseBurst({ dur: 1.1, freq: 1800, q: 0.5, gain: 0.2, sweep: 80, wet: 0.42 });
        this._shimmer(0.15, NOTE(62), 0.08, pan);
        break;
      default: break;
    }
  }
}
