import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';

const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();

const LOOPING = new Set(['Battle_Idle', 'Walk', 'Run', 'Back_Walk', 'Guard', 'Stage_Idle', 'Awakening']);

// Mai's rig (Bip001) -> the Mixamo rig that ships with the alternate fighter.
// Only the deform bones that drive the silhouette are mapped; fingers, fans,
// ponytail chains and cloth helpers stay on their bind pose.
// Limb chains, used to derive a reliable "child direction" for the bind-pose
// correction. Bone-parent queries are unreliable on the source rig (thighs and
// clavicles are not parented where a humanoid would expect).
const RETARGET_CHAINS = [
  ['Bip001_Pelvis_02', 'Bip001_Spine_03', 'Bip001_Spine1_018', 'Bip001_Neck_019', 'Bip001_Head_020'],
  ['Bip001_L_Clavicle_034', 'Bip001_L_UpperArm_035', 'Bip001_L_Forearm_036', 'Bip001_L_Hand_037'],
  ['Bip001_R_Clavicle_049', 'Bip001_R_UpperArm_050', 'Bip001_R_Forearm_051', 'Bip001_R_Hand_052'],
  ['Bip001_L_Thigh_04', 'Bip001_L_Calf_05', 'Bip001_L_Foot_06', 'Bip001_L_Toe0_07'],
  ['Bip001_R_Thigh_011', 'Bip001_R_Calf_012', 'Bip001_R_Foot_013', 'Bip001_R_Toe0_014'],
];

const RETARGET_PAIRS = [
  ['Bip001_Pelvis_02', 'mixamorigHips_01'],
  ['Bip001_Spine_03', 'mixamorigSpine_02'],
  ['Bip001_Spine1_018', 'mixamorigSpine1_03'],
  ['Bip001_Neck_019', 'mixamorigNeck_05'],
  ['Bip001_Head_020', 'mixamorigHead_06'],
  ['Bip001_L_Clavicle_034', 'mixamorigLeftShoulder_08'],
  ['Bip001_L_UpperArm_035', 'mixamorigLeftArm_09'],
  ['Bip001_L_Forearm_036', 'mixamorigLeftForeArm_010'],
  ['Bip001_L_Hand_037', 'mixamorigLeftHand_011'],
  ['Bip001_R_Clavicle_049', 'mixamorigRightShoulder_032'],
  ['Bip001_R_UpperArm_050', 'mixamorigRightArm_033'],
  ['Bip001_R_Forearm_051', 'mixamorigRightForeArm_034'],
  ['Bip001_R_Hand_052', 'mixamorigRightHand_035'],
  ['Bip001_L_Thigh_04', 'mixamorigLeftUpLeg_055'],
  ['Bip001_L_Calf_05', 'mixamorigLeftLeg_056'],
  ['Bip001_L_Foot_06', 'mixamorigLeftFoot_057'],
  ['Bip001_L_Toe0_07', 'mixamorigLeftToeBase_058'],
  ['Bip001_R_Thigh_011', 'mixamorigRightUpLeg_060'],
  ['Bip001_R_Calf_012', 'mixamorigRightLeg_061'],
  ['Bip001_R_Foot_013', 'mixamorigRightFoot_062'],
  ['Bip001_R_Toe0_014', 'mixamorigRightToeBase_063'],
];

/**
 * Re-target Mai's quaternion clips onto another humanoid rig by transferring
 * each bone's rotation delta from its bind pose. This keeps the original timing
 * and root motion-free performance while letting the alternate fighter share
 * the full move set.
 */
const _sq = new THREE.Quaternion();
const _sa = new THREE.Quaternion();
const _sb = new THREE.Quaternion();

function restWorldRelative(bone, root, cache) {
  if (!bone || bone === root) return new THREE.Quaternion();
  const hit = cache.get(bone);
  if (hit) return hit;
  const q = restWorldRelative(bone.parent, root, cache).clone().multiply(bone.quaternion);
  cache.set(bone, q);
  return q;
}

function sampleTrack(track, t, out) {
  const times = track.times;
  const v = track.values;
  const n = times.length;
  if (n === 1 || t <= times[0]) {
    out.set(v[0], v[1], v[2], v[3]);
    return out;
  }
  if (t >= times[n - 1]) {
    const i = (n - 1) * 4;
    out.set(v[i], v[i + 1], v[i + 2], v[i + 3]);
    return out;
  }
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= t) lo = mid; else hi = mid;
  }
  const t0 = times[lo];
  const t1 = times[hi];
  const a = (t - t0) / Math.max(1e-6, t1 - t0);
  const i0 = lo * 4;
  const i1 = hi * 4;
  _sa.set(v[i0], v[i0 + 1], v[i0 + 2], v[i0 + 3]);
  _sb.set(v[i1], v[i1 + 1], v[i1 + 2], v[i1 + 3]);
  return out.copy(_sa).slerp(_sb, a);
}

function sourceWorldAt(bone, root, trackMap, t, out) {
  const chain = [];
  let b = bone;
  while (b && b !== root) {
    chain.push(b);
    b = b.parent;
  }
  out.identity();
  for (let i = chain.length - 1; i >= 0; i--) {
    const node = chain[i];
    const track = trackMap.get(`${node.name}.quaternion`);
    if (track) sampleTrack(track, t, _sq);
    else _sq.copy(node.quaternion);
    out.multiply(_sq);
  }
  return out;
}

/**
 * Re-target the source rig's clips onto another humanoid rig.
 *
 * Bone-local quaternions cannot be copied between rigs whose bone axes differ
 * (Mai's Bip001 bones and the Mixamo skeleton point down different local axes),
 * so each pose is rebuilt in skeleton space: the source bone's world rotation is
 * offset by the difference between the two bind poses, then converted back into
 * the target's parent space. Only rotations are transferred; translations are
 * left to gameplay so both rigs keep their own proportions and root motion.
 */
export function retargetClips(sourceTemplate, targetTemplate, names = null, mapping = null) {
  const pairDefs = mapping?.pairs || RETARGET_PAIRS;
  const chainDefs = mapping?.chains || RETARGET_CHAINS;
  const srcRoot = sourceTemplate.scene;
  const tgtRoot = targetTemplate.scene;
  const srcBones = new Map();
  const tgtBones = new Map();
  // Animation-only source GLBs are stripped of their skin, so their joints are
  // plain Object3Ds rather than THREE.Bone instances. Accept any named node on
  // the source; the target still has to expose real bones.
  srcRoot.traverse((o) => { if (o.name) srcBones.set(o.name, o); });
  tgtRoot.traverse((o) => { if (o.isBone) tgtBones.set(o.name, o); });

  srcRoot.updateMatrixWorld(true);
  tgtRoot.updateMatrixWorld(true);
  const srcRestCache = new Map();
  const tgtRestCache = new Map();
  const pairs = [];
  for (const [srcName, tgtName] of pairDefs) {
    const sb = srcBones.get(srcName);
    const tb = tgtBones.get(tgtName);
    if (!sb || !tb) continue;
    const srcRest = restWorldRelative(sb, srcRoot, srcRestCache);
    const tgtRest = restWorldRelative(tb, tgtRoot, tgtRestCache);
    pairs.push({
      sb,
      tb,
      srcRestInv: srcRest.clone().invert(),
      tgtRestWorld: tgtRest,
      depth: (() => { let d = 0; for (let p = tb.parent; p && p !== tgtRoot; p = p.parent) d++; return d; })(),
    });
  }
  if (!pairs.length) return [];
  // Parents must be resolved before children so each local rotation can be
  // expressed relative to the already-retargeted parent pose.
  pairs.sort((a, b) => a.depth - b.depth);

  // Per-bone bind-pose correction. The rigs rest in different poses (Mai in an
  // A-pose, the Mixamo fighter in a T-pose), so a raw world delta would leave
  // the limbs pointing in different directions. For each bone we measure the
  // rest direction to its child and rotate the target's rest direction onto the
  // source's. Applying the source delta on top then reproduces the performance
  // while keeping the target's mesh upright.
  const tgtNameOf = new Map(pairDefs);
  const srcChild = new Map();
  const tgtChild = new Map();
  for (const chain of chainDefs) {
    for (let i = 0; i < chain.length - 1; i++) {
      const sA = srcBones.get(chain[i]);
      const sB = srcBones.get(chain[i + 1]);
      const tA = tgtBones.get(tgtNameOf.get(chain[i]));
      const tB = tgtBones.get(tgtNameOf.get(chain[i + 1]));
      if (sA && sB && tA && tB) {
        srcChild.set(sA, sB);
        tgtChild.set(tA, tB);
      }
    }
  }

  const sp = new THREE.Vector3();
  const tp = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const tc = new THREE.Vector3();
  for (const pair of pairs) {
    const sChild = srcChild.get(pair.sb);
    const tChild = tgtChild.get(pair.tb);
    pair.dirCorrection = new THREE.Quaternion();
    if (!sChild || !tChild) continue;
    pair.sb.getWorldPosition(sp);
    pair.tb.getWorldPosition(tp);
    sChild.getWorldPosition(sc);
    tChild.getWorldPosition(tc);
    const sd = sc.sub(sp).normalize();
    const td = tc.sub(tp).normalize();
    if (sd.lengthSq() > 0.5 && td.lengthSq() > 0.5) {
      pair.dirCorrection.setFromUnitVectors(td, sd);
    }
  }

  const byName = new Map(sourceTemplate.clips.map((c) => [c.name, c]));
  const sourceClips = names
    ? names.map((n) => byName.get(n)).filter(Boolean)
    : sourceTemplate.clips;

  const out = [];
  const srcWorld = new THREE.Quaternion();
  const tgtWorld = new THREE.Quaternion();
  const parentWorld = new THREE.Quaternion();
  const local = new THREE.Quaternion();
  const prev = new THREE.Quaternion();

  for (const clip of sourceClips) {
    const trackMap = new Map();
    for (const track of clip.tracks) {
      if (track.name.endsWith('.quaternion')) trackMap.set(track.name, track);
    }

    // Different bones are sampled on different frame grids, so retarget on the
    // union of their key times to keep every bone in sync.
    const timeSet = new Map();
    for (const pair of pairs) {
      const track = trackMap.get(`${pair.sb.name}.quaternion`);
      if (!track) continue;
      for (let i = 0; i < track.times.length; i++) {
        const t = Math.round(track.times[i] * 10000) / 10000;
        if (!timeSet.has(t)) timeSet.set(t, track.times[i]);
      }
    }
    const times = [...timeSet.values()].sort((a, b) => a - b);
    if (!times.length) continue;

    const worldNow = new Map();
    // Unmapped bones keep their rest local rotation, but their world still
    // inherits the pose of the nearest mapped ancestor (e.g. Mixamo's Spine2
    // sits between Spine1 and the shoulders).
    const parentWorldAt = (node, i, out) => {
      if (!node || node === tgtRoot) return out.identity();
      const arr = worldNow.get(node);
      if (arr) return out.copy(arr[i]);
      parentWorldAt(node.parent, i, out);
      return out.multiply(node.quaternion);
    };
    const tracks = [];
    for (const pair of pairs) {
      if (!trackMap.has(`${pair.sb.name}.quaternion`)) continue;
      const values = new Float32Array(times.length * 4);
      const worlds = new Array(times.length);
      for (let i = 0; i < times.length; i++) {
        sourceWorldAt(pair.sb, srcRoot, trackMap, times[i], srcWorld);
        // Source world delta, corrected onto the target's bind direction.
        tgtWorld
          .copy(srcWorld)
          .multiply(pair.srcRestInv)
          .multiply(pair.dirCorrection)
          .multiply(pair.tgtRestWorld);
        parentWorldAt(pair.tb.parent, i, parentWorld);
        local.copy(parentWorld).invert().multiply(tgtWorld);
        // Keep quaternions on the same hemisphere so slerp never long-ways.
        if (i > 0 && prev.dot(local) < 0) {
          local.set(-local.x, -local.y, -local.z, -local.w);
        }
        prev.copy(local);
        const o = i * 4;
        values[o] = local.x;
        values[o + 1] = local.y;
        values[o + 2] = local.z;
        values[o + 3] = local.w;
        worlds[i] = tgtWorld.clone();
      }
      worldNow.set(pair.tb, worlds);
      tracks.push(new THREE.QuaternionKeyframeTrack(`${pair.tb.name}.quaternion`, times.slice(), values));
    }
    if (tracks.length) out.push(new THREE.AnimationClip(clip.name, clip.duration, tracks));
  }
  return out;
}

// Some Sketchfab exports keep only the body's base-colour map and leave the
// outfit on clearcoat/normal maps. Without an explicit palette those meshes
// render pure white, which reads as an unfinished model. These colours give
// the alternate fighter a deliberate shadow-operative look while preserving
// the authored normal/roughness detail.
export const FIGHTER_PALETTES = {
  kage: {
    bodymat: { color: 0xf4efff, roughness: 0.74 },
    hairmat: { color: 0x171320, roughness: 0.34, metalness: 0.08, clearcoat: 0.35, clearcoatRoughness: 0.2 },
    maskmat: {
      color: 0x2a2438, roughness: 0.28, metalness: 0.62,
      clearcoat: 0.9, clearcoatRoughness: 0.12,
      emissive: 0x1b0d33, emissiveIntensity: 0.32,
    },
    hatmat: { color: 0x211a2e, roughness: 0.42, metalness: 0.2 },
    glovemat: {
      color: 0x14111c, roughness: 0.4, metalness: 0.3,
      emissive: 0x59e0e6, emissiveIntensity: 0.07,
    },
    shoesmat: { color: 0x0d0c11, roughness: 0.36, metalness: 0.55 },
    bottommat: { color: 0x1a1626, roughness: 0.64 },
    topmat: {
      color: 0x3a2b5c, roughness: 0.48, metalness: 0.12,
      emissive: 0x12071f, emissiveIntensity: 0.28,
    },
  },
};

function applyMaterialPalette(mat, style) {
  if (!mat || !style) return;
  if (style.color !== undefined && mat.color) mat.color.setHex(style.color);
  if (style.roughness !== undefined) mat.roughness = style.roughness;
  if (style.metalness !== undefined) mat.metalness = style.metalness;
  if (style.clearcoat !== undefined && 'clearcoat' in mat) mat.clearcoat = style.clearcoat;
  if (style.clearcoatRoughness !== undefined && 'clearcoatRoughness' in mat) {
    mat.clearcoatRoughness = style.clearcoatRoughness;
  }
  if (style.emissive !== undefined && mat.emissive) {
    mat.emissive.setHex(style.emissive);
    mat.userData.paletteEmissiveIntensity = style.emissiveIntensity ?? 1;
  }
  mat.userData.paletteStyled = true;
  mat.needsUpdate = true;
}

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

export async function prepareTemplate(gltf, targetHeight = 1.72, opts = {}) {
  const model = gltf.scene;
  const palette = opts.palette || null;
  const hidden = opts.hide || [];
  const doomed = [];
  model.traverse((o) => {
    if (o !== model && hidden.some((re) => re.test(o.name || ''))) doomed.push(o);
  });
  // Remove baked backdrops and other meshes that must not ship with the model.
  for (const o of doomed) o.removeFromParent();
  model.updateMatrixWorld(true);

  // Some rigs ship props as siblings of the skeleton instead of skinned to a
  // bone. Re-parent those onto a bone so they travel with the body animation.
  for (const spec of opts.attach || []) {
    let bone = null;
    const props = [];
    model.traverse((o) => {
      if (!bone && o.isBone && spec.bone.test(o.name || '')) bone = o;
      if (o !== model && spec.match.test(o.name || '')) props.push(o);
    });
    if (!bone) continue;
    for (const prop of props) {
      if (!prop.parent || prop.parent === bone) continue;
      bone.attach(prop);
      if (spec.scale) prop.scale.multiplyScalar(spec.scale);
    }
  }

  // Measure the body only when a prop would otherwise inflate the height.
  const measureSkip = opts.measureSkip || null;
  const measure = () => {
    model.updateMatrixWorld(true);
    if (!measureSkip) return new THREE.Box3().setFromObject(model);
    const box = new THREE.Box3();
    model.traverse((o) => {
      if (!(o.isMesh || o.isSkinnedMesh)) return;
      if (measureSkip.test(o.name || '')) return;
      box.union(new THREE.Box3().setFromObject(o));
    });
    return box;
  };

  // Hide the baked ground-shadow card that ships with this model.
  model.traverse((o) => {
    if (o.name && /shadow/i.test(o.name)) o.visible = false;
    if (o.isMesh || o.isSkinnedMesh) {
      o.castShadow = true;
      o.receiveShadow = false;
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const mat of mats) {
        const style = palette && mat.name ? palette[mat.name.toLowerCase()] : null;
        if (style) applyMaterialPalette(mat, style);
      }
      // Enlarge the bind-pose bounds so animation cannot pop out of the frustum.
      if (o.geometry) {
        o.geometry.computeBoundingSphere();
        if (o.geometry.boundingSphere) o.geometry.boundingSphere.radius *= 2;
      }
      o.frustumCulled = true;
    }
  });
  model.updateMatrixWorld(true);
  let box = measure();
  const h = Math.max(0.001, box.max.y - box.min.y);
  const s = targetHeight / h;
  model.scale.multiplyScalar(s);
  model.updateMatrixWorld(true);
  box = measure();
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
    modelYaw: 0,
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
    const modelYaw = opts.modelYaw ?? template.modelYaw ?? 0;
    if (modelYaw) model.rotation.y += modelYaw;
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
          c.emissiveIntensity = c.userData.paletteEmissiveIntensity
            ?? (this.isPlayer ? 0.45 : 0.14);
        }
        if (c.roughness !== undefined && !c.userData.paletteStyled) c.roughness = Math.max(0.6, c.roughness);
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
          m.emissiveIntensity = m.userData.paletteEmissiveIntensity
            ?? (this.isPlayer ? 0.9 : 0.62);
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
    // Materials are cloned per fighter, but maps and geometry are shared with
    // the template. Dispose the clones only, otherwise switching fighters (or
    // recycling an enemy) would force every texture to re-upload.
    for (const m of this.materials) m.dispose?.();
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
