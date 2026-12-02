export class AudioEngine {
  constructor () {
    this.ctx = null
    this.master = null
    this.reverb = null
    this.noiseBuffer = null
    this.ambience = null
    this.volume = 0.72
    this.stepTimer = 0
    this.enabled = false
  }

  async init () {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') await this.ctx.resume()
      return
    }
    const Ctx = window.AudioContext || window.webkitAudioContext
    if (!Ctx) return
    this.ctx = new Ctx()
    const comp = this.ctx.createDynamicsCompressor()
    comp.threshold.value = -14
    comp.knee.value = 18
    comp.ratio.value = 7
    comp.attack.value = 0.003
    comp.release.value = 0.22
    this.master = this.ctx.createGain()
    this.master.gain.value = this.volume
    this.master.connect(comp)
    comp.connect(this.ctx.destination)
    this.reverb = this.ctx.createConvolver()
    this.reverb.buffer = this.makeImpulse(2.8, 2.4)
    const wet = this.ctx.createGain()
    wet.gain.value = 0.16
    this.reverb.connect(wet)
    wet.connect(this.master)
    this.noiseBuffer = this.makeNoise(2.5)
    this.enabled = true
  }

  makeImpulse (seconds, decay) {
    const rate = this.ctx.sampleRate
    const len = Math.floor(rate * seconds)
    const buffer = this.ctx.createBuffer(2, len, rate)
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch)
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay)
      }
    }
    return buffer
  }

  makeNoise (seconds) {
    const rate = this.ctx.sampleRate
    const len = Math.floor(rate * seconds)
    const buffer = this.ctx.createBuffer(1, len, rate)
    const data = buffer.getChannelData(0)
    let last = 0
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1
      last = last * 0.18 + white * 0.82
      data[i] = last
    }
    return buffer
  }

  setVolume (v) {
    this.volume = v
    if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05)
  }

  noise (duration, { gain = 0.2, type = 'bandpass', freq = 700, q = 0.8, attack = 0.001, decay = 0.15, reverb = 0.1, pan = 0, delay = 0 } = {}) {
    if (!this.ctx) return
    const t0 = this.ctx.currentTime + delay
    const src = this.ctx.createBufferSource()
    src.buffer = this.noiseBuffer
    const filter = this.ctx.createBiquadFilter()
    filter.type = type
    filter.frequency.value = freq
    filter.Q.value = q
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0.0001, t0)
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + attack)
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration)
    const p = this.ctx.createStereoPanner()
    p.pan.value = pan
    src.connect(filter)
    filter.connect(g)
    g.connect(p)
    p.connect(this.master)
    if (reverb > 0 && this.reverb) {
      const send = this.ctx.createGain()
      send.gain.value = reverb
      p.connect(send)
      send.connect(this.reverb)
    }
    src.start(t0)
    src.stop(t0 + duration + 0.05)
  }

  tone (freq, duration, { gain = 0.1, type = 'sine', slide = 0, delay = 0, attack = 0.002, pan = 0, reverb = 0 } = {}) {
    if (!this.ctx) return
    const t0 = this.ctx.currentTime + delay
    const osc = this.ctx.createOscillator()
    osc.type = type
    osc.frequency.setValueAtTime(freq, t0)
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t0 + duration)
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0.0001, t0)
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + attack)
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration)
    const p = this.ctx.createStereoPanner()
    p.pan.value = pan
    osc.connect(g)
    g.connect(p)
    p.connect(this.master)
    if (reverb > 0 && this.reverb) {
      const send = this.ctx.createGain()
      send.gain.value = reverb
      p.connect(send)
      send.connect(this.reverb)
    }
    osc.start(t0)
    osc.stop(t0 + duration + 0.05)
  }

  shot (rifle, distance = 0, pan = 0) {
    if (!this.ctx) return
    const near = Math.max(0.12, 1 - distance / 340)
    const g = 0.42 * near
    this.noise(0.34, { gain: g, type: 'lowpass', freq: 2600 - distance * 3, q: 0.5, reverb: 0.6, pan })
    this.noise(0.09, { gain: g * 0.8, type: 'highpass', freq: 450, q: 0.3, reverb: 0.1, pan })
    this.tone(95, 0.32, { gain: 0.34 * near, type: 'sine', slide: -55, pan, reverb: 0.4 })
    this.tone(58, 0.48, { gain: 0.2 * near, type: 'triangle', slide: -22, pan, reverb: 0.7 })
    if (rifle?.boltAction) setTimeout(() => this.bolt(), 240)
  }

  suppressedShot () {
    if (!this.ctx) return
    this.noise(0.09, { gain: 0.11, type: 'lowpass', freq: 1500, q: 0.6 })
    this.tone(110, 0.09, { gain: 0.1, slide: -60 })
  }

  bolt () {
    if (!this.ctx) return
    this.noise(0.045, { gain: 0.13, type: 'bandpass', freq: 2400, q: 2.6 })
    setTimeout(() => this.noise(0.035, { gain: 0.1, type: 'bandpass', freq: 3300, q: 2 }), 95)
    setTimeout(() => this.noise(0.05, { gain: 0.12, type: 'bandpass', freq: 1600, q: 2 }), 190)
  }

  reload (stage = 0) {
    if (!this.ctx) return
    if (stage === 0) {
      this.noise(0.06, { gain: 0.14, type: 'bandpass', freq: 900, q: 1.5 })
      this.tone(160, 0.05, { gain: 0.05, type: 'square' })
    } else if (stage === 1) {
      this.noise(0.06, { gain: 0.12, type: 'bandpass', freq: 1600, q: 2 })
      setTimeout(() => this.noise(0.06, { gain: 0.16, type: 'bandpass', freq: 720, q: 1.6 }), 120)
    } else {
      this.noise(0.045, { gain: 0.16, type: 'bandpass', freq: 2700, q: 2.2 })
      setTimeout(() => this.bolt(), 70)
    }
  }

  empty () {
    if (!this.ctx) return
    this.noise(0.035, { gain: 0.12, type: 'bandpass', freq: 3200, q: 3 })
  }

  impact (distance = 0, pan = 0) {
    if (!this.ctx) return
    const near = Math.max(0.05, 1 - distance / 260)
    this.noise(0.09, { gain: 0.16 * near, type: 'bandpass', freq: 800, q: 0.8, pan, reverb: 0.3 })
    this.tone(240, 0.06, { gain: 0.06 * near, type: 'triangle', slide: -160, pan })
  }

  hit (headshot = false) {
    if (!this.ctx) return
    this.tone(headshot ? 1630 : 1050, 0.07, { gain: 0.1, type: 'sine', slide: headshot ? 260 : 0 })
    if (headshot) setTimeout(() => this.tone(2080, 0.12, { gain: 0.07, type: 'sine', slide: 120 }), 55)
  }

  kill () {
    if (!this.ctx) return
    this.tone(520, 0.1, { gain: 0.07, type: 'triangle', slide: 230 })
    setTimeout(() => this.tone(780, 0.16, { gain: 0.055, type: 'triangle' }), 90)
  }

  explosion (distance = 0, pan = 0) {
    if (!this.ctx) return
    const near = Math.max(0.08, 1 - distance / 420)
    this.noise(1.4, { gain: 0.48 * near, type: 'lowpass', freq: 520, q: 0.55, reverb: 0.9, pan })
    this.noise(0.18, { gain: 0.38 * near, type: 'bandpass', freq: 1500, q: 0.4, pan })
    this.tone(54, 1.5, { gain: 0.4 * near, type: 'sine', slide: -22, pan, reverb: 0.6 })
  }

  alert () {
    if (!this.ctx) return
    this.tone(540, 0.08, { gain: 0.05, type: 'square' })
    setTimeout(() => this.tone(420, 0.1, { gain: 0.045, type: 'square' }), 100)
  }

  objective () {
    if (!this.ctx) return
    this.tone(600, 0.13, { gain: 0.07, type: 'sine' })
    setTimeout(() => this.tone(900, 0.18, { gain: 0.065, type: 'sine' }), 110)
    setTimeout(() => this.tone(1200, 0.25, { gain: 0.05, type: 'sine' }), 230)
  }

  missionComplete () {
    if (!this.ctx) return
    if (this.ambience?.group) this.ambience.group.gain.setTargetAtTime(0.015, this.ctx.currentTime, 1)
    const notes = [440, 554, 659, 880]
    notes.forEach((f, i) => setTimeout(() => this.tone(f, 0.4, { gain: 0.07, type: 'triangle', reverb: 0.3 }), i * 170))
  }

  fail () {
    if (!this.ctx) return
    this.tone(180, 0.7, { gain: 0.12, type: 'sawtooth', slide: -90, reverb: 0.4 })
    this.tone(112, 1.1, { gain: 0.1, type: 'sine', slide: -40 })
  }

  click () {
    if (!this.ctx) return
    this.noise(0.025, { gain: 0.05, type: 'bandpass', freq: 2800, q: 3 })
    this.tone(880, 0.035, { gain: 0.025, type: 'square' })
  }

  step (running = false) {
    if (!this.ctx) return
    this.noise(0.075, { gain: running ? 0.075 : 0.042, type: 'lowpass', freq: 520, q: 0.6, reverb: 0.05 })
    this.noise(0.03, { gain: running ? 0.035 : 0.02, type: 'highpass', freq: 1700, q: 0.5 })
  }

  thunder (delay = 0) {
    if (!this.ctx) return
    this.noise(2.4, { gain: 0.32, type: 'lowpass', freq: 220, q: 0.5, reverb: 1.0, attack: 0.08, delay })
    this.noise(0.9, { gain: 0.2, type: 'lowpass', freq: 480, q: 0.4, delay: delay + 0.1, reverb: 0.8 })
    this.tone(38, 2.7, { gain: 0.16, type: 'sine', slide: -10, delay, reverb: 0.5 })
  }

  startAmbience (weather) {
    if (!this.ctx) return
    this.stopAmbience()
    const t = this.ctx.currentTime
    const group = this.ctx.createGain()
    group.gain.setValueAtTime(0.0001, t)
    group.gain.exponentialRampToValueAtTime(0.75, t + 1.4)
    group.connect(this.master)

    const wind = this.ctx.createBufferSource()
    wind.buffer = this.noiseBuffer
    wind.loop = true
    const windFilter = this.ctx.createBiquadFilter()
    windFilter.type = 'lowpass'
    windFilter.frequency.value = weather === 'storm' ? 920 : 460
    windFilter.Q.value = 0.5
    const windGain = this.ctx.createGain()
    windGain.gain.value = weather === 'storm' ? 0.12 : 0.055
    const lfo = this.ctx.createOscillator()
    lfo.frequency.value = 0.08
    const lfoGain = this.ctx.createGain()
    lfoGain.gain.value = weather === 'storm' ? 0.04 : 0.018
    lfo.connect(lfoGain)
    lfoGain.connect(windGain.gain)
    wind.connect(windFilter)
    windFilter.connect(windGain)
    windGain.connect(group)
    wind.start()
    lfo.start()

    let rain = null
    if (weather === 'storm') {
      rain = this.ctx.createBufferSource()
      rain.buffer = this.noiseBuffer
      rain.loop = true
      const hp = this.ctx.createBiquadFilter()
      hp.type = 'highpass'
      hp.frequency.value = 1200
      const rg = this.ctx.createGain()
      rg.gain.value = 0.055
      rain.connect(hp)
      hp.connect(rg)
      rg.connect(group)
      rain.start()
    }

    this.ambience = { group, nodes: [wind, lfo, rain].filter(Boolean) }
  }

  stopAmbience () {
    if (!this.ambience) return
    try {
      this.ambience.group.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.3)
      setTimeout(() => {
        for (const n of this.ambience?.nodes || []) { try { n.stop() } catch {} }
      }, 900)
    } catch {}
    this.ambience = null
  }
}
