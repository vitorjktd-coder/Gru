import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Procedural animation authoring
//
// Mai ships with a full motion-captured move set. Kage and the Shadow Empress
// do not, so this module authors their clips directly on their own skeletons.
//
// Poses are described as world-space aim directions for each limb instead of
// Euler angles. A direction is intuitive ("the right forearm points forward and
// slightly up") and it survives the very different bind poses of the two rigs
// (Mixamo T-pose vs. Blender A-pose). The solver converts the directions into
// bone-local quaternions, then bakes ordinary AnimationClips that Three.js can
// blend, loop and cross-fade exactly like the authored Mai clips.
// ---------------------------------------------------------------------------

const D2R = Math.PI / 180;
const V = (x, y, z) => new THREE.Vector3(x, y, z).normalize();
const IDENTITY = new THREE.Quaternion();

const SEMANTIC_ALIASES = {
  kage: {
    hips: ['mixamorigHips_01'],
    spine: ['mixamorigSpine_02'],
    chest: ['mixamorigSpine2_04', 'mixamorigSpine1_03'],
    neck: ['mixamorigNeck_05'],
    head: ['mixamorigHead_06'],
    shoulderL: ['mixamorigLeftShoulder_08'],
    armL: ['mixamorigLeftArm_09'],
    forearmL: ['mixamorigLeftForeArm_010'],
    handL: ['mixamorigLeftHand_011'],
    shoulderR: ['mixamorigRightShoulder_032'],
    armR: ['mixamorigRightArm_033'],
    forearmR: ['mixamorigRightForeArm_034'],
    handR: ['mixamorigRightHand_035'],
    thighL: ['mixamorigLeftUpLeg_055'],
    shinL: ['mixamorigLeftLeg_056'],
    footL: ['mixamorigLeftFoot_057'],
    toeL: ['mixamorigLeftToeBase_058'],
    thighR: ['mixamorigRightUpLeg_060'],
    shinR: ['mixamorigRightLeg_061'],
    footR: ['mixamorigRightFoot_062'],
    toeR: ['mixamorigRightToeBase_063'],
  },
  empress: {
    hips: ['DEF-spine_nier1_rig', 'DEF-spine'],
    spine: ['DEF-spine001_nier1_rig', 'DEF-spine.001_nier1_rig'],
    chest: ['DEF-spine003_nier1_rig', 'DEF-spine.003_nier1_rig'],
    neck: ['DEF-spine005_nier1_rig', 'DEF-spine.005_nier1_rig'],
    head: ['DEF-spine006_nier1_rig', 'DEF-spine.006_nier1_rig'],
    shoulderL: ['DEF-shoulderL_nier1_rig', 'DEF-shoulder.L_nier1_rig'],
    armL: ['DEF-upper_armL_nier1_rig', 'DEF-upper_arm.L_nier1_rig'],
    forearmL: ['DEF-forearmL_nier1_rig', 'DEF-forearm.L_nier1_rig'],
    handL: ['DEF-handL_nier1_rig', 'DEF-hand.L_nier1_rig'],
    shoulderR: ['DEF-shoulderR_nier1_rig', 'DEF-shoulder.R_nier1_rig'],
    armR: ['DEF-upper_armR_nier1_rig', 'DEF-upper_arm.R_nier1_rig'],
    forearmR: ['DEF-forearmR_nier1_rig', 'DEF-forearm.R_nier1_rig'],
    handR: ['DEF-handR_nier1_rig', 'DEF-hand.R_nier1_rig'],
    thighL: ['DEF-thighL_nier1_rig', 'DEF-thigh.L_nier1_rig'],
    shinL: ['DEF-shinL_nier1_rig', 'DEF-shin.L_nier1_rig'],
    footL: ['DEF-footL_nier1_rig', 'DEF-foot.L_nier1_rig'],
    toeL: ['DEF-toeL_nier1_rig', 'DEF-toe.L_nier1_rig'],
    thighR: ['DEF-thighR_nier1_rig', 'DEF-thigh.R_nier1_rig'],
    shinR: ['DEF-shinR_nier1_rig', 'DEF-shin.R_nier1_rig'],
    footR: ['DEF-footR_nier1_rig', 'DEF-foot.R_nier1_rig'],
    toeR: ['DEF-toeR_nier1_rig', 'DEF-toe.R_nier1_rig'],
  },
};

// Semantic parent used to derive a bone's rest aim direction.
const AIM_CHILD = {
  hips: 'spine',
  spine: 'chest',
  chest: 'neck',
  neck: 'head',
  head: 'headTop',
  shoulderL: 'armL',
  armL: 'forearmL',
  forearmL: 'handL',
  handL: 'fingersL',
  shoulderR: 'armR',
  armR: 'forearmR',
  forearmR: 'handR',
  handR: 'fingersR',
  thighL: 'shinL',
  shinL: 'footL',
  footL: 'toeL',
  thighR: 'shinR',
  shinR: 'footR',
  footR: 'toeR',
};

function normalizeName(name) {
  return (name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function findSemanticBones(model, rigKey) {
  const aliases = SEMANTIC_ALIASES[rigKey];
  if (!aliases) throw new Error(`Unknown animation rig: ${rigKey}`);
  const byExact = new Map();
  const byNormalized = new Map();
  model.traverse((o) => {
    if (!o.isBone) return;
    byExact.set(o.name, o);
    const key = normalizeName(o.name);
    if (!byNormalized.has(key)) byNormalized.set(key, o);
  });
  const map = {};
  const boneToSemantic = new Map();
  for (const [semantic, names] of Object.entries(aliases)) {
    let bone = null;
    for (const name of names) {
      bone = byExact.get(name) || byNormalized.get(normalizeName(name)) || null;
      if (bone) break;
    }
    if (bone) {
      map[semantic] = bone;
      boneToSemantic.set(bone, semantic);
    }
  }
  return { map, boneToSemantic };
}

function firstBoneDescendant(bone) {
  let found = null;
  bone.traverse((o) => {
    if (!found && o !== bone && o.isBone) found = o;
  });
  return found;
}

export function createPoseRig(model, rigKey) {
  model.updateMatrixWorld(true);
  const rootWorldQ = model.getWorldQuaternion(new THREE.Quaternion());
  const rootWorldInv = rootWorldQ.clone().invert();
  const { map, boneToSemantic } = findSemanticBones(model, rigKey);
  const bones = [];
  const restLocal = new Map();
  const restWorld = new Map();
  const restPos = new Map();
  const restLocalPos = new Map();
  const aimDir = new Map();
  const parentRestMatrix = new Map();

  const rootWorldPos = model.getWorldPosition(new THREE.Vector3());
  const rootMatrixWorld = model.matrixWorld.clone();

  model.traverse((o) => {
    if (o.isBone) bones.push(o);
    restLocal.set(o, o.quaternion.clone());
    const wq = o.getWorldQuaternion(new THREE.Quaternion());
    restWorld.set(o, rootWorldInv.clone().multiply(wq));
    if (o.isBone) {
      restLocalPos.set(o, o.position.clone());
      const wp = o.getWorldPosition(new THREE.Vector3());
      restPos.set(o, wp.sub(rootWorldPos).applyQuaternion(rootWorldInv));
    }
  });

  const semanticChild = {};
  for (const [sem, childSem] of Object.entries(AIM_CHILD)) {
    if (childSem === 'headTop') {
      const n = map.neck;
      const h = map.head;
      if (n && h) semanticChild[sem] = restPos.get(h).clone().sub(restPos.get(n)).normalize();
      continue;
    }
    if (childSem === 'fingersL' || childSem === 'fingersR') {
      const hand = map[childSem === 'fingersL' ? 'handL' : 'handR'];
      if (hand) {
        const child = firstBoneDescendant(hand);
        if (child && restPos.has(child)) {
          semanticChild[sem] = restPos.get(child).clone().sub(restPos.get(hand)).normalize();
        }
      }
      continue;
    }
    const parent = map[sem];
    const child = map[childSem];
    if (parent && child && restPos.has(parent) && restPos.has(child)) {
      semanticChild[sem] = restPos.get(child).clone().sub(restPos.get(parent)).normalize();
    }
  }

  for (const bone of bones) {
    const sem = boneToSemantic.get(bone);
    if (!sem) continue;
    const dir = semanticChild[sem];
    if (dir) {
      aimDir.set(bone, dir);
    } else {
      const child = firstBoneDescendant(bone);
      if (child && restPos.has(child)) {
        aimDir.set(bone, restPos.get(child).clone().sub(restPos.get(bone)).normalize());
      } else {
        aimDir.set(bone, V(0, 0, 1));
      }
    }
  }

  // Parent's rest world matrix in model space, used to convert hip offsets into
  // the hip bone's local space without fighting the export's armature scaling.
  const hips = map.hips;
  const hipParent = hips && hips.parent;
  if (hipParent) {
    const parentWorld = hipParent.matrixWorld.clone();
    parentRestMatrix.set(hips, rootMatrixWorld.clone().invert().multiply(parentWorld));
  } else if (hips) {
    parentRestMatrix.set(hips, new THREE.Matrix4());
  }

  return {
    model,
    rigKey,
    map,
    boneToSemantic,
    bones,
    restLocal,
    restWorld,
    restPos,
    restLocalPos,
    aimDir,
    parentRestMatrix,
    hips,
    rootWorldInv,
    rootWorldQ,
  };
}

function resolveDir(value) {
  if (!value) return null;
  if (value.isVector3) return value.clone().normalize();
  return V(value[0] || 0, value[1] || 0, value[2] || 0);
}

// Convert one authored pose into local quaternions for every semantic bone.
function solvePose(rig, pose) {
  const dirs = pose.dirs || pose;
  const twist = pose.twist || {};
  const desired = new Map();
  const locals = new Map();

  const targetBySemantic = {};
  for (const [sem, value] of Object.entries(dirs)) {
    const worldDir = resolveDir(value);
    // Authoring space is the character's own upright frame (+Y up, +Z forward).
    // Sketchfab exports sometimes rotate the whole armature (2B is Z-up), so
    // convert the direction into the skeleton's model space first.
    targetBySemantic[sem] = worldDir ? worldDir.applyQuaternion(rig.rootWorldInv).normalize() : null;
  }

  for (const bone of rig.bones) {
    const parent = bone.parent;
    let parentWorld;
    if (parent && desired.has(parent)) parentWorld = desired.get(parent);
    else if (parent && rig.restWorld.has(parent)) parentWorld = rig.restWorld.get(parent);
    else parentWorld = IDENTITY;

    const sem = rig.boneToSemantic.get(bone);
    const target = sem ? targetBySemantic[sem] : null;
    let want;
    if (target && rig.aimDir.has(bone)) {
      const swing = new THREE.Quaternion().setFromUnitVectors(rig.aimDir.get(bone), target);
      want = swing.multiply(rig.restWorld.get(bone).clone());
      const deg = twist[sem] || 0;
      if (deg) {
        want.premultiply(new THREE.Quaternion().setFromAxisAngle(target, deg * D2R));
      }
    } else {
      want = parentWorld.clone().multiply(rig.restLocal.get(bone) || IDENTITY);
    }
    desired.set(bone, want);
    if (sem && target) {
      locals.set(bone, parentWorld.clone().invert().multiply(want));
    }
  }
  return locals;
}

function hipLocalPosition(rig, offset) {
  const hips = rig.hips;
  if (!hips) return null;
  const base = rig.restPos.get(hips).clone();
  const worldOffset = new THREE.Vector3(offset[0] || 0, offset[1] || 0, offset[2] || 0)
    .applyQuaternion(rig.rootWorldInv);
  const target = base.add(worldOffset);
  const parentMatrix = rig.parentRestMatrix.get(hips);
  if (parentMatrix) return target.applyMatrix4(parentMatrix.clone().invert());
  return target;
}

function bakeClip(rig, name, keys, duration, { loop = false } = {}) {
  if (!keys.length) return null;
  const times = keys.map((k) => k.t);
  const orderedBones = rig.bones.filter((b) => rig.boneToSemantic.has(b));
  const localsByKey = keys.map((k) => solvePose(rig, k.pose || k));
  const tracks = [];

  for (const bone of orderedBones) {
    const values = new Float32Array(keys.length * 4);
    for (let i = 0; i < keys.length; i++) {
      const q = localsByKey[i].get(bone) || rig.restLocal.get(bone) || IDENTITY;
      values[i * 4] = q.x;
      values[i * 4 + 1] = q.y;
      values[i * 4 + 2] = q.z;
      values[i * 4 + 3] = q.w;
    }
    tracks.push(new THREE.QuaternionKeyframeTrack(`${bone.name}.quaternion`, times.slice(), values));
  }

  const hips = rig.hips;
  if (hips) {
    const values = new Float32Array(keys.length * 3);
    for (let i = 0; i < keys.length; i++) {
      const offset = (keys[i].pose || keys[i]).hips || [0, 0, 0];
      const p = hipLocalPosition(rig, offset) || rig.restLocalPos.get(hips);
      values[i * 3] = p.x;
      values[i * 3 + 1] = p.y;
      values[i * 3 + 2] = p.z;
    }
    tracks.push(new THREE.VectorKeyframeTrack(`${hips.name}.position`, times.slice(), values));
  }

  return new THREE.AnimationClip(name, duration, tracks);
}

// ---------------------------------------------------------------------------
// Pose vocabulary
//
// Directions are in character space: +Y up, +Z forward (the direction the
// fighter faces), +X to the fighter's left. The right side of the body is -X.
// ---------------------------------------------------------------------------

const STAND = {
  hips: V(0, 1, 0.02),
  spine: V(0, 1, 0.035),
  chest: V(0.01, 1, 0.02),
  neck: V(0, 1, -0.02),
  head: V(0, 1, 0.01),
  shoulderL: V(1, 0.02, -0.18),
  shoulderR: V(-1, 0.02, -0.18),
  armL: V(0.12, -1, 0.04),
  forearmL: V(0.07, -0.7, 0.71),
  handL: V(0.04, -0.45, 0.89),
  armR: V(-0.12, -1, 0.04),
  forearmR: V(-0.07, -0.7, 0.71),
  handR: V(-0.04, -0.45, 0.89),
  thighL: V(0.055, -1, 0.015),
  shinL: V(0.025, -1, -0.075),
  footL: V(0, -0.18, 1),
  thighR: V(-0.055, -1, 0.015),
  shinR: V(-0.025, -1, -0.075),
  footR: V(0, -0.18, 1),
};

const COMBAT = {
  hips: V(0, 1, 0.03),
  spine: V(0.02, 1, 0.08),
  chest: V(0.03, 1, 0.06),
  neck: V(0, 1, -0.04),
  head: V(0, 1, 0.03),
  shoulderL: V(1, 0.06, -0.05),
  shoulderR: V(-1, 0.06, -0.05),
  // Elbows sit below the shoulders and the forearms angle up and forward, so
  // the guard reads as a bent fighting stance instead of a T-pose.
  armL: V(0.32, -0.9, -0.2),
  forearmL: V(0.06, 0.2, 0.98),
  handL: V(0.02, 0.26, 0.97),
  armR: V(-0.32, -0.88, -0.18),
  forearmR: V(-0.05, 0.22, 0.98),
  handR: V(-0.02, 0.28, 0.96),
  thighL: V(0.11, -1, 0.08),
  shinL: V(0.02, -1, -0.2),
  footL: V(0, -0.1, 1),
  thighR: V(-0.13, -1, 0.04),
  shinR: V(-0.03, -1, -0.16),
  footR: V(0, -0.1, 1),
};

function pose(dirs, opts = {}) {
  return { dirs: { ...dirs }, twist: opts.twist || {}, hips: opts.hips || [0, 0, 0] };
}

function P(overrides = {}, opts = {}) {
  return pose({ ...STAND, ...overrides }, opts);
}

function C(overrides = {}, opts = {}) {
  return pose({ ...COMBAT, ...overrides }, opts);
}

// A compact helper for limb overrides in attack poses.
function limbs(overrides) {
  return overrides;
}

// ---------------------------------------------------------------------------
// Kage — shadow-operative claw style. Low, coiled stances, wide claw arcs and
// a lot of shoulder/torso rotation.
// ---------------------------------------------------------------------------

function kageIdle() {
  return C({
    armL: V(0.22, -0.95, -0.1),
    forearmL: V(0.05, -0.42, 0.9),
    handL: V(0.02, -0.16, 0.99),
    armR: V(-0.22, -0.94, -0.08),
    forearmR: V(-0.04, -0.4, 0.91),
    handR: V(-0.02, -0.14, 0.99),
    thighL: V(0.14, -1, 0.1),
    shinL: V(0.02, -1, -0.22),
    thighR: V(-0.16, -1, 0.02),
    shinR: V(-0.03, -1, -0.18),
  }, { hips: [0, -0.04, 0] });
}

function kageBattleIdle() {
  return C({
    spine: V(0.02, 1, 0.14),
    chest: V(0.06, 1, 0.06),
    armL: V(0.28, -0.9, -0.18),
    forearmL: V(-0.18, 0.32, 0.93),
    handL: V(-0.12, 0.38, 0.91),
    armR: V(-0.28, -0.88, -0.16),
    forearmR: V(0.18, 0.34, 0.92),
    handR: V(0.12, 0.4, 0.9),
    thighL: V(0.15, -1, 0.12),
    shinL: V(0.02, -1, -0.24),
    thighR: V(-0.16, -1, -0.02),
    shinR: V(-0.03, -1, -0.2),
  }, { hips: [0, -0.06, 0], twist: { chest: 4 } });
}

function kageWalk(phase) {
  const s = Math.sin(phase * Math.PI * 2);
  const c = Math.cos(phase * Math.PI * 2);
  const front = s;
  const back = -s;
  return C({
    spine: V(0.02, 1, 0.1 + 0.02 * c),
    chest: V(0.04, 1, 0.07 + 0.02 * c),
    armL: V(0.2, -0.95, -0.06 + 0.03 * c),
    forearmL: V(0.05, -0.5, 0.86 - 0.1 * s),
    armR: V(-0.2, -0.95, -0.04 - 0.03 * c),
    forearmR: V(-0.04, -0.5, 0.86 + 0.1 * s),
    thighL: V(0.12, -1, 0.06 + 0.33 * front),
    shinL: V(0.02, -1, -0.2 - 0.18 * Math.max(0, front)),
    thighR: V(-0.13, -1, 0.06 + 0.33 * back),
    shinR: V(-0.03, -1, -0.2 - 0.18 * Math.max(0, back)),
  }, { hips: [0, -0.05 + 0.025 * Math.abs(c), 0], twist: { chest: 4 * s } });
}

function kageRun(phase) {
  const s = Math.sin(phase * Math.PI * 2);
  const c = Math.cos(phase * Math.PI * 2);
  const front = s;
  const back = -s;
  return C({
    spine: V(0.03, 1, 0.22),
    chest: V(0.05, 1, 0.14),
    armL: V(0.18, -0.86, 0.34 + 0.12 * c),
    forearmL: V(0.04, -0.25, 0.97),
    armR: V(-0.18, -0.86, 0.34 - 0.12 * c),
    forearmR: V(-0.04, -0.25, 0.97),
    thighL: V(0.11, -1, 0.06 + 0.55 * front),
    shinL: V(0.02, -1, -0.28 - 0.4 * Math.max(0, front)),
    thighR: V(-0.12, -1, 0.06 + 0.55 * back),
    shinR: V(-0.03, -1, -0.28 - 0.4 * Math.max(0, back)),
  }, { hips: [0, -0.06 + 0.05 * Math.abs(c), 0], twist: { chest: 7 * s } });
}

function kageGuard() {
  return C({
    spine: V(0.02, 1, 0.18),
    chest: V(0.04, 1, 0.14),
    neck: V(0, 1, -0.05),
    armL: V(0.34, -0.62, 0.56),
    forearmL: V(-0.1, 0.66, 0.74),
    handL: V(-0.04, 0.7, 0.71),
    armR: V(-0.34, -0.62, 0.56),
    forearmR: V(0.1, 0.66, 0.74),
    handR: V(0.04, 0.7, 0.71),
    thighL: V(0.15, -1, 0.1),
    shinL: V(0.02, -1, -0.26),
    thighR: V(-0.17, -1, -0.02),
    shinR: V(-0.03, -1, -0.22),
  }, { hips: [0, -0.09, 0] });
}

function kageRoll() {
  return C({
    spine: V(0, 1, 0.5),
    chest: V(0, 1, 0.62),
    neck: V(0, 0.7, 0.7),
    head: V(0, 0.5, 0.8),
    armL: V(0.4, -0.65, 0.65),
    forearmL: V(0.18, 0.25, 0.95),
    handL: V(0.1, 0.3, 0.95),
    armR: V(-0.4, -0.65, 0.65),
    forearmR: V(-0.18, 0.25, 0.95),
    handR: V(-0.1, 0.3, 0.95),
    thighL: V(0.16, -0.7, 0.7),
    shinL: V(0.05, -0.2, 0.98),
    footL: V(0, 0.3, 0.95),
    thighR: V(-0.16, -0.7, 0.7),
    shinR: V(-0.05, -0.2, 0.98),
    footR: V(0, 0.3, 0.95),
  }, { hips: [0, -0.42, 0.06] });
}

function kageAttack1() {
  // Right claw rakes across the body from high outside to low inside.
  return C({
    spine: V(0.02, 1, 0.16),
    chest: V(0.06, 1, 0.08),
    armR: V(-0.55, -0.12, 0.82),
    forearmR: V(0.48, 0.18, 0.86),
    handR: V(0.62, 0.08, 0.78),
    armL: V(0.4, -0.85, -0.14),
    forearmL: V(0.04, 0.28, 0.96),
    handL: V(0.02, 0.34, 0.94),
  }, { hips: [0, -0.05, 0], twist: { chest: 24, spine: 10 } });
}

function kageAttack2() {
  // Left backhand rake.
  return C({
    spine: V(-0.02, 1, 0.14),
    chest: V(-0.06, 1, 0.06),
    armL: V(0.55, -0.12, 0.82),
    forearmL: V(-0.48, 0.18, 0.86),
    handL: V(-0.62, 0.08, 0.78),
    armR: V(-0.4, -0.85, -0.14),
    forearmR: V(-0.04, 0.28, 0.96),
    handR: V(-0.02, 0.34, 0.94),
  }, { hips: [0, -0.05, 0], twist: { chest: -24, spine: -10 } });
}

function kageAttack3() {
  // Low sweeping kick with a crossed guard.
  return C({
    spine: V(0.02, 1, 0.06),
    chest: V(0.02, 1, -0.04),
    armL: V(0.5, -0.6, 0.55),
    forearmL: V(-0.38, 0.42, 0.82),
    handL: V(-0.5, 0.32, 0.8),
    armR: V(-0.5, -0.6, 0.55),
    forearmR: V(0.38, 0.42, 0.82),
    handR: V(0.5, 0.32, 0.8),
    thighL: V(0.15, -1, 0.1),
    shinL: V(0.03, -1, -0.25),
    thighR: V(-0.8, -0.55, 0.2),
    shinR: V(-0.55, -0.1, 0.82),
    footR: V(-0.1, 0.05, 1),
  }, { hips: [0, -0.12, 0], twist: { hips: -24, chest: -14 } });
}

function kageAttack4() {
  // Spinning double-claw finisher: right claw carves up and across, left arm
  // whips out behind for counterweight.
  return C({
    spine: V(0, 1, 0.04),
    chest: V(0.06, 1, 0.0),
    armR: V(0.35, -0.55, 0.76),
    forearmR: V(0.7, -0.25, 0.67),
    handR: V(0.82, -0.15, 0.55),
    armL: V(0.6, 0.3, -0.74),
    forearmL: V(0.4, 0.4, -0.82),
    handL: V(0.25, 0.35, -0.9),
    thighL: V(0.2, -1, 0.06),
    shinL: V(0.04, -1, -0.3),
    thighR: V(-0.22, -1, -0.02),
    shinR: V(-0.04, -1, -0.26),
  }, { hips: [0, -0.08, 0.08], twist: { hips: -25, chest: -30 } });
}

function kageHeavy() {
  // Coiled shadow palm: elbows low, both palms driven forward.
  return C({
    spine: V(0, 1, 0.3),
    chest: V(0, 1, 0.4),
    armL: V(0.42, -0.56, 0.7),
    forearmL: V(-0.04, 0.26, 0.96),
    handL: V(-0.02, 0.3, 0.95),
    armR: V(-0.42, -0.56, 0.7),
    forearmR: V(0.04, 0.26, 0.96),
    handR: V(0.02, 0.3, 0.95),
    thighL: V(0.16, -1, 0.18),
    shinL: V(0.02, -1, -0.3),
    thighR: V(-0.18, -1, 0.02),
    shinR: V(-0.03, -1, -0.25),
  }, { hips: [0, -0.12, 0.12] });
}

function kageFinisher() {
  // Rising knee into an overhead double claw.
  return C({
    spine: V(0, 1, -0.14),
    chest: V(0, 1, -0.24),
    neck: V(0, 1, 0.05),
    head: V(0, 1, 0.1),
    armL: V(0.56, 0.7, 0.18),
    forearmL: V(-0.2, 0.94, 0.26),
    handL: V(-0.12, 0.96, 0.22),
    armR: V(-0.56, 0.7, 0.18),
    forearmR: V(0.2, 0.94, 0.26),
    handR: V(0.12, 0.96, 0.22),
    thighL: V(0.12, -0.6, 0.8),
    shinL: V(0.03, -0.3, 0.96),
    thighR: V(-0.12, -1, 0.02),
    shinR: V(-0.03, -1, -0.2),
  }, { hips: [0, 0.04, 0.1] });
}

function kageSpecial() {
  // Shadow Rend: a low spinning slash. The right claw carves high across the
  // body while the left rakes low behind, so the silhouette stays diagonal.
  return C({
    spine: V(0, 1, 0.06),
    chest: V(0.08, 1, -0.02),
    armR: V(-0.3, 0.5, 0.81),
    forearmR: V(0.5, 0.45, 0.74),
    handR: V(0.7, 0.35, 0.62),
    armL: V(0.5, -0.78, 0.36),
    forearmL: V(0.2, -0.6, 0.77),
    handL: V(0.1, -0.45, 0.88),
    thighL: V(0.2, -1, 0.1),
    shinL: V(0.05, -1, -0.28),
    thighR: V(-0.22, -1, -0.02),
    shinR: V(-0.05, -1, -0.24),
  }, { hips: [0, -0.12, 0], twist: { hips: -30, chest: -24 } });
}

function kageSkill2() {
  // Blink slash: lean forward, right claw spearing ahead.
  return C({
    spine: V(0, 1, 0.38),
    chest: V(0, 1, 0.3),
    armR: V(-0.4, -0.28, 0.87),
    forearmR: V(0.04, 0.18, 0.98),
    handR: V(0.02, 0.22, 0.97),
    armL: V(0.62, -0.58, 0.4),
    forearmL: V(-0.12, 0.3, 0.94),
    handL: V(-0.06, 0.34, 0.94),
    thighL: V(0.14, -1, 0.3),
    shinL: V(0.03, -1, -0.28),
    thighR: V(-0.16, -1, -0.15),
    shinR: V(-0.03, -1, -0.2),
  }, { hips: [0, -0.08, 0.18] });
}

function kageSkill3() {
  // Ground shadow burst: deep crouch, palms driven down and inward.
  return C({
    spine: V(0, 1, 0.32),
    chest: V(0, 1, 0.25),
    armL: V(0.46, -0.76, 0.32),
    forearmL: V(0.08, -0.95, 0.28),
    handL: V(0.04, -0.98, 0.16),
    armR: V(-0.46, -0.76, 0.32),
    forearmR: V(-0.08, -0.95, 0.28),
    handR: V(-0.04, -0.98, 0.16),
    thighL: V(0.22, -1, 0.1),
    shinL: V(0.04, -1, -0.35),
    thighR: V(-0.24, -1, -0.02),
    shinR: V(-0.04, -1, -0.3),
  }, { hips: [0, -0.22, 0] });
}

function kageHit(kind) {
  const back = kind === 'c' ? 0.45 : kind === 'b' ? 0.3 : 0.22;
  const side = kind === 'b' ? 0.25 : kind === 'a' ? -0.22 : 0;
  return C({
    spine: V(side, 1, -back),
    chest: V(side * 1.2, 1, -back * 1.3),
    neck: V(0, 1, back * 0.5),
    head: V(0, 1, back * 0.7),
    armL: V(0.7, -0.5, 0.35),
    forearmL: V(0.4, 0.1, 0.9),
    armR: V(-0.7, -0.5, 0.35),
    forearmR: V(-0.4, 0.1, 0.9),
  }, { hips: [0, -0.08, -0.08] });
}

function kageGuardHit() {
  return C({
    spine: V(0, 1, -0.06),
    chest: V(0, 1, -0.1),
    armL: V(0.45, -0.35, 0.78),
    forearmL: V(0.15, 0.65, 0.74),
    handL: V(0.02, 0.7, 0.7),
    armR: V(-0.45, -0.35, 0.78),
    forearmR: V(-0.15, 0.65, 0.74),
    handR: V(-0.02, 0.7, 0.7),
    thighL: V(0.16, -1, 0.1),
    shinL: V(0.02, -1, -0.28),
    thighR: V(-0.18, -1, -0.02),
    shinR: V(-0.03, -1, -0.24),
  }, { hips: [0, -0.12, -0.04] });
}

function kageKnockdown() {
  return C({
    spine: V(0, 0.4, -1),
    chest: V(0, 0.2, -1),
    neck: V(0, 0.5, -0.9),
    head: V(0, 0.6, -0.8),
    armL: V(0.6, -0.2, -0.7),
    forearmL: V(0.3, -0.1, -0.9),
    armR: V(-0.6, -0.2, -0.7),
    forearmR: V(-0.3, -0.1, -0.9),
    thighL: V(0.3, -0.7, -0.6),
    shinL: V(0.1, -0.3, -0.95),
    thighR: V(-0.3, -0.7, -0.6),
    shinR: V(-0.1, -0.3, -0.95),
  }, { hips: [0, -0.48, -0.25] });
}

function kageRecovery() {
  return C({
    spine: V(0, 0.7, -0.6),
    chest: V(0, 0.75, -0.5),
    neck: V(0, 0.9, -0.2),
    head: V(0, 0.95, -0.1),
    armL: V(0.5, -0.5, -0.2),
    forearmL: V(0.25, -0.2, 0.8),
    armR: V(-0.5, -0.5, -0.2),
    forearmR: V(-0.25, -0.2, 0.8),
    thighL: V(0.18, -0.8, 0.4),
    shinL: V(0.03, -0.5, 0.85),
    thighR: V(-0.2, -0.8, 0.2),
    shinR: V(-0.03, -0.5, 0.85),
  }, { hips: [0, -0.36, -0.05] });
}

function kageDead() {
  return C({
    spine: V(0, 0.15, -1),
    chest: V(0, 0.1, -1),
    neck: V(0, 0.2, -0.95),
    head: V(0, 0.25, -0.9),
    armL: V(0.75, -0.1, -0.6),
    forearmL: V(0.45, 0, -0.85),
    armR: V(-0.75, -0.1, -0.6),
    forearmR: V(-0.45, 0, -0.85),
    thighL: V(0.25, -0.5, -0.8),
    shinL: V(0.1, -0.2, -0.97),
    thighR: V(-0.25, -0.5, -0.8),
    shinR: V(-0.1, -0.2, -0.97),
  }, { hips: [0, -0.55, -0.3] });
}

function kageSpecialWind() {
  return C({
    ...kageSpecial().dirs,
    armL: V(0.35, -0.9, -0.1),
    forearmL: V(0.1, -0.4, 0.91),
    armR: V(-0.35, -0.9, -0.1),
    forearmR: V(-0.1, -0.4, 0.91),
  }, { hips: [0, -0.22, 0], twist: { hips: -12 } });
}

function kageIdleBreathe() {
  return C({
    ...kageIdle().dirs,
    chest: V(0.02, 1, 0.04),
    armL: V(0.24, -0.94, -0.08),
    armR: V(-0.24, -0.93, -0.06),
  }, { hips: [0, -0.035, 0], twist: { chest: 1 } });
}

function kageBattleBreathe() {
  return C({
    ...kageBattleIdle().dirs,
    chest: V(0.07, 1, 0.08),
    armL: V(0.3, -0.89, -0.16),
    armR: V(-0.3, -0.86, -0.13),
  }, { hips: [0, -0.05, 0], twist: { chest: 7 } });
}

// ---------------------------------------------------------------------------
// Shadow Empress / 2B — Yorha sword style. Longer arcs, high extensions,
// two-handed cleaves and airborne-looking spins.
// ---------------------------------------------------------------------------

function empressIdle() {
  return C({
    armL: V(0.2, -0.95, -0.06),
    forearmL: V(0.05, -0.46, 0.89),
    handL: V(0.02, -0.2, 0.98),
    armR: V(-0.2, -0.94, -0.04),
    forearmR: V(-0.04, -0.42, 0.9),
    handR: V(-0.02, -0.16, 0.99),
    thighL: V(0.08, -1, 0.06),
    shinL: V(0.02, -1, -0.12),
    thighR: V(-0.09, -1, 0.03),
    shinR: V(-0.02, -1, -0.1),
  }, { hips: [0, -0.02, 0] });
}

function empressBattleIdle() {
  return C({
    spine: V(0.01, 1, 0.1),
    chest: V(0.02, 1, 0.03),
    armL: V(0.3, -0.9, -0.16),
    forearmL: V(-0.16, 0.3, 0.94),
    handL: V(-0.1, 0.36, 0.93),
    armR: V(-0.28, -0.88, -0.14),
    forearmR: V(0.16, 0.34, 0.93),
    handR: V(0.1, 0.4, 0.91),
    thighL: V(0.1, -1, 0.08),
    shinL: V(0.02, -1, -0.16),
    thighR: V(-0.11, -1, 0.02),
    shinR: V(-0.02, -1, -0.14),
  }, { hips: [0, -0.03, 0], twist: { chest: 2 } });
}

function empressWalk(phase) {
  const s = Math.sin(phase * Math.PI * 2);
  const c = Math.cos(phase * Math.PI * 2);
  return C({
    spine: V(0.01, 1, 0.08 + 0.015 * c),
    chest: V(0.02, 1, 0.04 + 0.015 * c),
    armL: V(0.16, -0.96, 0.18 + 0.04 * s),
    forearmL: V(0.06, -0.62, 0.78),
    armR: V(-0.16, -0.96, 0.18 - 0.04 * s),
    forearmR: V(-0.06, -0.62, 0.78),
    thighL: V(0.09, -1, 0.06 + 0.3 * s),
    shinL: V(0.02, -1, -0.14 - 0.18 * Math.max(0, s)),
    thighR: V(-0.1, -1, 0.06 - 0.3 * s),
    shinR: V(-0.02, -1, -0.14 - 0.18 * Math.max(0, -s)),
  }, { hips: [0, -0.03 + 0.02 * Math.abs(c), 0], twist: { chest: 3 * s } });
}

function empressRun(phase) {
  const s = Math.sin(phase * Math.PI * 2);
  const c = Math.cos(phase * Math.PI * 2);
  return C({
    spine: V(0.02, 1, 0.2),
    chest: V(0.03, 1, 0.12),
    armL: V(0.15, -0.86, 0.46 + 0.12 * c),
    forearmL: V(0.05, -0.28, 0.96),
    armR: V(-0.15, -0.86, 0.46 - 0.12 * c),
    forearmR: V(-0.05, -0.28, 0.96),
    thighL: V(0.09, -1, 0.06 + 0.52 * s),
    shinL: V(0.02, -1, -0.22 - 0.36 * Math.max(0, s)),
    thighR: V(-0.1, -1, 0.06 - 0.52 * s),
    shinR: V(-0.02, -1, -0.22 - 0.36 * Math.max(0, -s)),
  }, { hips: [0, -0.04 + 0.04 * Math.abs(c), 0], twist: { chest: 6 * s } });
}

function empressGuard() {
  return C({
    spine: V(0.01, 1, 0.12),
    chest: V(0.02, 1, 0.08),
    neck: V(0, 1, -0.03),
    armL: V(0.42, -0.45, 0.78),
    forearmL: V(0.18, 0.5, 0.85),
    handL: V(0.05, 0.55, 0.83),
    armR: V(-0.42, -0.45, 0.78),
    forearmR: V(-0.18, 0.5, 0.85),
    handR: V(-0.05, 0.55, 0.83),
    thighL: V(0.12, -1, 0.08),
    shinL: V(0.02, -1, -0.2),
    thighR: V(-0.13, -1, 0.01),
    shinR: V(-0.02, -1, -0.18),
  }, { hips: [0, -0.06, 0] });
}

function empressRoll() {
  return C({
    spine: V(0, 1, 0.45),
    chest: V(0, 1, 0.55),
    neck: V(0, 0.75, 0.65),
    head: V(0, 0.6, 0.8),
    armL: V(0.4, -0.6, 0.7),
    forearmL: V(0.18, 0.2, 0.96),
    handL: V(0.08, 0.25, 0.96),
    armR: V(-0.4, -0.6, 0.7),
    forearmR: V(-0.18, 0.2, 0.96),
    handR: V(-0.08, 0.25, 0.96),
    thighL: V(0.14, -0.65, 0.75),
    shinL: V(0.04, -0.15, 0.99),
    footL: V(0, 0.35, 0.94),
    thighR: V(-0.14, -0.65, 0.75),
    shinR: V(-0.04, -0.15, 0.99),
    footR: V(0, 0.35, 0.94),
  }, { hips: [0, -0.36, 0.05] });
}

function empressAttack1() {
  // Horizontal one-handed cut from right shoulder.
  return C({
    spine: V(0.02, 1, 0.1),
    chest: V(0.04, 1, 0.06),
    armR: V(-0.9, 0.3, 0.25),
    forearmR: V(-0.75, 0.2, 0.62),
    handR: V(-0.45, 0.1, 0.88),
    armL: V(0.45, -0.82, 0.35),
    forearmL: V(0.2, -0.4, 0.9),
    handL: V(0.1, -0.2, 0.97),
  }, { hips: [0, -0.04, 0], twist: { chest: 22, spine: 10 } });
}

function empressAttack2() {
  // Reverse backhand cut.
  return C({
    spine: V(-0.02, 1, 0.08),
    chest: V(-0.04, 1, 0.05),
    armL: V(0.9, 0.25, 0.3),
    forearmL: V(0.75, 0.15, 0.64),
    handL: V(0.5, 0.05, 0.86),
    armR: V(-0.45, -0.82, 0.35),
    forearmR: V(-0.2, -0.4, 0.9),
    handR: V(-0.1, -0.2, 0.97),
  }, { hips: [0, -0.04, 0], twist: { chest: -22, spine: -10 } });
}

function empressAttack3() {
  // Rising diagonal cut.
  return C({
    spine: V(0, 1, -0.08),
    chest: V(0, 1, -0.12),
    armR: V(-0.35, 0.85, 0.4),
    forearmR: V(-0.25, 0.8, 0.55),
    handR: V(-0.15, 0.6, 0.78),
    armL: V(0.35, -0.8, 0.45),
    forearmL: V(0.15, -0.3, 0.94),
    handL: V(0.08, -0.1, 0.99),
    thighL: V(0.11, -1, 0.18),
    shinL: V(0.02, -1, -0.22),
    thighR: V(-0.12, -1, -0.02),
    shinR: V(-0.02, -1, -0.18),
  }, { hips: [0, -0.01, 0.08], twist: { chest: -14 } });
}

function empressAttack4() {
  // Wide spinning slash: right blade-edge carves up and across, left arm
  // whips behind for counterweight.
  return C({
    spine: V(0, 1, 0.04),
    chest: V(0.06, 1, -0.02),
    armR: V(0.42, -0.5, 0.76),
    forearmR: V(0.75, -0.2, 0.63),
    handR: V(0.86, -0.1, 0.5),
    armL: V(0.62, 0.32, -0.72),
    forearmL: V(0.42, 0.42, -0.8),
    handL: V(0.3, 0.35, -0.88),
    thighL: V(0.2, -1, 0.08),
    shinL: V(0.04, -1, -0.26),
    thighR: V(-0.22, -1, -0.02),
    shinR: V(-0.04, -1, -0.22),
  }, { hips: [0, -0.06, 0.1], twist: { hips: -28, chest: -34 } });
}

function empressHeavy() {
  // Two-handed overhead cleave at the moment of impact: hands driven down
  // together in front of the chest, weight dropped into the lead leg.
  return C({
    spine: V(0, 1, 0.28),
    chest: V(0, 1, 0.36),
    neck: V(0, 1, -0.08),
    head: V(0, 1, -0.04),
    armL: V(0.2, -0.5, 0.84),
    forearmL: V(-0.06, -0.24, 0.97),
    handL: V(-0.03, -0.14, 0.99),
    armR: V(-0.2, -0.5, 0.84),
    forearmR: V(0.06, -0.24, 0.97),
    handR: V(0.03, -0.14, 0.99),
    thighL: V(0.12, -1, 0.16),
    shinL: V(0.02, -1, -0.26),
    thighR: V(-0.13, -1, -0.02),
    shinR: V(-0.02, -1, -0.2),
  }, { hips: [0, -0.14, 0.1] });
}

function empressFinisher() {
  // Forward dash thrust.
  return C({
    spine: V(0, 1, 0.32),
    chest: V(0, 1, 0.26),
    armR: V(-0.2, -0.05, 0.98),
    forearmR: V(-0.1, 0.02, 1),
    handR: V(-0.04, 0.05, 1),
    armL: V(0.55, -0.75, 0.34),
    forearmL: V(0.25, -0.2, 0.95),
    thighL: V(0.15, -1, 0.36),
    shinL: V(0.02, -1, -0.3),
    thighR: V(-0.17, -1, -0.18),
    shinR: V(-0.03, -1, -0.24),
  }, { hips: [0, -0.08, 0.2], twist: { chest: 12 } });
}

function empressSpecial() {
  // Black-box eclipse: sword raised, body opened for the radial burst.
  return C({
    spine: V(0, 0.98, -0.18),
    chest: V(0, 0.95, -0.3),
    neck: V(0, 1, 0.1),
    head: V(0, 1, 0.16),
    armL: V(0.65, 0.65, 0.15),
    forearmL: V(0.5, 0.75, 0.42),
    handL: V(0.3, 0.7, 0.65),
    armR: V(-0.65, 0.65, 0.15),
    forearmR: V(-0.5, 0.75, 0.42),
    handR: V(-0.3, 0.7, 0.65),
    thighL: V(0.14, -1, 0.1),
    shinL: V(0.03, -1, -0.24),
    thighR: V(-0.15, -1, 0.02),
    shinR: V(-0.03, -1, -0.2),
  }, { hips: [0, 0.02, 0.05] });
}

function empressSkill2() {
  // Blade dash.
  return C({
    spine: V(0, 0.95, 0.5),
    chest: V(0, 0.9, 0.45),
    armR: V(-0.4, -0.1, 0.9),
    forearmR: V(-0.2, 0.02, 1),
    handR: V(-0.1, 0.05, 1),
    armL: V(0.65, -0.7, 0.3),
    forearmL: V(0.3, -0.1, 0.95),
    thighL: V(0.16, -1, 0.42),
    shinL: V(0.03, -1, -0.32),
    thighR: V(-0.18, -1, -0.2),
    shinR: V(-0.03, -1, -0.26),
  }, { hips: [0, -0.12, 0.22] });
}

function empressSkill3() {
  // Executioner's eclipse: the spin drops into a wide crouched slam, both
  // blades of the shockwave driven down and out from the hips.
  return C({
    spine: V(0, 1, 0.3),
    chest: V(0, 1, 0.24),
    neck: V(0, 1, -0.08),
    head: V(0, 1, -0.04),
    armL: V(0.62, -0.72, 0.3),
    forearmL: V(0.4, -0.82, 0.4),
    handL: V(0.25, -0.9, 0.35),
    armR: V(-0.62, -0.72, 0.3),
    forearmR: V(-0.4, -0.82, 0.4),
    handR: V(-0.25, -0.9, 0.35),
    thighL: V(0.2, -1, 0.15),
    shinL: V(0.04, -1, -0.4),
    thighR: V(-0.22, -1, 0.02),
    shinR: V(-0.04, -1, -0.34),
  }, { hips: [0, -0.3, 0.06], twist: { hips: -20, chest: -14 } });
}

function empressHit(kind) {
  const back = kind === 'c' ? 0.45 : kind === 'b' ? 0.3 : 0.22;
  const side = kind === 'b' ? 0.25 : kind === 'a' ? -0.22 : 0;
  return C({
    spine: V(side, 1, -back),
    chest: V(side * 1.2, 1, -back * 1.3),
    neck: V(0, 1, back * 0.5),
    head: V(0, 1, back * 0.7),
    armL: V(0.7, -0.5, 0.35),
    forearmL: V(0.4, 0.1, 0.9),
    armR: V(-0.7, -0.5, 0.35),
    forearmR: V(-0.4, 0.1, 0.9),
  }, { hips: [0, -0.06, -0.06] });
}

function empressGuardHit() {
  return C({
    spine: V(0, 1, -0.05),
    chest: V(0, 1, -0.08),
    armL: V(0.45, -0.35, 0.78),
    forearmL: V(0.15, 0.65, 0.74),
    handL: V(0.02, 0.7, 0.7),
    armR: V(-0.45, -0.35, 0.78),
    forearmR: V(-0.15, 0.65, 0.74),
    handR: V(-0.02, 0.7, 0.7),
    thighL: V(0.13, -1, 0.08),
    shinL: V(0.02, -1, -0.22),
    thighR: V(-0.14, -1, 0.01),
    shinR: V(-0.02, -1, -0.2),
  }, { hips: [0, -0.09, -0.03] });
}

function empressKnockdown() {
  return C({
    spine: V(0, 0.35, -1),
    chest: V(0, 0.18, -1),
    neck: V(0, 0.5, -0.9),
    head: V(0, 0.6, -0.8),
    armL: V(0.6, -0.2, -0.7),
    forearmL: V(0.3, -0.1, -0.9),
    armR: V(-0.6, -0.2, -0.7),
    forearmR: V(-0.3, -0.1, -0.9),
    thighL: V(0.3, -0.7, -0.6),
    shinL: V(0.1, -0.3, -0.95),
    thighR: V(-0.3, -0.7, -0.6),
    shinR: V(-0.1, -0.3, -0.95),
  }, { hips: [0, -0.44, -0.24] });
}

function empressRecovery() {
  return C({
    spine: V(0, 0.7, -0.6),
    chest: V(0, 0.75, -0.5),
    neck: V(0, 0.9, -0.2),
    head: V(0, 0.95, -0.1),
    armL: V(0.5, -0.5, -0.2),
    forearmL: V(0.25, -0.2, 0.8),
    armR: V(-0.5, -0.5, -0.2),
    forearmR: V(-0.25, -0.2, 0.8),
    thighL: V(0.18, -0.8, 0.4),
    shinL: V(0.03, -0.5, 0.85),
    thighR: V(-0.2, -0.8, 0.2),
    shinR: V(-0.03, -0.5, 0.85),
  }, { hips: [0, -0.32, -0.05] });
}

function empressDead() {
  return C({
    spine: V(0, 0.15, -1),
    chest: V(0, 0.1, -1),
    neck: V(0, 0.2, -0.95),
    head: V(0, 0.25, -0.9),
    armL: V(0.75, -0.1, -0.6),
    forearmL: V(0.45, 0, -0.85),
    armR: V(-0.75, -0.1, -0.6),
    forearmR: V(-0.45, 0, -0.85),
    thighL: V(0.25, -0.5, -0.8),
    shinL: V(0.1, -0.2, -0.97),
    thighR: V(-0.25, -0.5, -0.8),
    shinR: V(-0.1, -0.2, -0.97),
  }, { hips: [0, -0.5, -0.3] });
}

// ---------------------------------------------------------------------------
// Clip assembly
// ---------------------------------------------------------------------------

function key(t, poseValue) {
  return { t, pose: poseValue };
}

function cycleKeys(fn, duration, steps = 4) {
  const keys = [];
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * duration;
    keys.push(key(t, fn((i / steps) % 1)));
  }
  return keys;
}

function oneShot(keys, duration) {
  return { keys, duration };
}

function buildSet(rig, specs) {
  const clips = [];
  for (const [name, spec] of Object.entries(specs)) {
    const clip = bakeClip(rig, name, spec.keys, spec.duration, { loop: !!spec.loop });
    if (clip) clips.push(clip);
  }
  return clips;
}

function standardSpecs(style) {
  const s = style;
  return {
    Stage_Idle: {
      ...oneShot([
        key(0, s.idle()),
        key(2.4, s.idleBreathe ? s.idleBreathe() : s.idle()),
        key(4.8, s.idle()),
      ], 4.8),
      loop: true,
    },
    Battle_Idle: {
      ...oneShot([
        key(0, s.battleIdle()),
        key(0.9, s.battleBreathe ? s.battleBreathe() : s.battleIdle()),
        key(1.8, s.battleIdle()),
      ], 1.8),
      loop: true,
    },
    Walk: { ...oneShot(cycleKeys(s.walk, 0.86, 8), 0.86), loop: true },
    Run: { ...oneShot(cycleKeys(s.run, 0.52, 8), 0.52), loop: true },
    Back_Walk: { ...oneShot(cycleKeys((p) => s.walk(1 - p), 0.86, 8), 0.86), loop: true },
    Guard: { ...oneShot([key(0, s.guard()), key(0.4, s.guard())], 0.4), loop: true },
    Roll: oneShot([key(0, s.roll()), key(0.32, s.rollMid ? s.rollMid() : s.roll()), key(0.62, s.roll())], 0.62),
    Combo_01: oneShot([key(0, s.battleIdle()), key(0.09, s.attack1Wind ? s.attack1Wind() : s.attack1()), key(0.26, s.attack1()), key(0.46, s.battleIdle())], 0.5),
    Combo_02: oneShot([key(0, s.battleIdle()), key(0.08, s.attack2Wind ? s.attack2Wind() : s.attack2()), key(0.24, s.attack2()), key(0.44, s.battleIdle())], 0.48),
    Combo_03: oneShot([key(0, s.battleIdle()), key(0.1, s.attack3Wind ? s.attack3Wind() : s.attack3()), key(0.3, s.attack3()), key(0.55, s.battleIdle())], 0.6),
    Combo_04: oneShot([key(0, s.battleIdle()), key(0.12, s.attack4Wind ? s.attack4Wind() : s.attack4()), key(0.34, s.attack4()), key(0.62, s.battleIdle())], 0.68),
    Combo_03_1: oneShot([key(0, s.battleIdle()), key(0.14, s.heavyWind ? s.heavyWind() : s.heavy()), key(0.38, s.heavy()), key(0.72, s.battleIdle())], 0.78),
    Combo_04_1: oneShot([key(0, s.battleIdle()), key(0.16, s.finisherWind ? s.finisherWind() : s.finisher()), key(0.42, s.finisher()), key(0.8, s.battleIdle())], 0.86),
    Skill_01: oneShot([key(0, s.battleIdle()), key(0.18, s.specialWind ? s.specialWind() : s.special()), key(0.42, s.special()), key(0.9, s.battleIdle())], 0.95),
    Skill_02: oneShot([key(0, s.battleIdle()), key(0.16, s.skill2Wind ? s.skill2Wind() : s.skill2()), key(0.4, s.skill2()), key(0.7, s.battleIdle())], 0.75),
    Skill_03: oneShot([key(0, s.battleIdle()), key(0.16, s.skill3Wind ? s.skill3Wind() : s.skill3()), key(0.44, s.skill3()), key(0.82, s.battleIdle())], 0.86),
    Damage_A: oneShot([key(0, s.hit('a')), key(0.16, s.hit('a')), key(0.4, s.battleIdle())], 0.42),
    Damage_B: oneShot([key(0, s.hit('b')), key(0.16, s.hit('b')), key(0.4, s.battleIdle())], 0.42),
    Damage_C: oneShot([key(0, s.hit('c')), key(0.2, s.hit('c')), key(0.52, s.battleIdle())], 0.55),
    Guard_Damage: oneShot([key(0, s.guardHit()), key(0.12, s.guardHit()), key(0.34, s.guard())], 0.36),
    Knockdown: oneShot([key(0, s.knockdown()), key(0.32, s.knockdown())], 0.6),
    KD_Recovery: oneShot([key(0, s.knockdown()), key(0.32, s.recovery()), key(0.8, s.battleIdle())], 0.9),
    Down_Recovery: oneShot([key(0, s.recovery()), key(0.5, s.battleIdle())], 0.55),
    Dead_A: oneShot([key(0, s.hit('c')), key(0.3, s.dead()), key(1.2, s.dead())], 1.3),
    Stage_Dead: oneShot([key(0, s.knockdown()), key(0.45, s.dead()), key(1.8, s.dead())], 1.9),
    Stage_Win: oneShot([key(0, s.battleIdle()), key(0.4, s.win ? s.win() : s.battleIdle()), key(1.6, s.win ? s.win() : s.battleIdle())], 1.7),
    Stage_Fail: oneShot([key(0, s.knockdown()), key(0.4, s.dead()), key(1.5, s.dead())], 1.6),
    Awakening: oneShot([key(0, s.battleIdle()), key(0.2, s.awakenWind ? s.awakenWind() : s.special()), key(0.6, s.special()), key(1.1, s.battleIdle())], 1.2),
  };
}

function kageStyle() {
  return {
    idle: kageIdle,
    battleIdle: kageBattleIdle,
    idleBreathe: kageIdleBreathe,
    battleBreathe: kageBattleBreathe,
    walk: kageWalk,
    run: kageRun,
    guard: kageGuard,
    roll: kageRoll,
    rollMid: () => C({
      ...kageRoll().dirs,
      spine: V(0, 0.7, 0.7),
      chest: V(0, 0.5, 0.86),
      armL: V(0.35, -0.3, 0.9),
      armR: V(-0.35, -0.3, 0.9),
    }, { hips: [0, -0.5, 0.1] }),
    attack1: kageAttack1,
    attack1Wind: () => C({
      ...kageAttack1().dirs,
      armR: V(-0.68, 0.18, -0.4),
      forearmR: V(-0.25, 0.68, 0.62),
      handR: V(-0.12, 0.72, 0.6),
    }, { hips: [0, -0.05, 0], twist: { chest: 32, spine: 14 } }),
    attack2: kageAttack2,
    attack2Wind: () => C({
      ...kageAttack2().dirs,
      armL: V(0.68, 0.18, -0.4),
      forearmL: V(0.25, 0.68, 0.62),
      handL: V(0.12, 0.72, 0.6),
    }, { hips: [0, -0.05, 0], twist: { chest: -32, spine: -14 } }),
    attack3: kageAttack3,
    attack3Wind: () => C({
      ...kageAttack3().dirs,
      thighR: V(-0.5, -0.9, -0.2),
      shinR: V(-0.4, -0.7, 0.4),
    }, { hips: [0, -0.16, 0], twist: { hips: -10 } }),
    attack4: kageAttack4,
    attack4Wind: () => C({
      ...kageAttack4().dirs,
      armL: V(0.9, 0.45, 0.1),
      forearmL: V(0.7, 0.5, 0.4),
      armR: V(-0.9, 0.45, 0.1),
      forearmR: V(-0.7, 0.5, 0.4),
    }, { hips: [0, -0.1, 0], twist: { hips: -18, chest: -10 } }),
    heavy: kageHeavy,
    heavyWind: () => C({
      ...kageHeavy().dirs,
      spine: V(0, 1, -0.1),
      chest: V(0, 1, -0.16),
      armL: V(0.6, -0.3, -0.28),
      forearmL: V(0.08, 0.42, 0.9),
      armR: V(-0.6, -0.3, -0.28),
      forearmR: V(-0.08, 0.42, 0.9),
    }, { hips: [0, -0.16, -0.06] }),
    finisher: kageFinisher,
    finisherWind: () => C({
      ...kageFinisher().dirs,
      armL: V(0.5, -0.7, 0.3),
      forearmL: V(0.3, -0.2, 0.9),
      armR: V(-0.5, -0.7, 0.3),
      forearmR: V(-0.3, -0.2, 0.9),
    }, { hips: [0, -0.2, -0.02] }),
    special: kageSpecial,
    specialWind: () => C({
      ...kageSpecial().dirs,
      armL: V(0.2, -0.9, 0.1),
      forearmL: V(0.1, -0.5, 0.85),
      armR: V(-0.2, -0.9, 0.1),
      forearmR: V(-0.1, -0.5, 0.85),
    }, { hips: [0, -0.22, 0], twist: { hips: -12 } }),
    skill2: kageSkill2,
    skill2Wind: () => C({
      ...kageSkill2().dirs,
      spine: V(0, 1, 0.12),
      chest: V(0, 1, 0.02),
      armR: V(-0.7, 0.08, -0.32),
      forearmR: V(-0.18, 0.52, 0.84),
    }, { hips: [0, -0.1, -0.02], twist: { chest: 22 } }),
    skill3: kageSkill3,
    skill3Wind: () => C({
      ...kageSkill3().dirs,
      armL: V(0.6, -0.3, -0.2),
      forearmL: V(0.3, 0.2, 0.9),
      armR: V(-0.6, -0.3, -0.2),
      forearmR: V(-0.3, 0.2, 0.9),
    }, { hips: [0, -0.24, 0] }),
    hit: kageHit,
    guardHit: kageGuardHit,
    knockdown: kageKnockdown,
    recovery: kageRecovery,
    dead: kageDead,
    win: () => C({
      ...kageIdle().dirs,
      armR: V(-0.2, -0.9, 0.15),
      forearmR: V(-0.1, -0.2, 0.97),
      handR: V(-0.05, 0, 1),
      head: V(0, 1, 0.08),
    }, { hips: [0, -0.02, 0], twist: { chest: -6 } }),
    awakenWind: kageSpecialWind,
  };
}

function empressSpecialWind() {
  return C({
    ...empressSpecial().dirs,
    spine: V(0, 1, 0.1),
    chest: V(0, 1, 0.06),
    armL: V(0.3, -0.9, 0.1),
    forearmL: V(0.15, -0.5, 0.85),
    armR: V(-0.3, -0.9, 0.1),
    forearmR: V(-0.15, -0.5, 0.85),
  }, { hips: [0, -0.08, 0] });
}

function empressIdleBreathe() {
  return C({
    ...empressIdle().dirs,
    chest: V(0.01, 1, 0.03),
    armL: V(0.41, -0.85, 0.32),
    armR: V(-0.39, -0.79, 0.47),
  }, { hips: [0, -0.01, 0], twist: { chest: 1 } });
}

function empressBattleBreathe() {
  return C({
    ...empressBattleIdle().dirs,
    chest: V(0.03, 1, 0.06),
    armL: V(0.31, -0.89, -0.14),
    armR: V(-0.3, -0.86, -0.12),
  }, { hips: [0, -0.025, 0], twist: { chest: 4 } });
}

function empressStyle() {
  const e = (override = {}, opts = {}) => C(override, opts);
  return {
    idle: empressIdle,
    battleIdle: empressBattleIdle,
    idleBreathe: empressIdleBreathe,
    battleBreathe: empressBattleBreathe,
    walk: empressWalk,
    run: empressRun,
    guard: empressGuard,
    roll: empressRoll,
    rollMid: () => e({
      ...empressRoll().dirs,
      spine: V(0, 0.7, 0.7),
      chest: V(0, 0.5, 0.86),
      armL: V(0.35, -0.3, 0.9),
      armR: V(-0.35, -0.3, 0.9),
    }, { hips: [0, -0.44, 0.08] }),
    attack1: empressAttack1,
    attack1Wind: () => e({
      ...empressAttack1().dirs,
      armR: V(-0.75, 0.65, 0.05),
      forearmR: V(-0.55, 0.65, 0.4),
      handR: V(-0.3, 0.55, 0.8),
    }, { hips: [0, -0.04, 0], twist: { chest: 34, spine: 16 } }),
    attack2: empressAttack2,
    attack2Wind: () => e({
      ...empressAttack2().dirs,
      armL: V(0.75, 0.65, 0.05),
      forearmL: V(0.55, 0.65, 0.4),
      handL: V(0.3, 0.55, 0.8),
    }, { hips: [0, -0.04, 0], twist: { chest: -34, spine: -16 } }),
    attack3: empressAttack3,
    attack3Wind: () => e({
      ...empressAttack3().dirs,
      armR: V(-0.45, -0.75, 0.4),
      forearmR: V(-0.3, -0.5, 0.8),
      handR: V(-0.2, -0.3, 0.93),
    }, { hips: [0, -0.09, 0.02], twist: { chest: 16 } }),
    attack4: empressAttack4,
    attack4Wind: () => e({
      ...empressAttack4().dirs,
      armR: V(-0.9, 0.5, 0.05),
      forearmR: V(-0.7, 0.55, 0.4),
      armL: V(0.8, 0.2, 0.5),
      forearmL: V(0.55, 0.3, 0.75),
    }, { hips: [0, -0.1, 0], twist: { hips: -18, chest: -8 } }),
    heavy: empressHeavy,
    heavyWind: () => e({
      ...empressHeavy().dirs,
      spine: V(0, 1, -0.26),
      chest: V(0, 1, -0.34),
      armL: V(0.35, 0.9, 0.15),
      forearmL: V(0.25, 0.85, 0.45),
      armR: V(-0.35, 0.9, 0.15),
      forearmR: V(-0.25, 0.85, 0.45),
    }, { hips: [0, -0.02, -0.02] }),
    finisher: empressFinisher,
    finisherWind: () => e({
      ...empressFinisher().dirs,
      spine: V(0, 1, -0.15),
      chest: V(0, 1, -0.2),
      armR: V(-0.6, 0.5, 0.6),
      forearmR: V(-0.4, 0.6, 0.65),
    }, { hips: [0, -0.12, -0.08], twist: { chest: 18 } }),
    special: empressSpecial,
    specialWind: () => e({
      ...empressSpecial().dirs,
      spine: V(0, 1, 0.1),
      chest: V(0, 1, 0.06),
      armL: V(0.3, -0.9, 0.1),
      forearmL: V(0.15, -0.5, 0.85),
      armR: V(-0.3, -0.9, 0.1),
      forearmR: V(-0.15, -0.5, 0.85),
    }, { hips: [0, -0.08, 0] }),
    skill2: empressSkill2,
    skill2Wind: () => e({
      ...empressSkill2().dirs,
      spine: V(0, 1, 0.1),
      chest: V(0, 1, -0.02),
      armR: V(-0.75, 0.35, 0.4),
      forearmR: V(-0.5, 0.4, 0.75),
    }, { hips: [0, -0.12, -0.04], twist: { chest: 22 } }),
    skill3: empressSkill3,
    skill3Wind: () => e({
      ...empressSkill3().dirs,
      armL: V(0.5, 0.7, 0.4),
      forearmL: V(0.35, 0.75, 0.5),
      handL: V(0.2, 0.8, 0.55),
      armR: V(-0.5, 0.7, 0.4),
      forearmR: V(-0.35, 0.75, 0.5),
      handR: V(-0.2, 0.8, 0.55),
    }, { hips: [0, -0.08, 0], twist: { hips: -12 } }),
    hit: empressHit,
    guardHit: empressGuardHit,
    knockdown: empressKnockdown,
    recovery: empressRecovery,
    dead: empressDead,
    win: () => e({
      ...empressIdle().dirs,
      armR: V(-0.12, -0.6, 0.8),
      forearmR: V(-0.05, -0.2, 1),
      handR: V(0, 0, 1),
      head: V(0, 1, 0.04),
    }, { hips: [0, 0, 0], twist: { chest: -4 } }),
    awakenWind: empressSpecialWind,
  };
}

export const ANIMATION_RIGS = {
  kage: kageStyle,
  empress: empressStyle,
};

/**
 * Replace a template's clips with the authored set for the given rig.
 * Returns the same array that was generated, for easy verification.
 */
export function buildCharacterClips(template, rigKey) {
  const rig = createPoseRig(template.scene, rigKey);
  template.poseRig = rig;
  const specs = standardSpecs(ANIMATION_RIGS[rigKey]());
  const clips = buildSet(rig, specs);
  template.clips = clips;
  template.animations = clips;
  return clips;
}

/** Debug helper used by the animation lab. */
export function buildDebugClip(template, rigKey, name, keys, duration, loop = false) {
  const rig = template.poseRig || createPoseRig(template.scene, rigKey);
  template.poseRig = rig;
  return bakeClip(rig, name, keys, duration, { loop });
}

export { createPoseRig as _createPoseRig, solvePose as _solvePose, bakeClip as _bakeClip, P as _P, C as _C, STAND as _STAND, COMBAT as _COMBAT };
