import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { makeGlow } from './textures.js';

const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();

const LOOPING = new Set(['Battle_Idle', 'Walk', 'Run', 'Back_Walk', 'Guard', 'Stage_Idle', 'Awakening']);

function makeBlobTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 8, 64, 64, 62);
  g.addColorStop(0, 'rgba(0,0,0,0.85)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.38)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
let BLOB_TEX = null;

// Enemy "shadow assassin" palette: keep texture detail but shift the hue toward
// a cold syndicate colour so the clones read as a separate faction.
function applyCoolTint(mat, color) {
  mat.color = new THREE.Color(1, 1, 1);
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uCool = { value: color.clone() };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uCool;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float coolLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(coolLum) * uCool * 0.95, 0.96);`
      );
    mat.userData.coolShader = shader;
    mat.userData.coolApplied = shader.fragmentShader.includes('coolLum');
  };
  const cacheKey = `cool-tint-${color.getHexString()}`;
  mat.customProgramCacheKey = () => cacheKey;
  mat.needsUpdate = true;
}

function makeHealthTexture() {
  const c = document.createElement('canvas');
  c.width = 160; c.height = 16;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = THREE.LinearFilter;
  return { canvas: c, ctx: c.getContext('2d'), texture: t };
}

function drawHealth(bar, frac, color = '#ff3158') {
  const { ctx, canvas } = bar;
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(4,4,8,0.82)';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(245,240,230,0.34)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(1, 1, w - 2, h - 2);
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, '#7b0c20');
  grad.addColorStop(0.6, color);
  grad.addColorStop(1, '#ff93a4');
  ctx.fillStyle = grad;
  ctx.fillRect(3, 3, Math.max(0, (w - 6) * frac), h - 6);
  ctx.fillStyle = 'rgba(255,255,255,0.24)';
  ctx.fillRect(3, 3, Math.max(0, (w - 6) * frac), 2);
  bar.texture.needsUpdate = true;
}

export async function prepareTemplate(gltf, targetHeight = 1.72) {
  const model = gltf.scene;
  // Hide the baked ground-shadow card that ships with this model.
  model.traverse((o) => {
    if (o.name && /shadow/i.test(o.name)) o.visible = false;
    if (o.isMesh || o.isSkinnedMesh) {
      o.castShadow = true;
      o.receiveShadow = false;
      // Enlarge the bind-pose bounds so animation cannot pop out of the frustum.
      if (o.geometry) {
        o.geometry.computeBoundingSphere();
        if (o.geometry.boundingSphere) o.geometry.boundingSphere.radius *= 2;
      }
      o.frustumCulled = true;
    }
  });
  model.updateMatrixWorld(true);
  let box = new THREE.Box3().setFromObject(model);
  const h = Math.max(0.001, box.max.y - box.min.y);
  const s = targetHeight / h;
  model.scale.multiplyScalar(s);
  model.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(model);
  model.position.x -= (box.min.x + box.max.x) / 2;
  model.position.z -= (box.min.z + box.max.z) / 2;
  model.position.y -= box.min.y;
  model.updateMatrixWorld(true);

  // Detect animated bones so secondary motion does not accumulate.
  const animated = new Set();
  for (const clip of gltf.animations) {
    for (const track of clip.tracks) {
      const name = track.name.split('.')[0];
      animated.add(name);
    }
  }
  const secondary = [];
  const seen = new Set();
  model.traverse((o) => {
    if (!o.isBone) return;
    const n = o.name || '';
    if (/(Ponytail|Bast|Xtra04|Xtra05|Skirt|Hair)/i.test(n) && !seen.has(n)) {
      seen.add(n);
      secondary.push({
        bone: o,
        rest: o.quaternion.clone(),
        animated: animated.has(n),
        phase: Math.random() * 6.28,
        amt: /Ponytail/i.test(n) ? 0.8 : 0.35,
      });
    }
  });

  return {
    scene: model,
    clips: gltf.animations,
    animations: gltf.animations,
    height: targetHeight,
    secondary,
    box,
  };
}

export class Fighter {
  constructor(template, scene, opts = {}) {
    this.template = template;
    this.scene = scene;
    this.name = opts.name || 'fighter';
    this.team = opts.team || 'enemy';
    this.isPlayer = this.team === 'player';
    this.isBoss = !!opts.boss;
    this.maxHp = opts.maxHp ?? 100;
    this.hp = this.maxHp;
    this.speed = opts.speed ?? 4.2;
    this.tint = new THREE.Color(opts.tint ?? 0xffffff);
    this.glow = new THREE.Color(opts.glow ?? 0xff3158);
    this.radius = 0.44;
    this.root = new THREE.Group();
    this.root.name = this.name;
    this.root.position.copy(opts.position ?? new THREE.Vector3());

    const model = cloneSkeleton(template.scene);
    this.model = model;
    if (opts.scale && opts.scale !== 1) {
      model.scale.multiplyScalar(opts.scale);
      model.position.multiplyScalar(opts.scale);
      model.position.y = 0;
    }
    this.height = template.height * (opts.scale ?? 1);
    this.root.add(model);
    scene.add(this.root);

    this.materials = [];
    model.traverse((o) => {
      if (!o.isMesh && !o.isSkinnedMesh) return;
      o.castShadow = true;
      o.receiveShadow = false;
      o.frustumCulled = true;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const cloned = mats.map((m) => {
        const c = m.clone();
        if (this.isPlayer) {
          if (c.color) c.color.multiply(this.tint);
        } else {
          applyCoolTint(c, this.tint);
        }
        if (c.emissive) {
          c.userData.baseEmissive = c.emissive.clone();
          c.userData.baseEmissiveIntensity = c.emissiveIntensity ?? 1;
          c.emissive.multiply(this.glow);
          c.emissiveIntensity = this.isPlayer ? 0.45 : 0.14;
        }
        if (c.roughness !== undefined) c.roughness = Math.max(0.6, c.roughness);
        c.envMapIntensity = 0.85;
        c.side = THREE.DoubleSide;
        this.materials.push(c);
        return c;
      });
      o.material = Array.isArray(o.material) ? cloned : cloned[0];
    });

    // blob contact shadow
    if (!BLOB_TEX) BLOB_TEX = makeBlobTexture();
    const blobMat = new THREE.MeshBasicMaterial({ map: BLOB_TEX, transparent: true, opacity: 0.55, depthWrite: false, color: 0x000000, polygonOffset: true, polygonOffsetFactor: -2 });
    this.blob = new THREE.Mesh(new THREE.PlaneGeometry(1.55, 1.55), blobMat);
    this.blob.rotation.x = -Math.PI / 2;
    this.blob.position.y = 0.028;
    this.root.add(this.blob);

    this.mixer = new THREE.AnimationMixer(model);
    this.actions = new Map();
    for (const clip of template.clips) {
      const a = this.mixer.clipAction(clip);
      a.enabled = true;
      this.actions.set(clip.name, a);
    }
    this.current = null;
    this.currentName = '';
    this.onFinish = null;
    this.finishedOnce = false;
    this.mixer.addEventListener('finished', (e) => {
      if (e.action === this.current && this.onFinish) {
        const fn = this.onFinish;
        this.onFinish = null;
        fn(e.action);
      }
    });

    // health bar
    this.hpBar = null;
    if (opts.healthBar) {
      const bar = makeHealthTexture();
      drawHealth(bar, 1, this.isBoss ? '#f5c04a' : '#ff3158');
      const mat = new THREE.SpriteMaterial({ map: bar.texture, transparent: true, depthWrite: false, depthTest: false, opacity: 0.95 });
      const sprite = new THREE.Sprite(mat);
      const y = this.height + 0.32;
      sprite.position.set(0, y, 0);
      sprite.scale.set(1.24, 0.135, 1);
      sprite.renderOrder = 5;
      this.root.add(sprite);
      this.hpBar = { sprite, ...bar, frac: 1, y };
    }

    this.vel = new THREE.Vector3();
    this.facing = new THREE.Vector3(0, 0, -1);
    this.yaw = Math.PI;
    this.root.rotation.y = this.yaw;
    this.flashTimer = 0;
    this.fade = 1;
    this.alive = true;

    // secondary-motion bookkeeping
    this.secondary = template.secondary.map((s) => ({ ...s, bone: this.model.getObjectByName(s.bone.name) })).filter((s) => s.bone);
    this.swayTime = Math.random() * 10;
  }

  setTintColor(color, glow) {
    this.tint.set(color);
    if (glow) this.glow.set(glow);
    for (const m of this.materials) {
      if (m.color) m.color.set(color);
      if (m.emissive) { m.emissive.copy(m.userData.baseEmissive ?? m.emissive).multiply(this.glow); }
    }
  }

  play(name, { fade = 0.14, timeScale = 1, restart = false, loop = null } = {}) {
    const action = this.actions.get(name);
    if (!action) return null;
    if (this.current === action && !restart) {
      action.setEffectiveTimeScale(timeScale);
      return action;
    }
    const isLoop = loop === null ? LOOPING.has(name) : loop;
    const prev = this.current;
    action.reset();
    action.enabled = true;
    action.setEffectiveTimeScale(timeScale);
    action.setEffectiveWeight(1);
    action.setLoop(isLoop ? THREE.LoopRepeat : THREE.LoopOnce, isLoop ? Infinity : 1);
    action.clampWhenFinished = !isLoop;
    action.play();
    if (prev && prev !== action) {
      action.crossFadeFrom(prev, fade, false);
    }
    this.current = action;
    this.currentName = name;
    return action;
  }

  setOnFinish(fn) {
    this.onFinish = fn;
  }

  getAction(name) {
    return this.actions.get(name);
  }

  setFacingDir(dir) {
    if (!dir || (dir.x === 0 && dir.z === 0)) return;
    // Authored model faces +Z; convert world direction to yaw.
    this.yaw = Math.atan2(dir.x, dir.z);
    this.facing.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
  }

  faceTowards(point) {
    _v.copy(point).sub(this.root.position); _v.y = 0;
    if (_v.lengthSq() > 0.0001) this.setFacingDir(_v.normalize());
  }

  update(dt, elapsed) {
    this.mixer.update(dt);
    this.swayTime += dt;
    this.root.rotation.y = this.yaw;
    // secondary cloth / hair motion, applied after the mixer
    if (this.secondary.length) {
      const localX = this.vel.x * Math.cos(this.yaw) - this.vel.z * Math.sin(this.yaw);
      const localZ = this.vel.x * Math.sin(this.yaw) + this.vel.z * Math.cos(this.yaw);
      for (const s of this.secondary) {
        const b = s.bone;
        if (!s.animated) b.quaternion.copy(s.rest);
        const k = s.amt;
        const sx = THREE.MathUtils.clamp(localZ * 0.011, -0.13, 0.13) * k + Math.sin(this.swayTime * 2.6 + s.phase) * 0.018 * k;
        const sz = THREE.MathUtils.clamp(-localX * 0.013, -0.14, 0.14) * k + Math.cos(this.swayTime * 2.1 + s.phase) * 0.015 * k;
        _e.set(sx, 0, sz);
        _q.setFromEuler(_e);
        b.quaternion.multiply(_q);
      }
    }

    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      const on = this.flashTimer > 0;
      for (const m of this.materials) {
        if (!m.emissive) continue;
        if (on) {
          m.emissive.setRGB(1, 0.18, 0.22);
          m.emissiveIntensity = 3.4;
        } else {
          m.emissive.copy(m.userData.baseEmissive ?? m.emissive).multiply(this.glow);
          m.emissiveIntensity = this.isPlayer ? 0.9 : 0.62;
        }
      }
    }

    if (this.hpBar) {
      const frac = Math.max(0, this.hp / this.maxHp);
      if (frac !== this.hpBar.frac) {
        this.hpBar.frac = frac;
        drawHealth(this.hpBar, frac, this.isBoss ? '#f5c04a' : '#ff3158');
        this.hpBar.sprite.material.opacity = 1;
      }
      if (frac >= 0.999 && !this.isBoss) {
        this.hpBar.sprite.material.opacity = Math.max(0, this.hpBar.sprite.material.opacity - dt * 1.6);
      }
    }
    if (this.blob) {
      this.blob.material.opacity = this.alive ? 0.5 : Math.max(0, this.blob.material.opacity - dt * 0.6);
    }
  }

  flash(seconds = 0.09) {
    this.flashTimer = seconds;
  }

  setVisible(v) {
    this.root.visible = v;
  }

  remove() {
    this.scene.remove(this.root);
    this.mixer.stopAllAction();
    for (const m of this.materials) {
      for (const key of ['map', 'normalMap', 'emissiveMap', 'roughnessMap', 'metalnessMap', 'alphaMap']) {
        if (m[key]) m[key].dispose?.();
      }
      m.dispose?.();
    }
    this.blob.geometry.dispose();
    this.blob.material.dispose();
    if (this.hpBar) this.hpBar.texture.dispose();
  }

  // world-space helpers used by effects
  getBoneWorld(re, target = new THREE.Vector3()) {
    let bone = null;
    this.model.traverse((o) => { if (!bone && o.isBone && re.test(o.name)) bone = o; });
    if (bone) {
      bone.updateWorldMatrix(true, false);
      return target.setFromMatrixPosition(bone.matrixWorld);
    }
    return target.copy(this.root.position).setY(1.2);
  }
}
