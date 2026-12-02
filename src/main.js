import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildWorld } from './world.js';
import { prepareTemplate } from './character.js';
import { Effects } from './effects.js';
import { AudioEngine } from './audio.js';
import { UI } from './ui.js';
import { Game } from './game.js';

const canvas = document.getElementById('scene');
const query = new URLSearchParams(location.search);
const isCoarse = window.matchMedia('(pointer: coarse)').matches || query.has('touch');
const forcedQuality = (query.get('quality') || '').toLowerCase();

// ------------------------------------------------------------------ renderer
let renderer;
try {
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    stencil: false,
    powerPreference: 'high-performance',
  });
} catch (err) {
  document.getElementById('load-status').textContent = 'WEBGL IS NOT AVAILABLE IN THIS BROWSER';
  throw err;
}

// Detect software / low-power rasterizers so the first frame is already cheap.
const gl = renderer.getContext();
let gpuName = '';
try {
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  if (dbg) gpuName = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
} catch {}
const softwareGPU = /swiftshader|llvmpipe|software|basic render/i.test(gpuName);

// Quality tiers cap pixels, lights, shadows and post-processing independently.
const QUALITY = {
  low: {
    pr: 0.62, maxPixels: 0.62e6, shadows: false, shadowSize: 512,
    bloom: false, pointLights: 1, wet: false, crowd: false, fxLights: 0, fxScale: 0.5,
  },
  medium: {
    pr: 1.05, maxPixels: 1.45e6, shadows: true, shadowSize: 1024,
    bloom: true, pointLights: 3, wet: true, crowd: true, fxLights: 2, fxScale: 0.8,
  },
  high: {
    pr: 1.5, maxPixels: 2.35e6, shadows: true, shadowSize: 1024,
    bloom: true, pointLights: 5, wet: true, crowd: true, fxLights: 4, fxScale: 1,
  },
};

const initialTier = QUALITY[forcedQuality]
  ? forcedQuality
  : softwareGPU ? 'low' : isCoarse ? 'medium' : 'high';
const quality = {
  tier: initialTier,
  gpu: gpuName,
  software: softwareGPU,
  forced: !!QUALITY[forcedQuality],
  fixed: query.has('fixed'),
  pixelRatio: 1,
  maxPR: 1,
  shadowEvery: 2,
};

function prForTier(tier) {
  const cfg = QUALITY[tier];
  const dpr = Math.min(window.devicePixelRatio || 1, cfg.pr);
  const budget = Math.sqrt(cfg.maxPixels / Math.max(1, window.innerWidth * window.innerHeight));
  return Math.max(0.5, Math.min(dpr, budget));
}

let pixelRatio = prForTier(initialTier);
quality.maxPR = Math.min(
  QUALITY[initialTier].pr,
  Math.sqrt(QUALITY[initialTier].maxPixels / Math.max(1, window.innerWidth * window.innerHeight))
);
quality.pixelRatio = pixelRatio;
renderer.setPixelRatio(pixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.94;
renderer.outputColorSpace = THREE.SRGBColorSpace;

// ------------------------------------------------------------------ scene
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 180);
camera.position.set(2.2, 2.4, 9.4);
camera.lookAt(0, 1.2, 2);

const composer = new EffectComposer(renderer);
composer.setPixelRatio(pixelRatio);
composer.setSize(window.innerWidth, window.innerHeight);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.32, 0.6, 1.02);
composer.addPass(bloom);
composer.addPass(new OutputPass());

// ------------------------------------------------------------------ systems
const world = buildWorld(scene, renderer);
const effects = new Effects(scene, world);
const audio = new AudioEngine();
const ui = new UI(camera);

function setResolution(pr) {
  pixelRatio = Math.max(0.5, Math.min(pr, quality.maxPR));
  quality.pixelRatio = pixelRatio;
  renderer.setPixelRatio(pixelRatio);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(window.innerWidth, window.innerHeight);
  if (world.glowBatch) world.glowBatch.setViewport(renderer.domElement.height, camera);
}

function applyQuality(tier) {
  const cfg = QUALITY[tier] || QUALITY.medium;
  quality.tier = tier;
  quality.maxPR = Math.min(
    cfg.pr,
    Math.sqrt(cfg.maxPixels / Math.max(1, window.innerWidth * window.innerHeight))
  );
  setResolution(Math.min(pixelRatio, quality.maxPR));
  renderer.shadowMap.enabled = cfg.shadows;
  renderer.shadowMap.needsUpdate = cfg.shadows;
  quality.shadowEvery = cfg.shadows ? 2 : 0;

  if (world.lights.dir) {
    world.lights.dir.castShadow = cfg.shadows;
    if (world.lights.dir.shadow.mapSize.x !== cfg.shadowSize) {
      world.lights.dir.shadow.mapSize.set(cfg.shadowSize, cfg.shadowSize);
      if (world.lights.dir.shadow.map) {
        world.lights.dir.shadow.map.dispose();
        world.lights.dir.shadow.map = null;
      }
    }
  }

  bloom.enabled = cfg.bloom;
  if (world.setQuality) world.setQuality(tier, cfg);
  if (effects.setQuality) effects.setQuality(tier, cfg);
  window.__quality = quality;
}

applyQuality(initialTier);
window.__quality = quality;
window.__setQuality = applyQuality;
window.__setResolution = setResolution;

let game = null;
let template = null;
let running = false;
let paused = false;
let touchMove = { x: 0, y: 0 };
let touchRun = false;
let debugVisible = false;

const clock = new THREE.Clock();

// ------------------------------------------------------------------ loading
const loader = new GLTFLoader();
ui.setLoading(0.04, 'WARMING UP THE NEON…');

function finishBoot(gltf) {
  prepareTemplate(gltf, 1.72).then((tpl) => {
    template = tpl;
    ui.setLoading(0.82, 'TEACHING MAI THE COMBOS…');

    game = new Game({ scene, camera, template, world, effects, audio, ui });
    game.isTouch = isCoarse;
    window.__game = game;
    window.__scene = scene;
    window.__camera = camera;
    window.__renderer = renderer;
    window.__composer = composer;
    window.__bloom = bloom;
    game.placePreview();
    game.state = 'title';

    ui.setLoading(1, 'READY');
    setTimeout(() => {
      ui.hide('loading');
      ui.show('title');
      ui.showHUD(false);
      ui.showBoss(false);
      ui.setHealth(1);
      ui.setMeter(0);
      ui.setScore(0);
      ui.setMute(audio.muted);
      running = true;
      clock.start();
    }, 380);
  }).catch((err) => {
    console.error(err);
    ui.setLoading(0.82, 'MODEL PREPARATION FAILED');
    document.getElementById('load-status').textContent = String(err && err.message ? err.message : err);
  });
}

loader.load(
  './public/models/mai_ready.glb',
  (gltf) => {
    ui.setLoading(0.62, 'INKING THE NIGHT MARKET…');
    finishBoot(gltf);
  },
  (ev) => {
    if (ev && ev.total) {
      const frac = 0.06 + (ev.loaded / ev.total) * 0.55;
      ui.setLoading(Math.min(0.62, frac), `LOADING FIGHTER · ${Math.round((ev.loaded / ev.total) * 100)}%`);
    }
  },
  (err) => {
    console.error(err);
    document.getElementById('load-status').textContent = 'FAILED TO LOAD THE FIGHTER MODEL — SERVE THIS FOLDER OVER HTTP';
  }
);

// ------------------------------------------------------------------ screens
const $ = (id) => document.getElementById(id);

function unlockAudio() {
  audio.ensure().then(() => {
    audio.setMuted(audio.muted);
    ui.setMute(audio.muted);
  }).catch(() => {});
}

function beginRun() {
  if (!game) return;
  unlockAudio();
  paused = false;
  game.startRun();
  game.isTouch = isCoarse;
  ui.setTouch(isCoarse);
  clock.getDelta();
}

function goTitle() {
  if (!game) return;
  paused = false;
  game.returnToTitle();
  ui.hideAllScreens();
  ui.show('title');
  ui.showHUD(false);
}

$('btn-fight').addEventListener('click', () => { audio.sfx('ui'); beginRun(); });
$('btn-help').addEventListener('click', () => { audio.sfx('ui'); ui.show('help'); });
$('btn-help-close').addEventListener('click', () => { audio.sfx('ui'); ui.hide('help'); });
$('btn-title-credits').addEventListener('click', () => { audio.sfx('ui'); ui.show('credits'); });
$('btn-credits-close').addEventListener('click', () => { audio.sfx('ui'); ui.hide('credits'); });
$('btn-pause').addEventListener('click', () => { audio.sfx('ui'); if (game) game.pause(); });
$('btn-resume').addEventListener('click', () => { audio.sfx('ui'); if (game) game.resume(); });
$('btn-restart').addEventListener('click', () => { audio.sfx('ui'); beginRun(); });
$('btn-quit').addEventListener('click', () => { audio.sfx('ui'); goTitle(); });
$('btn-retry').addEventListener('click', () => { audio.sfx('ui'); beginRun(); });
$('btn-go-menu').addEventListener('click', () => { audio.sfx('ui'); goTitle(); });
$('btn-again').addEventListener('click', () => { audio.sfx('ui'); beginRun(); });
$('btn-vic-menu').addEventListener('click', () => { audio.sfx('ui'); goTitle(); });
$('btn-mute').addEventListener('click', () => {
  const muted = audio.toggleMute();
  ui.setMute(muted);
});

// first gesture unlocks audio (browser autoplay policy)
for (const evt of ['pointerdown', 'keydown', 'touchstart']) {
  window.addEventListener(evt, unlockAudio, { once: true, passive: true });
}

// ------------------------------------------------------------------ keyboard
const keys = new Set();

function refreshMove() {
  if (!game) return;
  let x = 0;
  let z = 0;
  if (keys.has('a') || keys.has('arrowleft')) x -= 1;
  if (keys.has('d') || keys.has('arrowright')) x += 1;
  if (keys.has('w') || keys.has('arrowup')) z -= 1;
  if (keys.has('s') || keys.has('arrowdown')) z += 1;
  if (Math.abs(touchMove.x) > 0.01 || Math.abs(touchMove.y) > 0.01) {
    x = touchMove.x;
    z = touchMove.y;
  }
  game.setMove(x, z);
  game.setRun(keys.has('shift') || touchRun);
}

window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'tab'].includes(k)) e.preventDefault();
  if (e.repeat) return;
  keys.add(k);

  if (k === 'escape' || k === 'p') {
    if (!game) return;
    if (game.state === 'playing') game.pause();
    else if (game.state === 'paused') game.resume();
    else if (game.state === 'title') {
      ui.hide('help');
      ui.hide('credits');
    }
    return;
  }
  if (k === 'enter' && game && game.state === 'title') { beginRun(); return; }
  if (k === 'm') { ui.setMute(audio.toggleMute()); return; }
  if (k === '`') { debugVisible = !debugVisible; ui.setDebugVisible(debugVisible); return; }
  if (!game) return;

  if (k === 'j') game.requestAttack('light');
  else if (k === 'k') game.requestAttack('heavy');
  else if (k === ' ') game.requestDodge();
  else if (k === 'q') game.requestSpecial();
  else if (k === 'l') game.setGuard(true);
  refreshMove();
});

window.addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  keys.delete(k);
  if (k === 'l' && game) game.setGuard(false);
  refreshMove();
});

window.addEventListener('blur', () => {
  keys.clear();
  touchMove.x = 0;
  touchMove.y = 0;
  if (game) {
    game.setMove(0, 0);
    game.setGuard(false);
    game.setRun(false);
  }
});

// ------------------------------------------------------------------ mouse
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  if (!game || game.state !== 'playing') return;
  if (e.pointerType === 'touch') return;
  if (e.button === 0) game.requestAttack('light');
  else if (e.button === 2) game.requestAttack('heavy');
  else if (e.button === 1) { e.preventDefault(); game.requestDodge(); }
});

// ------------------------------------------------------------------ gamepad
let padPrev = {};
function pollGamepad() {
  if (!game || !navigator.getGamepads) return;
  const pads = navigator.getGamepads();
  const pad = [...pads].find((p) => p && p.connected);
  if (!pad) return;
  const ax = pad.axes[0] || 0;
  const ay = pad.axes[1] || 0;
  if (Math.abs(ax) > 0.16 || Math.abs(ay) > 0.16) {
    if (game.state === 'playing') game.setMove(ax, ay);
  } else if (game.state === 'playing') {
    refreshMove();
  }
  if (game.state === 'playing') game.setRun(pad.buttons[6]?.pressed || pad.buttons[7]?.pressed || false);
  const press = (i) => !!pad.buttons[i]?.pressed;
  const edge = (i) => press(i) && !padPrev[i];
  if (edge(0)) game.requestAttack('light');
  if (edge(2)) game.requestAttack('heavy');
  if (edge(1)) game.requestDodge();
  if (edge(3)) game.requestSpecial();
  if (game.state === 'playing') game.setGuard(press(5));
  if (edge(9) && game.state === 'playing') game.pause();
  if (edge(9) && game.state === 'paused') game.resume();
  padPrev = {};
  for (let i = 0; i < pad.buttons.length; i++) padPrev[i] = press(i);
}

// ------------------------------------------------------------------ touch
const touchEl = $('touch');
const stick = $('touch-stick');
const knob = $('touch-knob');
let stickId = null;
let stickOrigin = { x: 0, y: 0 };

function touchStart(e) {
  if (!game || game.state !== 'playing') return;
  const t = e.changedTouches[0];
  stickId = t.identifier;
  const r = stick.getBoundingClientRect();
  stickOrigin = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  updateStick(t);
  e.preventDefault();
}
function updateStick(t) {
  const dx = t.clientX - stickOrigin.x;
  const dy = t.clientY - stickOrigin.y;
  const max = 44;
  const len = Math.hypot(dx, dy);
  const k = len > max ? max / len : 1;
  touchMove.x = (dx * k) / max;
  touchMove.y = (dy * k) / max;
  knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
  if (game) game.setMove(touchMove.x, touchMove.y);
}
function touchEnd(e) {
  for (const t of e.changedTouches) {
    if (t.identifier === stickId) {
      stickId = null;
      touchMove.x = 0;
      touchMove.y = 0;
      knob.style.transform = 'translate(0, 0)';
      if (game) game.setMove(0, 0);
    }
  }
}
stick.addEventListener('touchstart', touchStart, { passive: false });
stick.addEventListener('touchmove', (e) => {
  for (const t of e.changedTouches) if (t.identifier === stickId) updateStick(t);
  e.preventDefault();
}, { passive: false });
stick.addEventListener('touchend', touchEnd);
stick.addEventListener('touchcancel', touchEnd);

for (const btn of document.querySelectorAll('[data-action]')) {
  btn.addEventListener('touchstart', (e) => {
    e.preventDefault();
    if (!game) return;
    unlockAudio();
    const a = btn.dataset.action;
    if (a === 'light') game.requestAttack('light');
    else if (a === 'heavy') game.requestAttack('heavy');
    else if (a === 'dodge') game.requestDodge();
    else if (a === 'special') game.requestSpecial();
  }, { passive: false });
  btn.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') return;
    if (!game) return;
    const a = btn.dataset.action;
    if (a === 'light') game.requestAttack('light');
    else if (a === 'heavy') game.requestAttack('heavy');
    else if (a === 'dodge') game.requestDodge();
    else if (a === 'special') game.requestSpecial();
  });
}

// ------------------------------------------------------------------ resize
function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  quality.maxPR = Math.min(
    QUALITY[quality.tier].pr,
    Math.sqrt(QUALITY[quality.tier].maxPixels / Math.max(1, w * h))
  );
  setResolution(Math.min(pixelRatio, quality.maxPR));
  renderer.setSize(w, h);
  composer.setSize(w, h);
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 250));

// ------------------------------------------------------------------ adaptive quality
let frameCount = 0;
let qualityTimer = 0;
let fps = 60;
let slowStreak = 0;
let shadowFrame = 0;

// ------------------------------------------------------------------ loop
function tick() {
  requestAnimationFrame(tick);
  const raw = clock.getDelta();
  const dt = Math.min(0.05, raw);

  pollGamepad();

  if (game && running) {
    if (game.state !== 'paused') {
      game.update(dt);
      world.update(dt, game.elapsed);
      effects.update(dt);
    }
    if (game.state === 'title' || game.state === 'playing') {
      const intensity = game.state === 'playing' ? (game.boss ? 2 : game.wave >= 3 ? 2 : 1) : 0.35;
      if (audio.musicOn) audio.setIntensity(intensity);
    }
  } else {
    world.update(dt, performance.now() / 1000);
    effects.update(dt);
  }

  // Shadow maps are the single most expensive pass; update them at 30 Hz.
  if (renderer.shadowMap.enabled) {
    shadowFrame++;
    renderer.shadowMap.needsUpdate = shadowFrame % quality.shadowEvery === 0;
  } else {
    renderer.shadowMap.needsUpdate = false;
  }

  composer.render();

  // Adaptive resolution: step down quickly, recover slowly, and demote a tier
  // only after two consecutive slow samples to avoid oscillation.
  frameCount++;
  qualityTimer += raw;
  if (qualityTimer > 1.2) {
    fps = frameCount / qualityTimer;
    frameCount = 0;
    qualityTimer = 0;

    if (!quality.fixed) {
      if (fps < 34 && quality.tier !== 'low') {
        slowStreak++;
        if (slowStreak >= 2) {
          applyQuality(quality.tier === 'high' ? 'medium' : 'low');
          slowStreak = 0;
        }
      } else if (fps > 46) {
        slowStreak = 0;
      }

      if (fps < 40) {
        setResolution(pixelRatio - 0.08);
      } else if (fps > 57 && pixelRatio < quality.maxPR) {
        setResolution(pixelRatio + 0.05);
      }
    }
  }

  if (debugVisible && game) {
    ui.debug(
      `FPS ${fps.toFixed(0)}  PR ${pixelRatio.toFixed(2)}  ${quality.tier.toUpperCase()}\n` +
      `SHDW ${renderer.shadowMap.enabled ? 'ON' : 'OFF'}  BLOOM ${bloom.enabled ? 'ON' : 'OFF'}  ${quality.software ? 'SOFTWARE' : 'GPU'}\n` +
      `STATE ${game.state}  HP ${game.player.hp.toFixed(0)}  SP ${game.player.meter.toFixed(0)}\n` +
      `WAVE ${game.wave}  ENEMIES ${game.aliveEnemies().length}  POS ${game.player.root.position.x.toFixed(1)},${game.player.root.position.z.toFixed(1)}`
    );
  }
}

tick();
