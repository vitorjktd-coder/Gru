import * as THREE from 'three';
import { Fighter } from './character.js';
import { getCharacter } from './roster.js';

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
const ARENA = { minX: -9.45, maxX: 9.45, minZ: -10.1, maxZ: 12.7 };

const WAVES = [
  { total: 3, hp: 52, speed: 3.02, dmg: 7, maxActive: 3, name: 'SHADOW BLOSSOM CLAN', elite: 0 },
  { total: 4, hp: 62, speed: 3.14, dmg: 8, maxActive: 3, name: 'THE MARKET RUNS RED', elite: 0 },
  { total: 5, hp: 72, speed: 3.26, dmg: 9, maxActive: 4, name: 'BLADES IN THE RAIN', elite: 1 },
  { total: 6, hp: 82, speed: 3.34, dmg: 10, maxActive: 4, name: 'NO WAY BACK', elite: 2 },
  { total: 3, hp: 320, speed: 3.22, dmg: 15, maxActive: 3, name: 'THE SHADOW EMPRESS', elite: 2, boss: true },
];

const LIGHT_CHAIN = [
  { clip: 'Combo_01', dmg: 9, range: 2.58, arc: 1.65, hitAt: 0.39, lunge: 2.6, cancel: 0.4, knock: 2.4, hitstop: 0.035, shake: 0.14 },
  { clip: 'Combo_02', dmg: 11, range: 2.7, arc: 1.7, hitAt: 0.42, lunge: 2.8, cancel: 0.42, knock: 2.8, hitstop: 0.04, shake: 0.17 },
  { clip: 'Combo_03', dmg: 14, range: 2.82, arc: 1.8, hitAt: 0.45, lunge: 3.0, cancel: 0.45, knock: 3.4, hitstop: 0.05, shake: 0.22 },
  { clip: 'Combo_04', dmg: 21, range: 2.85, arc: 1.85, hitAt: 0.44, lunge: 3.7, cancel: 0.52, knock: 6.8, launch: true, hitstop: 0.085, shake: 0.38 },
];
const HEAVY = { clip: 'Combo_03_1', dmg: 27, range: 3.08, arc: 1.95, hitAt: 0.48, lunge: 3.2, cancel: 0.62, knock: 7.5, launch: false, heavy: true, hitstop: 0.09, shake: 0.42 };
const FINISHER = { clip: 'Combo_04_1', dmg: 34, range: 3.18, arc: 2.05, hitAt: 0.47, lunge: 3.9, cancel: 0.66, knock: 9.5, launch: true, heavy: true, hitstop: 0.11, shake: 0.55 };
const SPECIAL = { clip: 'Skill_01', dmg: 48, radius: 6.6, hitAt: 0.37, hitstop: 0.12, shake: 1.0 };
const DODGE_TIME = 0.62;

export class Game {
  constructor({ scene, camera, templates, roster, character, world, effects, audio, ui }) {
    this.scene = scene;
    this.camera = camera;
    this.templates = templates || {};
    this.template = this.templates.mai || Object.values(this.templates)[0];
    this.roster = roster && roster.length ? roster : [getCharacter('mai')];
    this.playerEntry = this.roster.find((c) => c.id === character) || this.roster[0];
    this.world = world;
    this.effects = effects;
    this.audio = audio;
    this.ui = ui;

    this.state = 'boot';
    this.time = 0;
    this.elapsed = 0;
    this.runTime = 0;
    this.titleAngle = Math.PI + 0.72;
    this.victoryAngle = 0;
    this.fovKick = 0;
    this.trauma = 0;
    this.hitStop = 0;
    this.slowmo = 0;
    this.input = { moveX: 0, moveZ: 0, run: false, guard: false };
    this.touchMove = { x: 0, y: 0 };
    this.enemies = [];
    this.pickups = [];
    this.attackers = new Set();
    this.boss = null;
    this.combo = 0;
    this.comboTimer = 0;
    this.comboMult = 1;
    this.bestCombo = 0;
    this.score = 0;
    this.wave = 1;
    this.waveCfg = WAVES[0];
    this.waveTotal = 0;
    this.spawned = 0;
    this.spawnTimer = 0;
    this.waveActive = false;
    this.waveTransition = 0;
    this.pendingVictory = 0;
    this.deathT = 0;
    this.victoryT = 0;
    this.victoryShown = false;
    this.kills = 0;
    this.shakeSeed = Math.random() * 100;

    this.player = this.makePlayer(this.playerEntry);
    this.charKey = new THREE.PointLight(0xfff2e0, 6, 8, 2);
    this.charFill = new THREE.PointLight(0x86b8ff, 2, 11, 2);
    this.scene.add(this.charKey, this.charFill);
    this.placePreview();
    this.state = 'title';
    this.ui.showHUD(false);
    this.ui.setFighter(this.playerEntry);
    this.ui.setHealth(1);
    this.ui.setMeter(0);
    this.ui.setScore(0);
  }

  makePlayer(entry = this.playerEntry) {
    const tpl = this.templates[entry.template] || this.template;
    const f = new Fighter(tpl, this.scene, {
      team: 'player',
      name: entry.name,
      maxHp: entry.maxHp,
      speed: entry.speed,
      healthBar: false,
      tint: entry.tint,
      glow: entry.glow,
      scale: entry.scale,
      modelYaw: entry.modelYaw,
      position: new THREE.Vector3(0, 0, 6.8),
    });
    f.entry = entry;
    f.power = entry.power ?? 1;
    f.meterGain = entry.meterGain ?? 1;
    f.moves = entry.moves || null;
    f.specialMove = entry.special || {};
    f.play('Stage_Idle', { fade: 0, restart: true });
    f.meter = 0;
    f.state = 'idle';
    f.dead = false;
    f.attack = null;
    f.buffer = null;
    f.bufferT = 0;
    f.comboStep = 0;
    f.comboExpire = 0;
    f.invuln = 0;
    f.hurtT = 0;
    f.downT = 0;
    f.getupT = 0;
    f.guardHitT = 0;
    f.dodgeDir = new THREE.Vector3(0, 0, 1);
    f.vel = new THREE.Vector3();
    f.knock = new THREE.Vector3();
    f.stepDist = 0;
    f.stepLast = null;
    f.hp = f.maxHp;
    return f;
  }

  setCharacter(id, { silent = false, preview = true } = {}) {
    const entry = this.roster.find((c) => c.id === id) || getCharacter(id);
    if (!entry) return;
    if (this.playerEntry && this.playerEntry.id === entry.id && this.player) return;
    if (this.player) this.player.remove();
    this.playerEntry = entry;
    this.player = this.makePlayer(entry);
    this.ui.setFighter(entry);
    if (preview) this.placePreview();
    if (!silent) this.audio.sfx('select');
  }

  placePreview() {
    const p = this.player;
    p.root.position.set(1.7, 0, 2.1);
    p.setFacingDir(new THREE.Vector3(-0.42, 0, -0.9).normalize());
    p.play('Stage_Idle', { fade: 0, restart: true });
    p.state = 'idle';
    p.dead = false;
    p.hp = p.maxHp;
    p.root.visible = true;
    p.root.scale.setScalar(1);
    p.vel.set(0, 0, 0);
  }

  startRun() {
    this.ui.hideAllScreens();
    this.ui.showHUD(true);
    this.ui.setTouch(this.isTouch);
    this.ui.setFighter(this.playerEntry);
    this.audio.setPaused(false);
    this.audio.startMusic();
    this.audio.setIntensity(1);
    this.audio.sfx('fight');
    this.resetRun();
    this.state = 'playing';
    this.ui.banner('WAVE 01', 'SHADOW BLOSSOM CLAN', 'THE NIGHT MARKET IS HERS', 2.4);
    this.beginWave(1, 1.4);
  }

  resetRun() {
    for (const e of this.enemies) e.f.remove();
    this.enemies.length = 0;
    for (const p of this.pickups) this.scene.remove(p.group);
    this.pickups.length = 0;
    this.attackers.clear();
    this.boss = null;
    this.combo = 0;
    this.comboTimer = 0;
    this.comboMult = 1;
    this.bestCombo = 0;
    this.score = 0;
    this.wave = 1;
    this.spawned = 0;
    this.waveActive = false;
    this.waveTransition = 0;
    this.pendingVictory = 0;
    this.deathT = 0;
    this.victoryT = 0;
    this.victoryShown = false;
    this.kills = 0;
    this.runTime = 0;
    this.hitStop = 0;
    this.slowmo = 0;
    this.trauma = 0;
    this.time = 0;
    // Drop the previous camera anchor so a fresh run snaps behind the player
    // instead of sweeping through the model during the first frames.
    this.camBase = null;
    const p = this.player;
    p.hp = p.maxHp;
    p.meter = 0;
    p.state = 'idle';
    p.dead = false;
    p.invuln = 0;
    p.attack = null;
    p.buffer = null;
    p.bufferT = 0;
    p.comboStep = 0;
    p.comboExpire = 0;
    p.hurtT = 0;
    p.downT = 0;
    p.getupT = 0;
    p.guardHitT = 0;
    p.vel.set(0, 0, 0);
    p.knock.set(0, 0, 0);
    p.stepDist = 0;
    p.stepLast = null;
    p.root.position.set(0, 0, 6.8);
    p.root.scale.setScalar(1);
    p.root.visible = true;
    p.setFacingDir(new THREE.Vector3(0, 0, -1));
    p.play('Stage_Idle', { fade: 0, restart: true });
    this.ui.hideCombo();
    this.ui.showBoss(false);
    this.ui.setHealth(1);
    this.ui.setMeter(0);
    this.ui.setScore(0);
    this.ui.setWave(1, 5, 0);
    this.ui.slowmo(false);
  }

  returnToTitle() {
    this.resetRun();
    this.state = 'title';
    this.placePreview();
    this.ui.hideAllScreens();
    this.ui.show('title');
    this.ui.showHUD(false);
    this.audio.setPaused(false);
    this.audio.setIntensity(0.35);
    this.ui.slowmo(false);
  }

  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.input.guard = false;
    this.ui.show('pause');
    this.audio.setPaused(true);
    this.audio.setIntensity(0.3);
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.ui.hide('pause');
    this.audio.setPaused(false);
    this.audio.setIntensity(this.boss ? 2 : 1);
  }

  setMove(x, z) {
    const len = Math.hypot(x, z);
    if (len > 1) { x /= len; z /= len; }
    this.input.moveX = x;
    this.input.moveZ = z;
  }

  setRun(v) { this.input.run = !!v; }
  setGuard(v) {
    if (!v && this.input.guard && this.player.state === 'guard') {
      this.player.state = 'idle';
      this.player.play('Stage_Idle', { fade: 0.15 });
    }
    this.input.guard = !!v;
  }

  requestAttack(type = 'light') {
    if (this.state !== 'playing') return;
    const p = this.player;
    if (p.dead || p.state === 'hurt' || p.state === 'down' || p.state === 'getup' || p.state === 'dodge' || p.state === 'special') return;
    if (p.state === 'attack') {
      p.buffer = type;
      p.bufferT = 0.5;
      return;
    }
    if (p.state === 'guard' && this.input.guard) {
      p.state = 'idle';
      this.input.guard = false;
    }
    let step = 0;
    if (p.comboExpire > 0) step = p.comboStep % 4;
    if (type === 'heavy') this.startPlayerAttack('heavy', step);
    else this.startPlayerAttack('light', step);
  }

  requestDodge() {
    if (this.state !== 'playing') return;
    const p = this.player;
    if (p.dead || p.state === 'hurt' || p.state === 'down' || p.state === 'getup' || p.state === 'dodge' || p.state === 'special') return;
    if (p.state === 'attack' && p.attack && !p.attack.hitDone) return;
    let dir = new THREE.Vector3(this.input.moveX, 0, this.input.moveZ);
    if (dir.lengthSq() < 0.01) dir.copy(p.facing).negate();
    dir.normalize();
    p.dodgeDir.copy(dir);
    p.state = 'dodge';
    p.attack = null;
    p.buffer = null;
    p.invuln = 0.46;
    p.dodgeT = 0;
    p.play('Roll', { fade: 0.08, restart: true });
    this.audio.sfx('dodge');
    this.effects.smoke(p.root.position.clone().setY(0.25), { color: 0x7d8299, count: 4, spread: 0.7, dur: 0.7 });
  }

  requestSpecial() {
    if (this.state !== 'playing') return;
    const p = this.player;
    if (p.dead || p.state === 'hurt' || p.state === 'down' || p.state === 'getup' || p.state === 'dodge' || p.state === 'special') return;
    if (p.meter < 99.5) {
      this.ui.toast(`${this.playerEntry.specialName} NOT READY`);
      this.audio.sfx('deny');
      return;
    }
    const sp = { ...SPECIAL, ...(p.specialMove || {}) };
    p.meter = 0;
    p.invuln = 1.5;
    p.state = 'special';
    p.attack = { ...sp, type: 'special', step: 0, hitDone: false, heavy: true };
    p.play(sp.clip || SPECIAL.clip, { fade: 0.1, restart: true });
    this.ui.setMeter(0);
    this.ui.slowmo(true);
    this.slowmo = 0.75;
    this.fovKick = 9;
    this.addShake(0.7);
    this.audio.sfx('special', { dark: this.playerEntry.id !== 'mai' });
    const theme = sp.theme || {};
    this.effects.light(p.root.position.clone().setY(1.2), { color: theme.light ?? 0xff5a2e, intensity: 160, dur: 0.5 });
  }

  update(dt) {
    this.elapsed += dt;
    if (this.state === 'title') this.updateTitle(dt);
    else if (this.state === 'playing') this.updatePlaying(dt);
    else if (this.state === 'victory') this.updateVictory(dt);
    else if (this.state === 'gameover') this.updateGameOver(dt);
  }

  updatePlaying(dt) {
    const p = this.player;
    this.runTime += dt;
    this.fovKick *= Math.exp(-5.5 * dt);
    this.trauma = Math.max(0, this.trauma - dt * 2.1);

    if (p.dead) {
      this.deathT += dt;
      p.update(dt, this.elapsed);
      this.updatePlayCamera(dt, 48, 3.9);
      if (this.deathT > 2.05) this.enterGameOver();
      return;
    }

    let sim = dt;
    if (this.hitStop > 0) {
      this.hitStop -= dt;
      sim = dt * 0.09;
    }
    if (this.slowmo > 0) {
      this.slowmo -= dt;
      sim *= 0.5;
      if (this.slowmo <= 0) this.ui.slowmo(false);
    }
    this.time += sim;

    this.updatePlayer(sim);
    this.updateEnemies(sim);
    this.separate();
    this.updatePickups(dt);
    this.updateWaveLogic(dt);

    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.resetCombo();
    }
    if (this.pendingVictory > 0) {
      this.pendingVictory -= dt;
      if (this.pendingVictory <= 0) this.enterVictory();
    }

    if (this.boss && !this.boss.dead) {
      this.ui.setBoss(this.boss.hp / this.boss.maxHp);
    }

    this.updatePlayCamera(dt, 48, 3.9);
  }

  updateTitle(dt) {
    this.titleAngle += dt * 0.1;
    const p = this.player;
    p.update(dt, this.elapsed);
    const char = p.root.position;
    const a = this.titleAngle;
    const r = 5.0;
    const cam = new THREE.Vector3(
      char.x + Math.sin(a) * r,
      2.0 + Math.sin(a * 0.7) * 0.12,
      char.z + Math.cos(a) * r
    );
    const right = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a));
    const look = char.clone().addScaledVector(right, -1.18);
    look.y = 1.08;
    this.camera.position.lerp(cam, 1 - Math.exp(-3.2 * dt));
    this.camera.lookAt(look);
    this.camera.fov = damp(this.camera.fov, 40, 4, dt);
    this.camera.updateProjectionMatrix();
    this.camBase = this.camera.position.clone();
    this.camLook = look;
    this.updateCharLights();
  }

  updateVictory(dt) {
    this.victoryT += dt;
    this.victoryAngle += dt * 0.32;
    this.player.update(dt, this.elapsed);
    const p = this.player.root.position;
    const look = new THREE.Vector3(p.x, 1.18, p.z);
    const r = 4.6;
    const cam = new THREE.Vector3(p.x + Math.sin(this.victoryAngle) * r, 2.0, p.z + Math.cos(this.victoryAngle) * r);
    this.camBase = this.camBase || cam.clone();
    this.camBase.lerp(cam, 1 - Math.exp(-2.6 * dt));
    this.camera.position.copy(this.camBase);
    this.camera.lookAt(look);
    this.camera.fov = damp(this.camera.fov, 42, 3, dt);
    this.camera.updateProjectionMatrix();
    this.ui.setScore(this.score);
    if (this.victoryT > 3.4 && !this.victoryShown) {
      this.victoryShown = true;
      this.ui.slowmo(false);
      this.ui.setHigh(this.score);
      this.ui.showVictory(this.stats());
      this.ui.showHUD(false);
    }
  }

  updateGameOver(dt) {
    this.deathT += dt;
    this.player.update(dt, this.elapsed);
    const p = this.player.root.position;
    const cam = new THREE.Vector3(p.x * 0.7 + 1.0, 2.35, p.z + 5.4);
    this.camBase = this.camBase || cam.clone();
    this.camBase.lerp(cam, 1 - Math.exp(-2.2 * dt));
    this.camera.position.copy(this.camBase);
    this.camera.lookAt(p.x, 0.55, p.z - 0.4);
    this.camera.fov = damp(this.camera.fov, 38, 2.5, dt);
    this.camera.updateProjectionMatrix();
  }

  updatePlayCamera(dt, fovTarget = 48, speed = 3.8) {
    const p = this.player.root.position;
    const shake = this.trauma * this.trauma;
    const sx = (Math.sin(this.elapsed * 71.3 + this.shakeSeed) * 0.55 + Math.sin(this.elapsed * 37.1) * 0.45) * shake * 0.32;
    const sy = (Math.sin(this.elapsed * 63.7 + 2.1) * 0.55 + Math.cos(this.elapsed * 41.9) * 0.45) * shake * 0.26;
    const desired = new THREE.Vector3(p.x * 0.64 + sx, 3.0 + sy, p.z + 5.6);
    if (!this.camBase) this.camBase = desired.clone();
    this.camBase.lerp(desired, 1 - Math.exp(-speed * dt));
    this.camera.position.copy(this.camBase);
    const look = new THREE.Vector3(p.x * 0.9 + sx * 0.5, 1.34 + sy * 0.4, p.z - 1.05);
    this.camera.lookAt(look);
    this.camera.fov = damp(this.camera.fov, fovTarget + this.fovKick, 4.5, dt);
    this.camera.updateProjectionMatrix();
    this.updateCharLights();
  }

  updateCharLights() {
    const p = this.player.root.position;
    const cam = this.camera.position;
    let dx = cam.x - p.x;
    let dz = cam.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.001) { dx = 0; dz = 1; } else { dx /= d; dz /= d; }
    if (this.charKey) {
      this.charKey.position.set(p.x + dx * 1.9 + 0.55, 3.0, p.z + dz * 1.9 + 0.35);
      this.charFill.position.set(p.x - dx * 2.8 - 0.5, 1.7, p.z - dz * 2.8 - 0.35);
    }
  }

  updatePlayer(dt) {
    const p = this.player;
    p.invuln = Math.max(0, p.invuln - dt);
    if (p.bufferT > 0) { p.bufferT -= dt; if (p.bufferT <= 0) p.buffer = null; }
    if (p.comboExpire > 0) { p.comboExpire -= dt; if (p.comboExpire <= 0) p.comboStep = 0; }

    if (p.state === 'dead') { p.update(dt, this.elapsed); return; }

    const moving = Math.hypot(this.input.moveX, this.input.moveZ) > 0.08;
    const moveDir = new THREE.Vector3(this.input.moveX, 0, this.input.moveZ);
    if (moving) moveDir.normalize();

    if (p.state === 'hurt') {
      p.hurtT -= dt;
      p.root.position.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(Math.exp(-7 * dt));
      if (p.hurtT <= 0) {
        p.state = 'idle';
        p.play('Stage_Idle', { fade: 0.16 });
      }
    } else if (p.state === 'down') {
      p.downT += dt;
      p.root.position.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(Math.exp(-6 * dt));
      if (p.downT > 1.18) {
        p.state = 'getup';
        p.getupT = 1.0;
        p.invuln = Math.max(p.invuln, 0.95);
        p.play('Down_Recovery', { fade: 0.1, restart: true });
      }
    } else if (p.state === 'getup') {
      p.getupT -= dt;
      if (p.getupT <= 0) {
        p.state = 'idle';
        p.play('Stage_Idle', { fade: 0.16 });
      }
    } else if (p.state === 'dodge') {
      p.dodgeT += dt;
      const k = clamp(p.dodgeT / DODGE_TIME, 0, 1);
      const sp = 10.5 * (p.speed / 4.4) * (1 - k * 0.68);
      p.root.position.addScaledVector(p.dodgeDir, sp * dt);
      if (p.dodgeT >= DODGE_TIME * 0.85) {
        p.state = 'idle';
        p.play('Stage_Idle', { fade: 0.18 });
      }
    } else if (p.state === 'guard') {
      if (!this.input.guard) {
        p.state = 'idle';
        p.play('Stage_Idle', { fade: 0.14 });
      } else {
        if (p.guardHitT > 0) {
          p.guardHitT -= dt;
          if (p.guardHitT <= 0) p.play('Guard', { fade: 0.12, restart: true });
        } else if (p.currentName !== 'Guard') {
          p.play('Guard', { fade: 0.12 });
        }
        const target = this.nearestEnemy(p.root.position, 7);
        if (target) p.faceTowards(target.f.root.position);
        if (moving) p.root.position.addScaledVector(moveDir, p.speed * 0.352 * dt);
      }
    } else if (p.state === 'attack') {
      const dur = p.current ? p.current.getClip().duration : 0.8;
      const n = p.current ? clamp(p.current.time / dur, 0, 1) : 0;
      if (n < 0.34) p.root.position.addScaledVector(p.facing, p.attack.lunge * dt);
      p.root.position.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(Math.exp(-10 * dt));
      if (p.buffer && n >= p.attack.cancel && n < 0.94) {
        const nextType = p.buffer;
        const nextStep = (p.attack.step + 1) % 4;
        p.buffer = null;
        this.startPlayerAttack(nextType, nextStep);
        return;
      }
      if (n >= 0.995) {
        if (p.buffer) {
          const nextType = p.buffer;
          const nextStep = (p.attack.step + 1) % 4;
          p.buffer = null;
          this.startPlayerAttack(nextType, nextStep);
          return;
        }
        this.finishPlayerAttack();
        return;
      }
    } else if (p.state === 'special') {
      const dur = p.current ? p.current.getClip().duration : 1.333;
      const n = p.current ? clamp(p.current.time / dur, 0, 1) : 0;
      p.root.position.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(Math.exp(-9 * dt));
      if (n >= 0.995) {
        p.state = 'idle';
        p.attack = null;
        p.play('Stage_Idle', { fade: 0.18 });
        this.ui.slowmo(false);
        this.slowmo = 0;
        return;
      }
    } else {
      // idle / locomotion
      if (this.input.guard) {
        p.state = 'guard';
        p.play('Guard', { fade: 0.12, restart: true });
      } else if (moving) {
        const sp = p.speed * (this.input.run ? 1.48 : 0.875);
        p.vel.copy(moveDir).multiplyScalar(sp);
        p.setFacingDir(moveDir);
        p.state = 'move';
        p.play(this.input.run ? 'Run' : 'Walk', { fade: 0.14, timeScale: this.input.run ? 1.28 : 1.12 });
        p.root.position.addScaledVector(p.vel, dt);
      } else {
        p.vel.set(0, 0, 0);
        p.state = 'idle';
        if (p.currentName !== 'Stage_Idle') p.play('Stage_Idle', { fade: 0.18 });
        const target = this.nearestEnemy(p.root.position, 7.2);
        if (target && !this.touchMove.x) p.faceTowards(target.f.root.position);
      }
    }

    clampXZ(p.root.position);
    this.updateFootsteps(dt);
    p.update(dt, this.elapsed);
    this.checkPlayerAttack();
  }

  updateFootsteps(dt) {
    const p = this.player;
    if (!p.stepLast) p.stepLast = p.root.position.clone();
    const moving = !p.dead && (
      p.state === 'move' ||
      (p.state === 'guard' && Math.hypot(this.input.moveX, this.input.moveZ) > 0.08)
    );
    if (!moving) {
      p.stepDist = 0;
      p.stepLast.copy(p.root.position);
      return;
    }
    const d = Math.hypot(p.root.position.x - p.stepLast.x, p.root.position.z - p.stepLast.z);
    p.stepLast.copy(p.root.position);
    p.stepDist += d;
    const run = this.input.run;
    const stride = run ? 1.18 : 0.84;
    if (p.stepDist >= stride) {
      p.stepDist = 0;
      this.audio.sfx('step', { power: run ? 1.15 : 0.8 });
    }
  }

  checkPlayerAttack() {
    const p = this.player;
    if (!p.attack) return;
    if (p.state !== 'attack' && p.state !== 'special') return;
    const dur = p.current ? p.current.getClip().duration : 1;
    const n = p.current ? clamp(p.current.time / dur, 0, 1) : 0;
    if (!p.attack.hitDone && n >= p.attack.hitAt) {
      p.attack.hitDone = true;
      if (p.state === 'special') this.doSpecialHit();
      else this.doPlayerHit();
    }
  }

  startPlayerAttack(type, step = 0) {
    const p = this.player;
    const moves = p.moves || null;
    let data;
    if (type === 'heavy') {
      data = p.comboExpire > 0 && p.comboStep >= 2
        ? (moves?.finisher || FINISHER)
        : (moves?.heavy || HEAVY);
      p.comboStep = 0;
      p.comboExpire = 0;
    } else {
      data = (moves?.light || LIGHT_CHAIN)[((step % 4) + 4) % 4];
    }
    data = { ...data, dmg: Math.max(1, Math.round(data.dmg * (p.power ?? 1))) };
    p.state = 'attack';
    p.attack = { ...data, type, step, hitDone: false };
    p.vel.set(0, 0, 0);
    const target = this.nearestEnemy(p.root.position, 5.4);
    if (target) p.faceTowards(target.f.root.position);
    p.play(data.clip, { fade: type === 'heavy' ? 0.1 : 0.075, restart: true });
    this.audio.sfx('whoosh');
  }

  finishPlayerAttack() {
    const p = this.player;
    const wasHeavy = p.attack && p.attack.type === 'heavy';
    const step = p.attack ? p.attack.step : 0;
    p.attack = null;
    p.state = 'idle';
    if (wasHeavy) {
      p.comboStep = 0;
      p.comboExpire = 0;
    } else {
      p.comboStep = (step + 1) % 4;
      p.comboExpire = 0.9;
    }
    p.play('Stage_Idle', { fade: 0.18 });
  }

  doPlayerHit() {
    const p = this.player;
    const data = p.attack;
    if (!data) return;
    const origin = p.root.position.clone();
    const hitBase = origin.clone().addScaledVector(p.facing, 0.8).setY(1.2);
    let hitAny = false;
    for (const e of this.enemies) {
      if (e.dead || e.spawning > 0 || e.state === 'down') continue;
      const dx = e.f.root.position.x - origin.x;
      const dz = e.f.root.position.z - origin.z;
      const d = Math.hypot(dx, dz);
      if (d > data.range + e.f.radius) continue;
      const dot = (dx / Math.max(0.001, d)) * p.facing.x + (dz / Math.max(0.001, d)) * p.facing.z;
      if (dot < Math.cos(data.arc * 0.5)) continue;
      this.damageEnemy(e, data.dmg, { heavy: !!data.heavy, launch: !!data.launch, crit: !!data.heavy || !!data.launch, from: origin });
      hitAny = true;
    }
    const accentHex = parseInt(this.playerEntry.accent.replace('#', ''), 16);
    const heavyColor = this.playerEntry.id === 'mai' ? 0xff7a2e : accentHex;
    this.effects.slash(hitBase, p.yaw, {
      color: data.launch ? 0xffc24a : data.heavy ? heavyColor : accentHex,
      size: data.launch ? 1.12 : data.heavy ? 1.0 : 0.82,
      dur: data.heavy ? 0.2 : 0.15,
    });
    this.effects.sparkBurst(hitBase, {
      count: data.heavy ? 24 : 12,
      color: data.launch ? 0xffc75a : 0xff9a6a,
      power: data.heavy ? 1.3 : 0.9,
      spread: 4.2,
    });
    this.effects.flash(hitBase, { color: 0xffd7a0, size: data.heavy ? 1.7 : 1.05, dur: 0.12 });
    this.addShake(data.shake + (hitAny ? 0.12 : 0));
    this.audio.sfx(data.heavy ? 'heavy' : 'hit', {
      power: data.heavy ? 1.2 : 0.85,
      pan: this.panFor(hitBase),
      crit: !!data.launch,
    });
    if (hitAny) {
      this.hitStop = Math.max(this.hitStop, data.hitstop);
      this.fovKick = Math.max(this.fovKick, data.heavy ? 4.5 : 1.8);
    }
  }

  doSpecialHit() {
    const p = this.player;
    const data = p.attack;
    if (!data) return;
    const pos = p.root.position.clone();
    const center = pos.clone().setY(1.15);
    const theme = data.theme || p.specialMove?.theme || {};
    this.effects.special(pos, theme);
    this.effects.slash(center.clone().addScaledVector(p.facing, 0.9), p.yaw, {
      color: theme.accent ?? 0xffe08a, size: 3.4, dur: 0.35,
    });
    let hitAny = false;
    for (const e of this.enemies) {
      if (e.dead || e.spawning > 0) continue;
      const d = Math.hypot(e.f.root.position.x - pos.x, e.f.root.position.z - pos.z);
      if (d <= (data.radius ?? SPECIAL.radius)) {
        const dir = e.f.root.position.clone().sub(pos).setY(0).normalize();
        e.vel.copy(dir).multiplyScalar(7.5);
        this.damageEnemy(e, data.dmg, { heavy: true, launch: true, crit: true, from: pos, noKnock: true });
        hitAny = true;
      }
    }
    this.ui.hitFlash();
    this.hitStop = 0.13;
    this.fovKick = 10;
    this.audio.sfx('specialHit', { dark: this.playerEntry.id !== 'mai', pan: this.panFor(pos) });
    if (hitAny) this.effects.light(center, { color: theme.light ?? 0xff5a2e, intensity: 160, dur: 0.5 });
  }

  updateEnemies(dt) {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      e.invuln = Math.max(0, (e.invuln || 0) - dt);
      if (e.dead) {
        e.deadT += dt;
        e.f.update(dt, this.elapsed);
        if (e.deadT > 2.1) {
          e.f.root.position.y -= dt * 0.42;
          e.f.blob.material.opacity = Math.max(0, 0.5 - (e.deadT - 2.1) * 0.4);
        }
        if (e.deadT > 3.15) {
          e.f.remove();
          this.enemies.splice(i, 1);
        }
        continue;
      }

      if (e.spawning > 0) {
        e.spawning -= dt;
        const k = 1 - clamp(e.spawning / e.spawnTotal, 0, 1);
        e.f.root.scale.setScalar(0.25 + 0.75 * (k * k * (3 - 2 * k)));
        e.f.update(dt, this.elapsed);
        if (e.spawning <= 0) {
          e.f.root.scale.setScalar(1);
          e.state = 'idle';
          e.f.play('Battle_Idle', { fade: 0.12 });
          e.cooldown = 0.9 + Math.random() * 0.9;
        }
        continue;
      }

      e.cooldown = Math.max(0, e.cooldown - dt);
      if (e.state === 'hurt') {
        e.hurtT -= dt;
        e.f.root.position.addScaledVector(e.vel, dt);
        e.vel.multiplyScalar(Math.exp(-7.5 * dt));
        e.f.update(dt, this.elapsed);
        if (e.hurtT <= 0) {
          e.state = 'idle';
          e.f.play('Battle_Idle', { fade: 0.18 });
        }
      } else if (e.state === 'down') {
        e.downT += dt;
        e.f.root.position.addScaledVector(e.vel, dt);
        e.vel.multiplyScalar(Math.exp(-6 * dt));
        e.f.update(dt, this.elapsed);
        if (e.downT > 1.15) {
          e.state = 'getup';
          e.getupT = 0.92;
          e.invuln = 0.9;
          e.f.play('KD_Recovery', { fade: 0.1, restart: true });
        }
      } else if (e.state === 'getup') {
        e.getupT -= dt;
        e.f.update(dt, this.elapsed);
        if (e.getupT <= 0) {
          e.state = 'idle';
          e.f.play('Battle_Idle', { fade: 0.16 });
          e.cooldown = 0.6 + Math.random() * 0.8;
        }
      } else if (e.state === 'attack') {
        if (!e.attack) {
          e.state = 'idle';
          this.releaseToken(e);
          e.f.play('Battle_Idle', { fade: 0.16 });
          continue;
        }
        e.attackT += dt;
        const dir = new THREE.Vector3().subVectors(this.player.root.position, e.f.root.position).setY(0);
        if (dir.lengthSq() > 0.01) dir.normalize();
        if (e.attackT < 0.26) e.f.root.position.addScaledVector(dir, e.attack.lunge * dt);
        e.f.faceTowards(this.player.root.position);
        e.f.update(dt, this.elapsed);
        const dur = e.f.current ? e.f.current.getClip().duration : 1;
        const n = e.f.current ? clamp(e.f.current.time / dur, 0, 1) : 0;
        if (!e.attack.hitDone && n >= e.attack.hitAt) {
          e.attack.hitDone = true;
          const dx = this.player.root.position.x - e.f.root.position.x;
          const dz = this.player.root.position.z - e.f.root.position.z;
          const d = Math.hypot(dx, dz);
          if (d <= e.attack.range + 0.5) {
            this.damagePlayer(e.attack.dmg, e.f.root.position, { launch: !!e.attack.launch, heavy: !!e.attack.heavy });
          }
          if (e.attack.aoe) this.effects.ring(e.f.root.position, { color: 0xff7040, scale: 3.2, dur: 0.38 });
        }
        if (n >= 0.995) this.endEnemyAttack(e);
      } else {
        this.updateEnemyAI(e, dt);
        e.f.update(dt, this.elapsed);
      }

      e.f.hp = e.hp;
      clampXZ(e.f.root.position);
    }
  }

  updateEnemyAI(e, dt) {
    const player = this.player;
    const px = player.root.position.x, pz = player.root.position.z;
    const ex = e.f.root.position.x, ez = e.f.root.position.z;
    const dx = px - ex, dz = pz - ez;
    const d = Math.hypot(dx, dz);
    e.f.faceTowards(player.root.position);

    e.slot += dt * (e.boss ? 0.14 : 0.34) * e.strafe;
    const ang = (e.slotBase || 0) + Math.sin(e.slot * 0.85) * (e.boss ? 0.25 : 0.62);
    const radius = e.boss ? 2.75 : 2.55 + (e.elite ? 0.16 : 0) + (e.slotBias || 0) * 0.7;
    const desired = new THREE.Vector3(
      px + Math.sin(ang) * radius,
      0,
      pz - Math.cos(ang) * radius
    );
    if (d > 6.2) desired.set(px + (dx / Math.max(d, 0.01)) * 2.6, 0, pz + (dz / Math.max(d, 0.01)) * 2.6);
    const to = new THREE.Vector3().subVectors(desired, e.f.root.position).setY(0);
    const toDist = to.length();
    const move = new THREE.Vector3();
    if (toDist > 0.35) move.copy(to).normalize().multiplyScalar(e.speed * (d > 6.2 ? 1.35 : 1));
    // keep spacing from the rest of the pack
    for (const o of this.enemies) {
      if (o === e || o.dead || o.spawning > 0) continue;
      const ox = e.f.root.position.x - o.f.root.position.x;
      const oz = e.f.root.position.z - o.f.root.position.z;
      const od = Math.hypot(ox, oz);
      if (od < 1.15 && od > 0.001) {
        const push = (1.15 - od) / 1.15;
        move.x += (ox / od) * push * e.speed * 1.2;
        move.z += (oz / od) * push * e.speed * 1.2;
      }
    }
    if (move.lengthSq() > 0.001) {
      e.vel.lerp(move, 1 - Math.exp(-7 * dt));
      e.f.root.position.addScaledVector(e.vel, dt);
    } else {
      e.vel.multiplyScalar(Math.exp(-9 * dt));
    }
    e.f.vel.copy(e.vel);

    if (e.token && d < 3.1 && e.cooldown <= 0 && e.state !== 'attack') {
      this.startEnemyAttack(e);
      return;
    }
    if (!e.token && d < 3.0 && e.cooldown <= 0 && this.attackers.size < this.maxAttackers()) {
      const chance = e.boss ? 0.95 : e.elite ? 0.72 : 0.5;
      if (Math.random() < chance * dt * 4.2) this.startEnemyAttack(e);
      else if (Math.random() < 0.04) e.cooldown = 0.3;
    }

    const speed = e.vel.length();
    if (speed > 0.55) {
      const clip = d > 6.2 ? 'Run' : 'Walk';
      if (e.f.currentName !== clip) e.f.play(clip, { fade: 0.2 });
      if (e.f.current) e.f.current.setEffectiveTimeScale(clamp(speed / 3.1, 0.7, 1.45));
    } else if (e.f.currentName !== 'Battle_Idle') {
      e.f.play('Battle_Idle', { fade: 0.22 });
    }
  }

  startEnemyAttack(e) {
    if (e.state === 'attack' || e.state === 'hurt' || e.state === 'down' || e.dead || e.spawning > 0) return;
    if (this.attackers.size >= this.maxAttackers() && !e.token) return;
    let pick;
    if (e.boss) {
      pick = Math.random() < 0.45
        ? { clip: 'Skill_03', mult: 1.55, range: 3.15, hitAt: 0.5, lunge: 2.4, aoe: true }
        : Math.random() < 0.5
          ? { clip: 'Skill_02', mult: 1.25, range: 2.9, hitAt: 0.44, lunge: 2.8 }
          : { clip: 'Combo_04', mult: 1.1, range: 2.85, hitAt: 0.45, lunge: 2.4 };
    } else if (e.elite) {
      pick = Math.random() < 0.45
        ? { clip: 'Skill_02', mult: 1.2, range: 2.8, hitAt: 0.44, lunge: 2.7 }
        : { clip: 'Combo_02', mult: 1.05, range: 2.55, hitAt: 0.42, lunge: 2.4 };
    } else {
      pick = Math.random() < 0.28
        ? { clip: 'Combo_02', mult: 1.0, range: 2.5, hitAt: 0.42, lunge: 2.4 }
        : { clip: 'Combo_01', mult: 0.9, range: 2.4, hitAt: 0.39, lunge: 2.2 };
    }
    e.state = 'attack';
    e.token = true;
    this.attackers.add(e);
    e.attack = { ...pick, dmg: e.dmg * pick.mult, hitDone: false, heavy: !!pick.aoe, launch: false };
    e.attackT = 0;
    e.f.play(pick.clip, { fade: 0.1, restart: true });
    e.f.faceTowards(this.player.root.position);
    this.effects.ring(e.f.root.position, { color: pick.aoe ? 0xff3158 : 0xff4a64, scale: pick.aoe ? 3.4 : 2.2, dur: 0.4 });
    this.audio.sfx('whoosh');
  }

  endEnemyAttack(e) {
    e.state = 'idle';
    e.attack = null;
    e.cooldown = (e.boss ? 0.9 : 1.15) + Math.random() * (e.boss ? 0.9 : 1.35);
    this.releaseToken(e);
    e.f.play('Battle_Idle', { fade: 0.18 });
  }

  maxAttackers() {
    if (this.waveCfg && this.waveCfg.boss) return 3;
    return this.wave >= 3 ? 2 : 1;
  }

  releaseToken(e) {
    if (e.token) { e.token = false; this.attackers.delete(e); }
  }

  damageEnemy(e, dmg, opts = {}) {
    if (!e || e.dead || e.spawning > 0 || (e.state === 'down' && e.invuln > 0)) return;
    const crit = !!opts.crit;
    const hitPos = e.f.root.position.clone().setY(1.16 + Math.random() * 0.25);
    e.hp -= dmg;
    e.f.hp = Math.max(0, e.hp);
    e.f.flash(crit ? 0.12 : 0.075);
    this.effects.sparkBurst(hitPos, {
      count: crit ? 30 : 15,
      color: crit ? 0xffd36a : 0xff9a5e,
      power: crit ? 1.5 : 1,
      spread: crit ? 6 : 4.2,
      size: crit ? 0.42 : 0.3,
    });
    this.effects.flash(hitPos, { color: 0xffc27a, size: crit ? 1.25 : 0.72, dur: 0.12 });
    this.effects.light(hitPos, { color: 0xff5a3a, intensity: crit ? 95 : 38, dur: 0.16 });
    this.addShake(crit ? 0.55 : 0.24);
    this.hitStop = Math.max(this.hitStop, crit ? 0.075 : 0.035);
    this.audio.sfx(crit ? 'heavy' : 'hit', { power: crit ? 1.1 : 0.8, pan: this.panFor(hitPos), crit });
    this.ui.damageNumber(hitPos, String(Math.round(dmg)), crit ? 'crit' : '');
    this.addCombo();
    this.addScore(Math.round(dmg * 11 * this.comboMult));
    this.addMeter(crit ? 9 : 6);

    if (e.hp <= 0) {
      this.killEnemy(e, opts);
      return;
    }

    let stagger = !e.boss || opts.heavy || opts.launch || dmg >= 25;
    if (e.boss) {
      e.staggerBuild = (e.staggerBuild || 0) + dmg * (opts.heavy ? 1.7 : 1);
      if (e.staggerBuild > 68) { stagger = true; e.staggerBuild = 0; }
    }
    if (stagger) {
      this.releaseToken(e);
      e.attack = null;
      const dir = new THREE.Vector3().subVectors(e.f.root.position, opts.from || this.player.root.position).setY(0);
      if (dir.lengthSq() < 0.01) dir.copy(this.player.facing);
      dir.normalize();
      if (!opts.noKnock) e.vel.copy(dir).multiplyScalar(opts.launch ? 7.6 : (opts.heavy ? 4.8 : 2.8));
      if (opts.launch && !e.boss) {
        e.state = 'down';
        e.downT = 0;
        e.invuln = 0.8;
        e.f.play('Knockdown', { fade: 0.08, restart: true });
      } else {
        e.state = 'hurt';
        e.hurtT = opts.heavy ? 0.55 : 0.36;
        e.invuln = 0.2;
        e.f.play(opts.heavy ? 'Damage_C' : (Math.random() < 0.5 ? 'Damage_A' : 'Damage_B'), { fade: 0.07, restart: true });
      }
    }
  }

  killEnemy(e, opts = {}) {
    if (e.dead) return;
    e.dead = true;
    e.state = 'dead';
    e.deadT = 0;
    e.hp = 0;
    e.f.hp = 0;
    this.releaseToken(e);
    this.kills++;
    const pos = e.f.root.position.clone();
    this.effects.sparkBurst(pos.clone().setY(1.2), { count: 34, color: 0xff7a5a, power: 1.4, spread: 5.5, size: 0.45 });
    this.effects.ring(pos, { color: 0xff3158, scale: 3.2, dur: 0.5 });
    this.effects.smoke(pos.clone().setY(0.4), { color: 0x9b7a8a, count: 6, spread: 1.6, dur: 1.3 });
    this.effects.flash(pos.clone().setY(1.1), { color: 0xffc27a, size: 2.2, dur: 0.25 });
    this.effects.light(pos.clone().setY(1.2), { color: 0xff3158, intensity: 70, dur: 0.3 });
    this.audio.sfx('death', { pan: this.panFor(pos) });
    this.addScore(Math.round((e.boss ? 4800 : 280 + this.wave * 45) * this.comboMult));
    this.addMeter(e.boss ? 25 : 7);
    e.f.play(e.boss ? 'Stage_Dead' : 'Dead_A', { fade: 0.08, restart: true });
    e.f.healthBar && (e.f.hpBar.sprite.material.opacity = 0);

    if (!e.boss) {
      if (Math.random() < 0.36) this.spawnPickup(pos, Math.random() < 0.52 ? 'health' : 'sp');
    } else {
      this.spawnPickup(pos, 'health');
      this.spawnPickup(pos.clone().add(new THREE.Vector3(0.8, 0, 0.4)), 'sp');
      this.onBossDefeated(e);
    }
    this.ui.setWave(this.wave, 5, this.hostilesLeft());
  }

  onBossDefeated(boss) {
    this.ui.showBoss(false);
    this.pendingVictory = 2.4;
    this.player.invuln = 99;
    this.combo = 0;
    this.ui.hideCombo();
    for (const e of this.enemies) {
      if (e === boss || e.dead) continue;
      e.dead = true;
      e.state = 'dead';
      e.deadT = 0;
      e.hp = 0;
      e.f.hp = 0;
      this.releaseToken(e);
      e.f.play('Dead_A', { fade: 0.1, restart: true });
      this.effects.smoke(e.f.root.position.clone().setY(0.5), { color: 0x805a7a, count: 5, spread: 1.3, dur: 1.2 });
      this.effects.sparkBurst(e.f.root.position.clone().setY(1.1), { count: 18, color: 0xff5a7a, power: 1, spread: 4 });
      this.audio.sfx('death', { pan: this.panFor(e.f.root.position) });
    }
    this.audio.sfx('bossDown');
    this.addScore(6000);
    this.audio.setIntensity(0.6);
  }

  damagePlayer(dmg, sourcePos, opts = {}) {
    const p = this.player;
    if (p.dead || this.state !== 'playing') return;
    if (p.invuln > 0) return;
    const ppos = p.root.position;
    const toSrc = new THREE.Vector3().subVectors(sourcePos, ppos).setY(0);
    if (toSrc.lengthSq() > 0.001) toSrc.normalize();
    const facingSource = toSrc.dot(p.facing) > -0.05;

    if (p.state === 'guard' && facingSource) {
      const chip = dmg * 0.16;
      p.hp = Math.max(0, p.hp - chip);
      p.meter = Math.min(100, p.meter + 4);
      this.ui.setMeter(p.meter);
      this.ui.setHealth(p.hp / p.maxHp);
      p.guardHitT = 0.28;
      p.invuln = 0.15;
      p.play('Guard_Damage', { fade: 0.06, restart: true });
      this.effects.sparkBurst(ppos.clone().setY(1.1), { count: 16, color: 0x8fe8ff, power: 0.9, spread: 3.4, size: 0.3 });
      this.effects.flash(ppos.clone().setY(1.1), { color: 0x9fe7ff, size: 1.1, dur: 0.14 });
      this.audio.sfx('guard', { pan: this.panFor(ppos) });
      this.addShake(0.22);
      this.hitStop = Math.max(this.hitStop, 0.03);
      if (p.hp <= 0) this.playerDie();
      return;
    }

    p.hp = Math.max(0, p.hp - dmg);
    p.invuln = 0.7;
    p.flash(0.12);
    p.attack = null;
    p.buffer = null;
    p.meter = Math.min(100, p.meter + 4);
    this.ui.setMeter(p.meter);
    this.ui.setHealth(p.hp / p.maxHp);
    this.ui.damageNumber(ppos.clone().setY(1.6), String(Math.round(dmg)), 'player');
    this.ui.hitFlash();
    this.resetCombo();
    this.addShake(0.6);
    this.hitStop = Math.max(this.hitStop, 0.055);
    this.fovKick = Math.max(this.fovKick, 3.2);
    this.audio.sfx('hit', { power: 1.2, pan: 0 });
    this.effects.sparkBurst(ppos.clone().setY(1.15), { count: 20, color: 0xff5a6a, power: 1.2, spread: 4.5, size: 0.34 });
    const dir = toSrc.clone().multiplyScalar(-1);
    p.vel.copy(dir).multiplyScalar(opts.heavy ? 7.2 : 4.5);

    if (p.hp <= 0) { this.playerDie(); return; }
    if (opts.launch || opts.heavy) {
      p.state = 'down';
      p.downT = 0;
      p.invuln = 1.35;
      p.play('Knockdown', { fade: 0.08, restart: true });
    } else {
      p.state = 'hurt';
      p.hurtT = 0.42;
      p.play(Math.random() < 0.55 ? 'Damage_A' : 'Damage_B', { fade: 0.06, restart: true });
    }
  }

  playerDie() {
    const p = this.player;
    p.dead = true;
    p.hp = 0;
    p.state = 'dead';
    p.attack = null;
    p.buffer = null;
    p.vel.set(0, 0, 0);
    p.invuln = 99;
    p.play('Dead_A', { fade: 0.1, restart: true });
    this.deathT = 0;
    this.ui.setHealth(0);
    this.ui.hideCombo();
    this.ui.slowmo(false);
    this.audio.sfx('death', { power: 1.4 });
    this.addShake(0.9);
    this.ui.hitFlash();
    this.effects.sparkBurst(p.root.position.clone().setY(1.1), { count: 40, color: 0xff3158, power: 1.4, spread: 5, size: 0.4 });
    this.resetCombo();
  }

  enterGameOver() {
    if (this.state !== 'playing') return;
    this.state = 'gameover';
    this.ui.showGameOver(this.stats());
    this.ui.showHUD(false);
    this.ui.slowmo(false);
    this.ui.setHigh(this.score);
    this.audio.setIntensity(0.25);
    this.audio.sfx('gameover');
    this.audio.stopMusic();
  }

  enterVictory() {
    if (this.state !== 'playing') return;
    this.state = 'victory';
    this.victoryT = 0;
    this.victoryShown = false;
    this.victoryAngle = Math.atan2(this.camera.position.x - this.player.root.position.x, this.camera.position.z - this.player.root.position.z);
    const p = this.player;
    p.state = 'victory';
    p.attack = null;
    p.invuln = 99;
    p.play('Stage_Win', { fade: 0.18, restart: true });
    this.ui.hideCombo();
    this.ui.slowmo(true);
    this.audio.sfx('victory');
    this.audio.setIntensity(0.5);
    this.addShake(0.35);
    this.effects.petalBurst(p.root.position.clone().setY(1), 60, 0xff4a6a);
    this.effects.ring(p.root.position, { color: 0xf5c04a, scale: 6.5, dur: 0.9 });
    this.ui.setHigh(this.score);
  }

  beginWave(n, delay = 1.1) {
    const cfg = WAVES[Math.min(n, WAVES.length) - 1];
    this.wave = n;
    this.waveCfg = cfg;
    this.waveTotal = cfg.total;
    this.spawned = 0;
    this.spawnTimer = delay;
    this.waveActive = true;
    this.waveTransition = 0;
    this.boss = null;
    this.ui.showBoss(false);
    this.ui.setWave(n, 5, cfg.total);
    this.ui.banner(
      cfg.boss ? 'FINAL WAVE' : `WAVE ${String(n).padStart(2, '0')}`,
      cfg.boss ? 'SHADOW EMPRESS' : `WAVE ${String(n).padStart(2, '0')}`,
      cfg.name,
      cfg.boss ? 2.8 : 2.1
    );
    this.audio.setIntensity(cfg.boss ? 2 : n >= 3 ? 2 : 1);
    const announce = () => {
      if (this.state === 'playing') this.audio.sfx(cfg.boss ? 'boss' : 'wave', { wave: n });
    };
    if (delay > 0.25) setTimeout(announce, delay * 1000);
    else announce();
  }

  updateWaveLogic(dt) {
    if (this.state !== 'playing' || this.player.dead) return;
    if (this.waveActive) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0 && this.spawned < this.waveTotal && this.aliveEnemies().length < this.waveCfg.maxActive) {
        this.spawnEnemy();
        this.spawnTimer = 0.62;
      }
      if (this.spawned >= this.waveTotal && this.aliveEnemies().length === 0 && this.pendingVictory <= 0) {
        this.waveClear();
      }
    } else if (this.waveTransition > 0) {
      this.waveTransition -= dt;
      if (this.waveTransition <= 0 && this.wave < 5) {
        this.beginWave(this.wave + 1, 1.15);
      }
    }
  }

  spawnEnemy() {
    const cfg = this.waveCfg;
    const idx = this.spawned;
    const boss = !!cfg.boss && idx === 0;
    const elite = !boss && idx >= cfg.total - cfg.elite;
    const pos = this.chooseSpawnPosition(boss);
    const tintPalette = boss ? [0xc08a34] : elite ? [0x6a48c8, 0x5838b0, 0x7a58d8] : [0x4358a6, 0x394c96, 0x4d62b0, 0x35478c];
    const tint = tintPalette[Math.floor(Math.random() * tintPalette.length)];
    const glow = boss ? 0x8a4a10 : elite ? 0x3a0e50 : 0x3c101c;
    const scale = boss ? 1.2 : elite ? 1.1 : 0.97 + Math.random() * 0.05;
    const maxHp = boss ? cfg.hp : Math.round(cfg.hp * (elite ? 1.8 : 1) * (1 + (this.wave - 1) * 0.03));
    const bossTemplate = boss ? (this.templates.empress || this.template) : this.template;
    const f = new Fighter(bossTemplate, this.scene, {
      team: 'enemy',
      name: boss ? 'ShadowEmpress' : elite ? 'ShadowElite' : 'ShadowBlossom',
      maxHp,
      healthBar: !boss,
      tint,
      glow,
      scale,
      position: pos,
      boss,
    });
    f.play('Battle_Idle', { fade: 0, restart: true });
    f.root.scale.setScalar(0.22);
    const e = {
      f,
      hp: maxHp,
      maxHp,
      elite,
      boss,
      speed: cfg.speed * (boss ? 1.02 : elite ? 0.98 : 0.92 + Math.random() * 0.15),
      dmg: cfg.dmg * (boss ? 1.15 : elite ? 1.18 : 1) * (0.92 + Math.random() * 0.16),
      cooldown: 1.0 + Math.random() * 1.3,
      token: false,
      state: 'spawn',
      spawning: 0.55,
      spawnTotal: 0.55,
      attack: null,
      attackT: 0,
      hurtT: 0,
      downT: 0,
      getupT: 0,
      invuln: 0.8,
      dead: false,
      deadT: 0,
      slot: Math.random() * Math.PI * 2,
      slotBase: boss ? (Math.random() < 0.5 ? -0.52 : 0.52) : (Math.random() - 0.5) * 1.75,
      strafe: Math.random() < 0.5 ? -1 : 1,
      slotBias: (Math.random() - 0.5) * 0.7,
      vel: new THREE.Vector3(),
      staggerBuild: 0,
    };
    f.setFacingDir(new THREE.Vector3().subVectors(this.player.root.position, pos).setY(0).normalize());
    this.enemies.push(e);
    this.spawned++;
    this.effects.smoke(pos.clone().setY(0.2), { color: boss ? 0x8a4a52 : 0x6b5a7a, count: boss ? 12 : 7, spread: boss ? 2.2 : 1.3, dur: 1.2 });
    this.ringAt(pos, boss ? 0xffb347 : 0xff3158, boss ? 5.5 : 2.8);
    this.audio.sfx('spawn', { pan: this.panFor(pos) });
    this.addShake(boss ? 0.55 : 0.16);
    this.ui.setWave(this.wave, 5, this.hostilesLeft());
    if (boss) {
      this.boss = e;
      this.ui.showBoss(true, 'SHADOW EMPRESS', 1);
      this.ui.banner('FINAL WAVE', 'SHADOW EMPRESS', 'THE SYNDICATE’S LAST BLADE', 2.8);
      this.audio.setIntensity(2);
    }
  }

  ringAt(pos, color, scale) {
    this.effects.ring(pos, { color, scale, dur: 0.5 });
    this.effects.flash(pos.clone().setY(1), { color, size: scale * 0.5, dur: 0.3 });
  }

  chooseSpawnPosition(boss) {
    if (boss) return new THREE.Vector3(0, 0, -8.4);
    const p = this.player.root.position;
    let best = null;
    let bestScore = -1;
    for (let i = 0; i < 22; i++) {
      const theta = (Math.random() - 0.5) * 2.15;
      const dist = 5.8 + Math.random() * 2.6;
      let x = p.x + Math.sin(theta) * dist;
      let z = p.z - Math.cos(theta) * dist;
      x = clamp(x, ARENA.minX + 0.6, ARENA.maxX - 0.6);
      z = clamp(z, ARENA.minZ + 0.9, ARENA.maxZ - 0.9);
      const d = Math.hypot(x - p.x, z - p.z);
      if (d > bestScore) { bestScore = d; best = new THREE.Vector3(x, 0, z); }
      if (d > 5.4) return new THREE.Vector3(x, 0, z);
    }
    return best || new THREE.Vector3(0, 0, -8.4);
  }

  waveClear() {
    this.waveActive = false;
    this.waveTransition = 3.4;
    const bonus = 500 * this.wave;
    this.addScore(bonus);
    const p = this.player;
    p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.27);
    p.meter = Math.min(100, p.meter + 16);
    this.ui.setHealth(p.hp / p.maxHp);
    this.ui.setMeter(p.meter);
    this.ui.hideCombo();
    this.ui.showBoss(false);
    this.ui.banner('WAVE CLEARED', `WAVE ${String(this.wave).padStart(2, '0')}`, `+${bonus} BONUS · HEALTH RESTORED`, 2.7);
    this.audio.sfx('waveClear');
    this.audio.setIntensity(0.55);
    this.effects.petalBurst(p.root.position.clone().setY(1), 24, 0xff4a6a);
    if (this.wave >= 5 && this.pendingVictory <= 0) this.pendingVictory = 1.2;
  }

  addCombo() {
    this.combo++;
    this.comboTimer = 2.8;
    this.bestCombo = Math.max(this.bestCombo, this.combo);
    this.comboMult = 1 + Math.min(4, Math.floor(this.combo / 5) * 0.5);
    this.ui.showCombo(this.combo, this.comboMult);
  }

  resetCombo() {
    this.combo = 0;
    this.comboMult = 1;
    this.comboTimer = 0;
    this.ui.hideCombo();
  }

  addScore(v) {
    this.score += Math.max(0, Math.round(v));
    this.ui.setScore(this.score);
  }

  addMeter(v) {
    const p = this.player;
    p.meter = Math.min(100, p.meter + v * (p.meterGain ?? 1));
    this.ui.setMeter(p.meter);
  }

  addShake(v) {
    this.trauma = Math.min(1, this.trauma + v);
  }

  panFor(pos) {
    const dx = pos.x - this.player.root.position.x;
    return Math.max(-0.75, Math.min(0.75, dx / 7));
  }

  spawnPickup(pos, type) {
    const color = type === 'health' ? 0xff5570 : 0xf5c04a;
    const group = new THREE.Group();
    group.position.set(pos.x, 0.42, pos.z);
    const core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.19, 1),
      new THREE.MeshBasicMaterial({ color, toneMapped: false })
    );
    group.add(core);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.effects.glowTex, color, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.scale.set(1.25, 1.25, 1);
    group.add(glow);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.35, 0.018, 6, 28),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
    );
    ring.rotation.x = Math.PI / 2;
    group.add(ring);
    this.scene.add(group);
    this.pickups.push({ group, core, glow, ring, type, t: Math.random() * 2, life: 0 });
  }

  updatePickups(dt) {
    const p = this.player.root.position;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const it = this.pickups[i];
      it.t += dt;
      it.life += dt;
      it.group.position.y = 0.4 + Math.sin(it.t * 2.4) * 0.11;
      it.core.rotation.y += dt * 2.1;
      it.core.rotation.x += dt * 0.8;
      it.ring.rotation.z += dt * 1.8;
      it.glow.material.opacity = 0.4 + Math.sin(it.t * 3.2) * 0.16;
      const d = Math.hypot(it.group.position.x - p.x, it.group.position.z - p.z);
      if (d < 1.25 && !this.player.dead) {
        if (it.type === 'health') {
          this.player.hp = Math.min(this.player.maxHp, this.player.hp + 18);
          this.ui.setHealth(this.player.hp / this.player.maxHp);
          this.ui.toast('+18 HEALTH');
        } else {
          this.addMeter(34);
          this.ui.toast('+34 SP');
        }
        this.audio.sfx('pickup', { pan: this.panFor(it.group.position) });
        this.effects.sparkBurst(it.group.position.clone(), { count: 20, color: it.type === 'health' ? 0xff5570 : 0xf5c04a, power: 1.1, spread: 3.4, size: 0.32 });
        this.effects.flash(it.group.position.clone(), { color: it.type === 'health' ? 0xff5570 : 0xf5c04a, size: 1.5, dur: 0.2 });
        this.scene.remove(it.group);
        this.pickups.splice(i, 1);
        continue;
      }
      if (it.life > 18) {
        this.scene.remove(it.group);
        this.pickups.splice(i, 1);
      }
    }
  }

  separate() {
    const actors = [this.player, ...this.aliveEnemies().map((e) => e.f)];
    for (let i = 0; i < actors.length; i++) {
      for (let j = i + 1; j < actors.length; j++) {
        const a = actors[i].root.position;
        const b = actors[j].root.position;
        const dx = b.x - a.x, dz = b.z - a.z;
        const d = Math.hypot(dx, dz);
        const min = 1.05;
        if (d > 0.0001 && d < min) {
          const push = (min - d) * 0.5;
          const nx = dx / d, nz = dz / d;
          a.x -= nx * push; a.z -= nz * push;
          b.x += nx * push; b.z += nz * push;
        }
      }
    }
    clampXZ(this.player.root.position);
    for (const e of this.enemies) if (!e.dead) clampXZ(e.f.root.position);
  }

  aliveEnemies() {
    return this.enemies.filter((e) => !e.dead);
  }

  hostilesLeft() {
    return Math.max(0, (this.waveTotal - this.spawned) + this.aliveEnemies().length);
  }

  nearestEnemy(pos, maxDist = Infinity) {
    let best = null;
    let bd = maxDist * maxDist;
    for (const e of this.enemies) {
      if (e.dead || e.spawning > 0) continue;
      const dx = e.f.root.position.x - pos.x;
      const dz = e.f.root.position.z - pos.z;
      const d = dx * dx + dz * dz;
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  stats() {
    return {
      wave: this.wave,
      score: this.score,
      bestCombo: this.bestCombo,
      time: formatTime(this.runTime),
    };
  }
}

function clampXZ(v) {
  v.x = clamp(v.x, ARENA.minX, ARENA.maxX);
  v.z = clamp(v.z, ARENA.minZ, ARENA.maxZ);
}

function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
