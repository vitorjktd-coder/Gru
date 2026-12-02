import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildWorld } from './world.js';
import { prepareTemplate, FIGHTER_PALETTES } from './character.js';
import { buildCharacterClips } from './animations.js';
import { clipsFromJSON, addClips, MOCAP_URLS } from './mocap.js';
import { Effects } from './effects.js';
import { AudioEngine } from './audio.js';
import { UI } from './ui.js';
import { Game } from './game.js';
import { CHARACTERS, DEFAULT_CHARACTER, getCharacter } from './roster.js';

const canvas = document.getElementById('scene');
const query = new URLSearchParams(location.search);
const isCoarse = window.matchMedia('(pointer: coarse)').matches || query.has('touch');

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

// ------------------------------------------------------------------ graphics settings
const SETTINGS_KEY = 'crimson-lotus-graphics-v1';
const LEVELS = ['auto', 'low', 'medium', 'high'];
const DEFAULT_SETTINGS = { quality: 'auto', resolution: 'auto', effects: 'auto', textures: 'auto' };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Effects override only the expensive lighting / post / particle budget.
const EFFECT_LEVELS = {
  low: { shadows: false, shadowSize: 512, bloom: false, pointLights: 1, fxLights: 0, fxScale: 0.45 },
  medium: { shadows: true, shadowSize: 1024, bloom: true, pointLights: 3, fxLights: 2, fxScale: 0.8 },
  high: { shadows: true, shadowSize: 1024, bloom: true, pointLights: 5, fxLights: 4, fxScale: 1 },
};

function loadSettings() {
  const s = { ...DEFAULT_SETTINGS };
  try {
    const parsed = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
    if (parsed && typeof parsed === 'object') {
      for (const key of ['quality', 'effects', 'textures']) {
        if (LEVELS.includes(parsed[key])) s[key] = parsed[key];
      }
      if (parsed.resolution === 'auto') s.resolution = 'auto';
      else if (Number.isFinite(Number(parsed.resolution))) {
        s.resolution = clamp(Math.round(Number(parsed.resolution) / 5) * 5, 50, 150);
      }
    }
  } catch {}
  return s;
}

const settings = loadSettings();

// ------------------------------------------------------------------ roster
const FIGHTER_KEY = 'crimson-lotus-fighter-v1';
function loadSelectedCharacter() {
  const q = (query.get('fighter') || '').toLowerCase();
  if (q && getCharacter(q).id === q) return q;
  try {
    const saved = (localStorage.getItem(FIGHTER_KEY) || '').toLowerCase();
    if (saved && getCharacter(saved).id === saved) return saved;
  } catch {}
  return DEFAULT_CHARACTER;
}
let selectedCharacterId = loadSelectedCharacter();

// URL overrides stay in memory so shareable links and tests do not rewrite saved prefs.
const qQuality = (query.get('quality') || '').toLowerCase();
if (LEVELS.includes(qQuality) && qQuality !== 'auto') settings.quality = qQuality;
const qEffects = (query.get('effects') || '').toLowerCase();
if (LEVELS.includes(qEffects) && qEffects !== 'auto') settings.effects = qEffects;
const qTextures = (query.get('textures') || '').toLowerCase();
if (LEVELS.includes(qTextures) && qTextures !== 'auto') settings.textures = qTextures;
const qRes = (query.get('res') || '').toLowerCase();
if (qRes === 'auto') settings.resolution = 'auto';
else if (qRes && Number.isFinite(Number(qRes))) {
  settings.resolution = clamp(Math.round(Number(qRes) / 5) * 5, 50, 150);
}

function saveSettings() {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch {}
}

const detectedTier = softwareGPU ? 'low' : isCoarse ? 'medium' : 'high';
const initialTier = detectedTier;
const quality = {
  tier: initialTier,
  autoTier: initialTier,
  gpu: gpuName,
  software: softwareGPU,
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

function manualPixelRatio() {
  const pct = Number(settings.resolution);
  return clamp((Number.isFinite(pct) ? pct : 100) / 100, 0.5, 1.5);
}

function setResolution(pr, manual = false) {
  const cap = manual ? 1.5 : quality.maxPR;
  pixelRatio = clamp(pr, 0.5, cap);
  quality.pixelRatio = pixelRatio;
  renderer.setPixelRatio(pixelRatio);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(window.innerWidth, window.innerHeight);
  if (world.glowBatch) world.glowBatch.setViewport(renderer.domElement.height, camera);
}

function applyResolution() {
  if (settings.resolution === 'auto') setResolution(prForTier(quality.tier));
  else setResolution(manualPixelRatio(), true);
  updateSettingsInfo();
}

function effectsForTier(tier) {
  return settings.effects === 'auto' ? tier : settings.effects;
}

function texturesForTier(tier) {
  return settings.textures === 'auto' ? tier : settings.textures;
}

function effectiveConfig() {
  const base = QUALITY[quality.tier] || QUALITY.medium;
  return { ...base, ...EFFECT_LEVELS[effectsForTier(quality.tier)] };
}

// Texture tier: anisotropy + mipmaps. Only touch real image textures; render
// targets, PMREM environment maps and compressed data are left alone.
const textureLevels = new WeakMap();

function applyTextureQuality() {
  const level = texturesForTier(quality.tier);
  const maxAniso = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  const aniso = level === 'low' ? 1 : level === 'medium' ? Math.min(4, maxAniso) : maxAniso;
  // Keep mipmaps at every tier (they prevent shimmer and cache misses) but
  // spend less on trilinear blending and anisotropy when textures are LOW.
  const minFilter = level === 'low' ? THREE.LinearMipmapNearestFilter : THREE.LinearMipmapLinearFilter;
  const seen = new Set();

  const tune = (tex) => {
    if (!tex || !tex.isTexture || seen.has(tex)) return;
    seen.add(tex);
    if (tex.isRenderTargetTexture || tex.isDepthTexture || tex.isCompressedTexture) return;
    if (tex.mapping === THREE.EquirectangularReflectionMapping || tex.mapping === THREE.CubeUVReflectionMapping) return;
    if (textureLevels.get(tex) === level) return;
    textureLevels.set(tex, level);
    tex.anisotropy = aniso;
    tex.generateMipmaps = true;
    tex.minFilter = minFilter;
    tex.magFilter = THREE.LinearFilter;
    // Anisotropy/filter changes are sampler state, so re-upload once per level.
    tex.needsUpdate = true;
  };

  scene.traverse((obj) => {
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
    for (const mat of mats) {
      for (const key of Object.keys(mat)) {
        const value = mat[key];
        if (value && value.isTexture) tune(value);
      }
    }
  });
}

function updateSettingsInfo() {
  for (const btn of document.querySelectorAll('.seg [data-setting]')) {
    const active = String(settings[btn.dataset.setting]) === btn.dataset.value;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  }
  const slider = document.getElementById('res-slider');
  const autoBtn = document.getElementById('btn-res-auto');
  const info = document.getElementById('res-info');
  if (!slider || !autoBtn || !info) return;
  const auto = settings.resolution === 'auto';
  slider.disabled = auto;
  slider.value = String(auto ? 100 : settings.resolution);
  autoBtn.classList.toggle('active', auto);
  const w = Math.round(window.innerWidth * pixelRatio);
  const h = Math.round(window.innerHeight * pixelRatio);
  info.textContent = auto
    ? `AUTO · ${Math.round(pixelRatio * 100)}% · ${w}×${h}`
    : `${settings.resolution}% · ${w}×${h}`;
  const note = document.getElementById('settings-note');
  if (note) {
    note.textContent =
      `QUALITY ${quality.tier.toUpperCase()} · EFFECTS ${effectsForTier(quality.tier).toUpperCase()} · ` +
      `TEXTURES ${texturesForTier(quality.tier).toUpperCase()} · APPLIES IMMEDIATELY`;
  }
}

function applyConfig() {
  quality.tier = settings.quality === 'auto' ? quality.autoTier : settings.quality;
  const cfg = effectiveConfig();
  quality.maxPR = Math.min(
    cfg.pr,
    Math.sqrt(cfg.maxPixels / Math.max(1, window.innerWidth * window.innerHeight))
  );

  applyResolution();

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
  if (world.setQuality) world.setQuality(quality.tier, cfg);
  if (effects.setQuality) effects.setQuality(quality.tier, cfg);
  applyTextureQuality();
  updateSettingsInfo();
  window.__quality = quality;
}

function applyQuality(tier) {
  quality.autoTier = QUALITY[tier] ? tier : 'medium';
  if (settings.quality !== 'auto') {
    settings.quality = quality.autoTier;
    saveSettings();
  }
  applyConfig();
}

applyConfig();
window.__quality = quality;
window.__graphicsSettings = settings;
window.__applyConfig = applyConfig;
window.__setQuality = applyQuality;
window.__setResolution = setResolution;

let game = null;
let template = null;
const templates = {};
let running = false;
let paused = false;
let touchMove = { x: 0, y: 0 };
let touchRun = false;
let debugVisible = false;

const clock = new THREE.Clock();

// ------------------------------------------------------------------ loading
const loader = new GLTFLoader();
ui.setLoading(0.04, 'WARMING UP THE NEON…');

const REQUIRED_CLIPS = [
  'Stage_Idle', 'Battle_Idle', 'Walk', 'Run', 'Guard', 'Roll',
  'Combo_01', 'Combo_02', 'Combo_03', 'Combo_03_1', 'Combo_04', 'Combo_04_1',
  'Skill_01', 'Skill_02', 'Skill_03', 'Damage_A', 'Damage_B', 'Damage_C',
  'Guard_Damage', 'Knockdown', 'KD_Recovery', 'Down_Recovery',
  'Dead_A', 'Stage_Dead', 'Stage_Win', 'Stage_Fail', 'Awakening',
];

function ensureClips(tpl) {
  const byName = new Map(tpl.clips.map((c) => [c.name, c]));
  const idle = byName.get('Stage_Idle') || byName.get('Battle_Idle') || tpl.clips[0];
  if (!idle) return;
  for (const name of REQUIRED_CLIPS) {
    if (!byName.has(name)) {
      const clip = idle.clone();
      clip.name = name;
      byName.set(name, clip);
    }
  }
  tpl.clips = [...byName.values()];
}

async function loadMocapClips(url) {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return clipsFromJSON(await res.json());
  } catch (err) {
    // The procedural set is a complete fallback, so a missing build artefact
    // must never stop the roster from loading.
    console.warn(`Mocap clips unavailable at ${url}; using procedural moves.`, err);
    return [];
  }
}

const loadProgress = { mai: 0, kage: 0, empress: 0 };
function updateLoadProgress() {
  const frac = (loadProgress.mai + loadProgress.kage + loadProgress.empress) / 3;
  ui.setLoading(0.06 + frac * 0.56, `LOADING ROSTER · ${Math.round(frac * 100)}%`);
}

function loadModel(url, key) {
  return new Promise((resolve, reject) => {
    loader.load(url, resolve, (ev) => {
      if (ev && ev.total) {
        loadProgress[key] = clamp(ev.loaded / ev.total, 0, 1);
        updateLoadProgress();
      }
    }, reject);
  });
}

async function finishBoot(maiGltf, kageGltf, empressGltf) {
  ui.setLoading(0.66, 'TEACHING THE ROSTER THE COMBOS…');
  const [maiTemplate, kageTemplate, empressTemplate] = await Promise.all([
    prepareTemplate(maiGltf, 1.72),
    prepareTemplate(kageGltf, 1.70, { palette: FIGHTER_PALETTES.kage }),
    // 2B ships with two sheathed swords parented beside the skeleton. Remove
    // only the baked backdrop, then pin the swords to her spine bone so they
    // travel with the procedural animation and leave the body height intact.
    prepareTemplate(empressGltf, 1.72, {
      hide: [/^Plane/],
      attach: [{ match: /^Sword_Edge/, bone: /DEF-spine/i, scale: 0.62 }],
      measureSkip: /^(Sword|Object00)/,
    }),
  ]);
  // Mai keeps her motion-captured clips. Kage and the Shadow Empress get a
  // procedural base set (idle, locomotion, reactions) plus downloaded combat
  // clips retargeted offline onto their own skeletons.
  buildCharacterClips(kageTemplate, 'kage');
  buildCharacterClips(empressTemplate, 'empress');
  const [kageMocap, empressMocap] = await Promise.all([
    loadMocapClips(MOCAP_URLS.kage),
    loadMocapClips(MOCAP_URLS.empress),
  ]);
  if (kageMocap.length) addClips(kageTemplate, kageMocap);
  if (empressMocap.length) addClips(empressTemplate, empressMocap);
  ensureClips(kageTemplate);
  ensureClips(empressTemplate);
  // All source rigs are authored facing +Z, so facing and camera framing are
  // already in Mai's convention.
  kageTemplate.modelYaw = 0;
  empressTemplate.modelYaw = 0;
  templates.mai = maiTemplate;
  templates.kage = kageTemplate;
  templates.empress = empressTemplate;
  template = maiTemplate;

  ui.setLoading(0.82, 'TEACHING THE ROSTER THE COMBOS…');
  game = new Game({
    scene, camera, templates, roster: CHARACTERS, character: selectedCharacterId,
    world, effects, audio, ui,
  });
  game.isTouch = isCoarse;
  window.__game = game;
  window.__scene = scene;
  window.__camera = camera;
  window.__renderer = renderer;
  window.__composer = composer;
  window.__bloom = bloom;
  window.__templates = templates;
  window.__roster = CHARACTERS;
  window.__selectCharacter = selectCharacter;
  game.placePreview();
  game.state = 'title';
  game.setCharacter(selectedCharacterId, { silent: true });
  updateSelectCards();
  // The fighter GLB textures load after the first config pass, so tune them too.
  applyTextureQuality();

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
}

Promise.all([
  loadModel('./public/models/mai_ready.glb', 'mai'),
  loadModel('./public/models/fighter.glb', 'kage'),
  loadModel('./public/models/2b_ready.glb', 'empress'),
]).then(([maiGltf, kageGltf, empressGltf]) => {
  ui.setLoading(0.62, 'INKING THE NIGHT MARKET…');
  finishBoot(maiGltf, kageGltf, empressGltf).catch((err) => {
    console.error(err);
    ui.setLoading(0.82, 'MODEL PREPARATION FAILED');
    document.getElementById('load-status').textContent = String(err && err.message ? err.message : err);
  });
}).catch((err) => {
  console.error(err);
  document.getElementById('load-status').textContent = 'FAILED TO LOAD THE FIGHTER MODELS — SERVE THIS FOLDER OVER HTTP';
});

// ------------------------------------------------------------------ screens
const $ = (id) => document.getElementById(id);

function unlockAudio() {
  audio.ensure().then(() => {
    audio.setMuted(audio.muted);
    ui.setMute(audio.muted);
  }).catch(() => {});
}

let settingsOpen = false;
let settingsReturn = 'title';
let selectOpen = false;

function beginRun() {
  if (!game) return;
  settingsOpen = false;
  selectOpen = false;
  unlockAudio();
  paused = false;
  game.setCharacter(selectedCharacterId, { silent: true });
  game.startRun();
  game.isTouch = isCoarse;
  ui.setTouch(isCoarse);
  clock.getDelta();
}

function goTitle() {
  if (!game) return;
  settingsOpen = false;
  selectOpen = false;
  paused = false;
  game.returnToTitle();
  ui.hideAllScreens();
  ui.show('title');
  ui.showHUD(false);
}

// ------------------------------------------------------------------ fighter select
function updateSelectCards() {
  const entry = getCharacter(selectedCharacterId);
  for (const card of document.querySelectorAll('.fighter-card')) {
    const active = card.dataset.char === entry.id;
    card.classList.toggle('selected', active);
    card.setAttribute('aria-pressed', active ? 'true' : 'false');
    const badge = card.querySelector('.fighter-card-badge');
    if (badge) badge.hidden = !active;
  }
  const current = $('select-current');
  if (current) current.textContent = entry.name;
  const titleFighter = $('title-fighter');
  if (titleFighter) titleFighter.textContent = entry.name;
  const titleAnim = $('title-anim');
  if (titleAnim) titleAnim.textContent = entry.anim || '';
  const side = $('title-side-style');
  if (side) side.textContent = `${entry.style} · ${entry.specialName}`;
}

function selectCharacter(id, { silent = false } = {}) {
  const entry = getCharacter(id);
  if (entry.id !== id) return;
  selectedCharacterId = entry.id;
  try { localStorage.setItem(FIGHTER_KEY, entry.id); } catch {}
  if (game) game.setCharacter(entry.id, { silent: true });
  ui.setFighter(entry);
  updateSelectCards();
  applyTextureQuality();
  if (!silent) audio.sfx('select');
}

function cycleCharacter(dir) {
  const idx = CHARACTERS.findIndex((c) => c.id === selectedCharacterId);
  const next = CHARACTERS[(idx + dir + CHARACTERS.length) % CHARACTERS.length];
  selectCharacter(next.id);
}

function openSelect() {
  if (!game) return;
  selectOpen = true;
  ui.hideAllScreens();
  ui.show('select');
  ui.showHUD(false);
  updateSelectCards();
  game.setCharacter(selectedCharacterId);
  game.placePreview();
  if (audio.musicOn) audio.setIntensity(0.35);
  audio.sfx('ui');
}

function closeSelect() {
  selectOpen = false;
  ui.hide('select');
  ui.show('title');
  ui.showHUD(false);
  if (audio.musicOn) audio.setIntensity(0.35);
  audio.sfx('uiBack');
}

// ------------------------------------------------------------------ graphics screen
function openSettings(from) {
  settingsOpen = true;
  settingsReturn = from;
  updateSettingsInfo();
  ui.hideAllScreens();
  ui.show('settings');
  if (from === 'pause') {
    if (game && game.state === 'playing') game.pause();
    if (audio.musicOn) audio.setIntensity(0.25);
  } else {
    ui.showHUD(false);
    if (audio.musicOn) audio.setIntensity(0.35);
  }
}

function closeSettings() {
  if (!settingsOpen) return;
  settingsOpen = false;
  ui.hide('settings');
  if (settingsReturn === 'pause' && game && game.state === 'paused') {
    ui.show('pause');
    if (audio.musicOn) audio.setIntensity(0.3);
  } else {
    ui.show('title');
    ui.showHUD(false);
    if (audio.musicOn) audio.setIntensity(0.35);
  }
}

function resetGraphicsSettings() {
  Object.assign(settings, DEFAULT_SETTINGS);
  quality.autoTier = detectedTier;
  saveSettings();
  applyConfig();
}

$('btn-fight').addEventListener('click', openSelect);
$('btn-select-back').addEventListener('click', closeSelect);
$('btn-select-fight').addEventListener('click', () => { audio.sfx('ui'); beginRun(); });
for (const card of document.querySelectorAll('.fighter-card')) {
  card.addEventListener('click', () => selectCharacter(card.dataset.char));
  card.addEventListener('pointerenter', () => {
    if (card.dataset.char !== selectedCharacterId) audio.sfx('hover');
  });
}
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

// graphics panel
$('btn-title-settings').addEventListener('click', () => { audio.sfx('ui'); openSettings('title'); });
$('btn-pause-settings').addEventListener('click', () => { audio.sfx('ui'); openSettings('pause'); });
$('btn-settings-close').addEventListener('click', () => { audio.sfx('ui'); closeSettings(); });
$('btn-settings-reset').addEventListener('click', () => {
  resetGraphicsSettings();
  audio.sfx('ui');
});

for (const btn of document.querySelectorAll('.seg [data-setting]')) {
  btn.addEventListener('click', () => {
    const key = btn.dataset.setting;
    const value = btn.dataset.value;
    if (!key || settings[key] === value) return;
    settings[key] = value;
    saveSettings();
    applyConfig();
    audio.sfx('ui');
  });
}

const resSlider = $('res-slider');
resSlider.addEventListener('input', () => {
  settings.resolution = Number(resSlider.value);
  saveSettings();
  applyResolution();
});
resSlider.addEventListener('change', () => audio.sfx('ui'));
$('btn-res-auto').addEventListener('click', () => {
  settings.resolution = 'auto';
  saveSettings();
  applyResolution();
  audio.sfx('ui');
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

  if (settingsOpen) {
    if (k === 'escape') closeSettings();
    return;
  }

  if (selectOpen) {
    if (k === 'escape') closeSelect();
    else if (k === 'enter') { audio.sfx('ui'); beginRun(); }
    else if (k === 'arrowleft' || k === 'a') cycleCharacter(-1);
    else if (k === 'arrowright' || k === 'd') cycleCharacter(1);
    return;
  }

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
  if (k === 'enter' && game && game.state === 'title') { openSelect(); return; }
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
  const cfg = effectiveConfig();
  quality.maxPR = Math.min(
    cfg.pr,
    Math.sqrt(cfg.maxPixels / Math.max(1, w * h))
  );
  if (settings.resolution === 'auto') setResolution(Math.min(pixelRatio, quality.maxPR));
  else setResolution(manualPixelRatio(), true);
  updateSettingsInfo();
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
      if (settings.quality === 'auto' && fps < 34 && quality.tier !== 'low') {
        slowStreak++;
        if (slowStreak >= 2) {
          applyQuality(quality.tier === 'high' ? 'medium' : 'low');
          slowStreak = 0;
        }
      } else if (fps > 46) {
        slowStreak = 0;
      }

      if (settings.resolution === 'auto') {
        if (fps < 40) {
          setResolution(pixelRatio - 0.08);
        } else if (fps > 57 && pixelRatio < quality.maxPR) {
          setResolution(pixelRatio + 0.05);
        }
        updateSettingsInfo();
      }
    }
  }

  if (debugVisible && game) {
    ui.debug(
      `FPS ${fps.toFixed(0)}  PR ${pixelRatio.toFixed(2)}  ${quality.tier.toUpperCase()}${settings.quality === 'auto' ? ' (AUTO)' : ''}\n` +
      `SHDW ${renderer.shadowMap.enabled ? 'ON' : 'OFF'}  BLOOM ${bloom.enabled ? 'ON' : 'OFF'}  FX ${effectsForTier(quality.tier).toUpperCase()}  TEX ${texturesForTier(quality.tier).toUpperCase()}  ${quality.software ? 'SOFTWARE' : 'GPU'}\n` +
      `STATE ${game.state}  HP ${game.player.hp.toFixed(0)}  SP ${game.player.meter.toFixed(0)}\n` +
      `WAVE ${game.wave}  ENEMIES ${game.aliveEnemies().length}  POS ${game.player.root.position.x.toFixed(1)},${game.player.root.position.z.toFixed(1)}`
    );
  }
}

tick();
