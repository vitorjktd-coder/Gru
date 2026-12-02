import * as THREE from 'three';
import { retargetClips } from './character.js';

// ---------------------------------------------------------------------------
// Downloaded combat motion
//
// The clips come from Quaternius' CC0 Universal Animation Library 1 + 2
// (distributed through itch.io), authored on a shared Unreal-style humanoid
// rig. The runtime never loads that source rig: the clips are retargeted
// offline onto Kage's Mixamo skeleton and the Shadow Empress' DEF skeleton,
// then serialised into public/models/mocap_*.json.
//
// `tools/build_mocap.js` regenerates those JSON files from the source GLBs.
// This module owns the bone maps and clip naming so the offline build and the
// runtime stay in sync.
// ---------------------------------------------------------------------------

// Three.js sanitises node names on load (PropertyBinding.sanitizeNodeName), so
// the exporter's `mixamorig:` colon never survives in the loaded skeleton.
const MIXAMO = {
  hips: 'mixamorigHips_01',
  spine: 'mixamorigSpine_02',
  spine1: 'mixamorigSpine1_03',
  chest: 'mixamorigSpine2_04',
  neck: 'mixamorigNeck_05',
  head: 'mixamorigHead_06',
  shoulderL: 'mixamorigLeftShoulder_08',
  armL: 'mixamorigLeftArm_09',
  forearmL: 'mixamorigLeftForeArm_010',
  handL: 'mixamorigLeftHand_011',
  shoulderR: 'mixamorigRightShoulder_032',
  armR: 'mixamorigRightArm_033',
  forearmR: 'mixamorigRightForeArm_034',
  handR: 'mixamorigRightHand_035',
  thighL: 'mixamorigLeftUpLeg_055',
  shinL: 'mixamorigLeftLeg_056',
  footL: 'mixamorigLeftFoot_057',
  toeL: 'mixamorigLeftToeBase_058',
  thighR: 'mixamorigRightUpLeg_060',
  shinR: 'mixamorigRightLeg_061',
  footR: 'mixamorigRightFoot_062',
  toeR: 'mixamorigRightToeBase_063',
};

// The Shadow Empress' Blender rig uses DEF- deform bones with a shared suffix.
// Dots are sanitised away as well (`DEF-spine.001` -> `DEF-spine001`).
const DEF = {
  hips: 'DEF-spine_nier1_rig',
  spine: 'DEF-spine001_nier1_rig',
  spine1: 'DEF-spine002_nier1_rig',
  chest: 'DEF-spine003_nier1_rig',
  neck: 'DEF-spine005_nier1_rig',
  head: 'DEF-spine006_nier1_rig',
  shoulderL: 'DEF-shoulderL_nier1_rig',
  armL: 'DEF-upper_armL_nier1_rig',
  forearmL: 'DEF-forearmL_nier1_rig',
  handL: 'DEF-handL_nier1_rig',
  shoulderR: 'DEF-shoulderR_nier1_rig',
  armR: 'DEF-upper_armR_nier1_rig',
  forearmR: 'DEF-forearmR_nier1_rig',
  handR: 'DEF-handR_nier1_rig',
  thighL: 'DEF-thighL_nier1_rig',
  shinL: 'DEF-shinL_nier1_rig',
  footL: 'DEF-footL_nier1_rig',
  toeL: 'DEF-toeL_nier1_rig',
  thighR: 'DEF-thighR_nier1_rig',
  shinR: 'DEF-shinR_nier1_rig',
  footR: 'DEF-footR_nier1_rig',
  toeR: 'DEF-toeR_nier1_rig',
};

function mappingFor(t) {
  return {
    pairs: [
      ['pelvis', t.hips],
      ['spine_01', t.spine],
      ['spine_02', t.spine1],
      ['spine_03', t.chest],
      ['neck_01', t.neck],
      ['Head', t.head],
      ['clavicle_l', t.shoulderL],
      ['upperarm_l', t.armL],
      ['lowerarm_l', t.forearmL],
      ['hand_l', t.handL],
      ['clavicle_r', t.shoulderR],
      ['upperarm_r', t.armR],
      ['lowerarm_r', t.forearmR],
      ['hand_r', t.handR],
      ['thigh_l', t.thighL],
      ['calf_l', t.shinL],
      ['foot_l', t.footL],
      ['ball_l', t.toeL],
      ['thigh_r', t.thighR],
      ['calf_r', t.shinR],
      ['foot_r', t.footR],
      ['ball_r', t.toeR],
    ],
    chains: [
      ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head'],
      ['clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l'],
      ['clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r'],
      ['thigh_l', 'calf_l', 'foot_l', 'ball_l'],
      ['thigh_r', 'calf_r', 'foot_r', 'ball_r'],
    ],
  };
}

export const MOCAP_TARGETS = {
  kage: mappingFor(MIXAMO),
  empress: mappingFor(DEF),
};

// Source clips that the offline builder retargets for every character. Keeping
// one superset makes the build cheap and lets each fighter pick a distinct
// subset below.
export const MOCAP_SOURCES = [
  'Punch_Jab',
  'Punch_Cross',
  'Melee_Hook',
  'Melee_Hook_Rec',
  'Zombie_Scratch',
  'OverhandThrow',
  'Shield_OneShot',
  'Sword_Regular_A',
  'Sword_Regular_B',
  'Sword_Regular_C',
  'Sword_Regular_Combo',
  'Sword_Heavy_Combo',
  'Sword_Dash',
  'Sword_Block',
];

// Per-fighter move list. Each downloaded source clip replaces the procedural
// clip of the same name, so roster timing and combat logic keep working while
// the visible performance comes from the downloaded animation library.
// `speed` is the playback rate baked into the clip: the source libraries are
// authored for cinematic timing, while the brawler needs snappy beats.
export const MOCAP_MOVES = {
  kage: [
    { source: 'Punch_Jab', name: 'Combo_01', speed: 1.55 },
    { source: 'Punch_Cross', name: 'Combo_02', speed: 1.7 },
    { source: 'Melee_Hook', name: 'Combo_03', speed: 0.95 },
    { source: 'Shield_OneShot', name: 'Combo_04', speed: 1.6 },
    { source: 'Melee_Hook_Rec', name: 'Combo_03_1', speed: 0.8 },
    { source: 'OverhandThrow', name: 'Combo_04_1', speed: 1.55 },
  ],
  empress: [
    { source: 'Sword_Regular_A', name: 'Combo_01', speed: 1.0 },
    { source: 'Sword_Regular_B', name: 'Combo_02', speed: 1.0 },
    { source: 'Sword_Regular_C', name: 'Combo_03', speed: 2.7 },
    { source: 'Sword_Regular_Combo', name: 'Combo_04', speed: 3.4 },
    { source: 'Sword_Regular_C', name: 'Combo_03_1', speed: 2.35 },
    { source: 'Sword_Heavy_Combo', name: 'Combo_04_1', speed: 4.6 },
    { source: 'Sword_Regular_Combo', name: 'Skill_03', speed: 3.1 },
  ],
};

export const MOCAP_URLS = {
  kage: './public/models/mocap_kage.json',
  empress: './public/models/mocap_empress.json',
};

function retimeClip(clip, speed) {
  if (!speed || Math.abs(speed - 1) < 1e-4) return clip;
  const scale = 1 / speed;
  const tracks = clip.tracks.map((track) => {
    const times = new Float32Array(track.times.length);
    for (let i = 0; i < track.times.length; i++) times[i] = track.times[i] * scale;
    return new track.constructor(track.name, times, track.values);
  });
  return new THREE.AnimationClip(clip.name, clip.duration * scale, tracks);
}

/**
 * Retarget the shared source clips onto one prepared character template.
 * Returns { clips, bySource } where clips use the per-fighter output names.
 */
export function retargetMocap(sourceTemplate, targetTemplate, rigKey) {
  const mapping = MOCAP_TARGETS[rigKey];
  if (!mapping) throw new Error(`Unknown mocap target: ${rigKey}`);
  const moves = MOCAP_MOVES[rigKey];
  const bySource = new Map();
  const sources = [...new Set(moves.map((m) => m.source))];
  const raw = retargetClips(sourceTemplate, targetTemplate, sources, mapping);
  for (const clip of raw) bySource.set(clip.name, clip);
  const clips = [];
  for (const move of moves) {
    const clip = bySource.get(move.source);
    if (!clip) continue;
    const renamed = new THREE.AnimationClip(move.name, clip.duration, clip.tracks);
    clips.push(retimeClip(renamed, move.speed));
  }
  return { clips, bySource };
}

/** Serialise retargeted clips into the compact runtime JSON format. */
export function clipsToJSON(clips) {
  const out = {};
  for (const clip of clips) {
    const tracks = {};
    for (const track of clip.tracks) {
      if (!track.name.endsWith('.quaternion')) continue;
      const bone = track.name.slice(0, -'.quaternion'.length);
      tracks[bone] = {
        times: Array.from(track.times, (v) => Math.round(v * 10000) / 10000),
        values: Array.from(track.values, (v) => Math.round(v * 100000) / 100000),
      };
    }
    out[clip.name] = { duration: Math.round(clip.duration * 10000) / 10000, tracks };
  }
  return { version: 1, clips: out };
}

/** Rebuild AnimationClips from the runtime JSON format. */
export function clipsFromJSON(data) {
  const clips = [];
  for (const [name, spec] of Object.entries(data.clips || {})) {
    const tracks = [];
    for (const [bone, frames] of Object.entries(spec.tracks || {})) {
      tracks.push(
        new THREE.QuaternionKeyframeTrack(
          `${bone}.quaternion`,
          frames.times,
          frames.values
        )
      );
    }
    if (tracks.length) clips.push(new THREE.AnimationClip(name, spec.duration, tracks));
  }
  return clips;
}

/** Merge a set of clips into a prepared template, replacing same-name clips. */
export function addClips(template, clips) {
  const byName = new Map((template.clips || []).map((c) => [c.name, c]));
  for (const clip of clips) byName.set(clip.name, clip);
  template.clips = [...byName.values()];
  template.animations = template.clips;
  return template.clips;
}
