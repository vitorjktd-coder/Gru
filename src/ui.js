import * as THREE from 'three';

const $ = (id) => document.getElementById(id);
const _p = new THREE.Vector3();

export class UI {
  constructor(camera) {
    this.camera = camera;
    this.el = {
      app: $('app'),
      hud: $('hud'),
      loading: $('loading'),
      loadFill: $('load-fill'),
      loadStatus: $('load-status'),
      title: $('title'),
      select: $('select'),
      pause: $('pause'),
      help: $('help'),
      credits: $('credits'),
      settings: $('settings'),
      gameover: $('gameover'),
      victory: $('victory'),
      healthFill: $('health-fill'),
      healthLag: $('health-lag'),
      meterFill: $('meter-fill'),
      meterText: $('meter-text'),
      meterShell: document.querySelector('.meter-shell'),
      playerCard: document.querySelector('.player-card'),
      fighterName: $('fighter-name'),
      fighterStyle: $('fighter-style'),
      fighterKanji: $('fighter-kanji'),
      specialName: $('special-name'),
      specialReady: $('special-ready'),
      pips: $('special-pips'),
      score: $('score'),
      highscore: $('highscore'),
      wave: $('wave-label'),
      enemies: $('enemies-left'),
      combo: $('combo'),
      comboCount: $('combo-count'),
      comboLabel: $('combo-label'),
      comboMult: $('combo-mult'),
      banner: $('banner'),
      bannerKicker: $('banner-kicker'),
      bannerTitle: $('banner-title'),
      bannerSub: $('banner-sub'),
      bossBar: $('boss-bar'),
      bossName: $('boss-name'),
      bossPct: $('boss-pct'),
      bossFill: $('boss-fill'),
      toast: $('toast'),
      hitFlash: $('hit-flash'),
      slowmo: $('slowmo'),
      touch: $('touch'),
      debug: $('debug'),
      mute: $('btn-mute'),
      goWave: $('go-wave'),
      goScore: $('go-score'),
      goCombo: $('go-combo'),
      goTime: $('go-time'),
      vicWave: $('vic-wave'),
      vicScore: $('vic-score'),
      vicCombo: $('vic-combo'),
      vicTime: $('vic-time'),
    };
    for (let i = 0; i < 10; i++) {
      const i2 = document.createElement('i');
      this.el.pips.appendChild(i2);
    }
    this.pips = [...this.el.pips.children];
    this.bannerTimer = null;
    this.toastTimer = null;
    this.flashTimer = null;
    this.comboTimer = null;
    this._lastCombo = 0;
    this.highscore = this._loadHigh();
    this.setHigh(this.highscore);
  }

  _loadHigh() {
    try { return Number(localStorage.getItem('crimson-lotus-highscore-v1') || 0) || 0; } catch { return 0; }
  }

  setHigh(v) {
    this.highscore = Math.max(this.highscore || 0, v || 0);
    try { localStorage.setItem('crimson-lotus-highscore-v1', String(this.highscore)); } catch {}
    this.el.highscore.textContent = String(this.highscore).padStart(6, '0');
  }

  hideAllScreens() {
    for (const k of ['loading', 'title', 'select', 'pause', 'help', 'credits', 'settings', 'gameover', 'victory']) {
      this.el[k].classList.add('is-hidden');
    }
  }

  setFighter(entry) {
    if (!entry) return;
    if (this.el.fighterName) this.el.fighterName.textContent = entry.name;
    if (this.el.fighterStyle) this.el.fighterStyle.textContent = entry.style;
    if (this.el.fighterKanji) this.el.fighterKanji.textContent = entry.kanji;
    if (this.el.specialName) this.el.specialName.textContent = entry.specialName;
    if (this.el.playerCard) {
      this.el.playerCard.style.setProperty('--fighter-accent', entry.accent);
      this.el.playerCard.style.setProperty('--fighter-accent2', entry.accent2);
    }
  }

  show(id) {
    this.el[id]?.classList.remove('is-hidden');
  }

  hide(id) {
    this.el[id]?.classList.add('is-hidden');
  }

  setLoading(frac, text) {
    this.el.loadFill.style.width = `${Math.round(frac * 100)}%`;
    if (text) this.el.loadStatus.textContent = text;
  }

  showHUD(v) {
    this.el.hud.classList.toggle('is-hidden', !v);
  }

  setHealth(frac) {
    const f = Math.max(0, Math.min(1, frac));
    this.el.healthFill.style.transform = `scaleX(${f})`;
    this.el.healthLag.style.transform = `scaleX(${f})`;
    document.body.classList.toggle('low-health', f < 0.28);
  }

  setMeter(v) {
    const f = Math.max(0, Math.min(1, v / 100));
    this.el.meterFill.style.transform = `scaleX(${f})`;
    this.el.meterText.textContent = `${Math.round(f * 100)}%`;
    this.el.meterShell.classList.toggle('full', f >= 0.999);
    const lit = Math.round(f * 10);
    this.pips.forEach((p, i) => p.classList.toggle('on', i < lit));
    this.el.specialReady.textContent = f >= 0.999 ? 'READY · Q' : 'CHARGING';
    this.el.specialReady.classList.toggle('ready', f >= 0.999);
  }

  setScore(v) {
    this.el.score.textContent = String(Math.max(0, Math.floor(v))).padStart(6, '0');
    if (v > this.highscore) this.setHigh(v);
  }

  setWave(n, total = 5, hostiles = 0) {
    this.el.wave.textContent = `WAVE ${String(n).padStart(2, '0')}`;
    this.el.enemies.textContent = `${hostiles} HOSTILE${hostiles === 1 ? '' : 'S'}`;
  }

  showBoss(show, name = 'SHADOW EMPRESS', frac = 1) {
    this.el.bossBar.classList.toggle('is-hidden', !show);
    if (name) this.el.bossName.textContent = name;
    this.setBoss(frac);
  }

  setBoss(frac) {
    const f = Math.max(0, Math.min(1, frac));
    this.el.bossFill.style.transform = `scaleX(${f})`;
    this.el.bossPct.textContent = `${Math.round(f * 100)}%`;
  }

  showCombo(n, mult) {
    if (n <= 0) { this.hideCombo(); return; }
    this.el.combo.classList.add('visible');
    this.el.comboCount.textContent = String(n);
    this.el.comboLabel.textContent = n === 1 ? 'HIT' : 'HITS';
    this.el.comboMult.textContent = `×${mult.toFixed(1)}`;
    if (n !== this._lastCombo) {
      this.el.combo.classList.remove('pop');
      void this.el.combo.offsetWidth;
      this.el.combo.classList.add('pop');
      this._lastCombo = n;
    }
  }

  hideCombo() {
    this.el.combo.classList.remove('visible');
    this._lastCombo = 0;
  }

  banner(kicker, title, sub, dur = 2.4) {
    clearTimeout(this.bannerTimer);
    this.el.bannerKicker.textContent = kicker;
    this.el.bannerTitle.textContent = title;
    this.el.bannerSub.textContent = sub || '';
    this.el.banner.classList.add('visible');
    this.bannerTimer = setTimeout(() => this.el.banner.classList.remove('visible'), dur * 1000);
  }

  hideBanner() {
    clearTimeout(this.bannerTimer);
    this.el.banner.classList.remove('visible');
  }

  toast(text, dur = 1.6) {
    clearTimeout(this.toastTimer);
    this.el.toast.textContent = text;
    this.el.toast.classList.add('visible');
    this.toastTimer = setTimeout(() => this.el.toast.classList.remove('visible'), dur * 1000);
  }

  hitFlash() {
    this.el.hitFlash.classList.add('on');
    clearTimeout(this.flashTimer);
    this.flashTimer = setTimeout(() => this.el.hitFlash.classList.remove('on'), 70);
  }

  slowmo(on) {
    this.el.slowmo.classList.toggle('on', !!on);
  }

  damageNumber(worldPos, text, kind = '', camera = this.camera) {
    _p.copy(worldPos).project(camera);
    if (_p.z > 1 || _p.z < -1) return;
    const x = (_p.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-_p.y * 0.5 + 0.5) * window.innerHeight;
    if (x < -60 || x > window.innerWidth + 60 || y < -60 || y > window.innerHeight + 60) return;
    const el = document.createElement('div');
    el.className = `damage-number ${kind}`;
    el.textContent = text;
    el.style.left = `${x + (Math.random() - 0.5) * 20}px`;
    el.style.top = `${y}px`;
    this.el.app.appendChild(el);
    setTimeout(() => el.remove(), 820);
  }

  setMute(muted) {
    this.el.mute.classList.toggle('sound-off', muted);
    this.el.mute.classList.toggle('sound-on', !muted);
    this.el.mute.textContent = muted ? '×' : '♪';
  }

  setTouch(v) {
    this.el.touch.classList.toggle('is-hidden', !v);
  }

  showGameOver(stats) {
    this.el.goWave.textContent = stats.wave;
    this.el.goScore.textContent = stats.score.toLocaleString();
    this.el.goCombo.textContent = stats.bestCombo;
    this.el.goTime.textContent = stats.time;
    this.show('gameover');
  }

  showVictory(stats) {
    this.el.vicWave.textContent = stats.wave;
    this.el.vicScore.textContent = stats.score.toLocaleString();
    this.el.vicCombo.textContent = stats.bestCombo;
    this.el.vicTime.textContent = stats.time;
    this.show('victory');
  }

  debug(text) {
    this.el.debug.textContent = text;
  }

  setDebugVisible(v) {
    this.el.debug.classList.toggle('is-hidden', !v);
  }
}
