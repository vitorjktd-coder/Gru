export const RANK_XP = [0, 450, 1100, 2100, 3400, 5000, 7000, 9400, 12200, 15400, 19000]
export const RANKS = [
  'RECRUIT', 'CORPORAL', 'SERGEANT', 'STAFF SGT.', 'LIEUTENANT',
  'CAPTAIN', 'MAJOR', 'COLONEL', 'GHOST', 'LEGEND', 'IMMORTAL'
]

export const RIFLES = [
  {
    id: 'm24',
    name: 'M24 SWS',
    short: 'M24',
    caliber: '7.62 × 51 MM',
    origin: 'UNITED STATES',
    damage: 86,
    headMult: 3,
    velocity: 790,
    magazine: 5,
    boltTime: 0.92,
    reloadTime: 2.75,
    recoil: 1.0,
    dispersion: 0.00055,
    boltAction: true,
    unlock: 0,
    desc: 'The quiet professional. Balanced, dependable and deadly at medium range.',
    color: 0x4b5135,
    stats: { damage: 64, range: 78, control: 74, stealth: 88 }
  },
  {
    id: 'awm',
    name: 'AWM .338',
    short: 'AWM',
    caliber: '.338 LAPUA MAG',
    origin: 'UNITED KINGDOM',
    damage: 112,
    headMult: 3.2,
    velocity: 910,
    magazine: 5,
    boltTime: 1.02,
    reloadTime: 3.0,
    recoil: 1.35,
    dispersion: 0.00042,
    boltAction: true,
    unlock: 2,
    desc: 'Flat-shooting magnum rifle with exceptional reach in adverse weather.',
    color: 0x232a26,
    stats: { damage: 82, range: 92, control: 62, stealth: 70 }
  },
  {
    id: 'm82',
    name: 'M82A1 BARRETT',
    short: 'M82A1',
    caliber: '.50 BMG',
    origin: 'UNITED STATES',
    damage: 148,
    headMult: 2.6,
    velocity: 860,
    magazine: 10,
    boltTime: 0.36,
    reloadTime: 3.55,
    recoil: 2.25,
    dispersion: 0.00078,
    boltAction: false,
    unlock: 4,
    desc: 'Anti-materiel platform. Punishing recoil, devastating terminal effect.',
    color: 0x2f3032,
    stats: { damage: 100, range: 84, control: 38, stealth: 40 }
  },
  {
    id: 'mk14',
    name: 'MK14 EBR',
    short: 'MK14',
    caliber: '7.62 × 51 MM',
    origin: 'UNITED STATES',
    damage: 68,
    headMult: 2.5,
    velocity: 830,
    magazine: 10,
    boltTime: 0.18,
    reloadTime: 2.35,
    recoil: 1.15,
    dispersion: 0.0011,
    boltAction: false,
    unlock: 7,
    desc: 'Semi-automatic designated marksman rifle. Fast follow-up, less precise.',
    color: 0x3e3d32,
    stats: { damage: 54, range: 70, control: 52, stealth: 55 }
  }
]

export const SCOPES = [
  { id: 'field', name: 'FIELD 4–8×', minZoom: 4, maxZoom: 8, clarity: 1, unlock: 0, desc: 'Standard variable optic. Clean mil-dot glass.' },
  { id: 'tactical', name: 'TACTICAL 6–12×', minZoom: 6, maxZoom: 12, clarity: 1.08, unlock: 1, desc: 'Long-range optic with illuminated reticle.' },
  { id: 'thermal', name: 'THERMAL 8–16×', minZoom: 8, maxZoom: 16, clarity: 1.15, unlock: 4, desc: 'High-magnification thermal optic. Highlights warm targets.' }
]

export const SKINS = [
  { id: 'olive', name: 'OLIVE DRAB', unlock: 0, body: 0x4b5135, accent: 0x262b22, metal: 0x1d201c },
  { id: 'black', name: 'MIDNIGHT', unlock: 0, body: 0x24262a, accent: 0x15171a, metal: 0x0d0e10 },
  { id: 'winter', name: 'WINTER CAMO', unlock: 1, body: 0xc9cec7, accent: 0x69716c, metal: 0x292c2d },
  { id: 'desert', name: 'DESERT STORM', unlock: 2, body: 0xa3906b, accent: 0x5d5241, metal: 0x27241e },
  { id: 'urban', name: 'URBAN GHOST', unlock: 3, body: 0x59616a, accent: 0x2b3036, metal: 0x181b1e },
  { id: 'gold', name: 'GOLD STANDARD', unlock: 6, body: 0xb68a39, accent: 0x6f5221, metal: 0x2b2415 }
]

export const WEATHERS = {
  clear: { name: 'CLEAR', fog: 0.00115, wind: 2.1, windDir: 142, rain: 0, snow: 0, cloud: 0.28 },
  dawn: { name: 'DAWN / MIST', fog: 0.0019, wind: 1.2, windDir: 80, rain: 0, snow: 0, cloud: 0.5 },
  snow: { name: 'HEAVY SNOW', fog: 0.0032, wind: 5.6, windDir: 275, rain: 0, snow: 1, cloud: 0.82 },
  storm: { name: 'ELECTRICAL STORM', fog: 0.0031, wind: 8.4, windDir: 225, rain: 1, snow: 0, cloud: 0.94 },
  dusk: { name: 'DUST / DUSK', fog: 0.0022, wind: 4.6, windDir: 310, rain: 0, snow: 0, cloud: 0.58 }
}

export const MISSIONS = [
  {
    id: 'silent-dawn',
    index: 0,
    name: 'SILENT DAWN',
    codename: 'OPERATION NIGHTINGALE',
    region: 'KARST VALLEY — SECTOR 4',
    time: '05:40',
    weather: 'dawn',
    threat: 'MODERATE',
    enemyCount: 13,
    difficulty: 'RECOMMENDED',
    xp: 1200,
    description: 'A warlord’s courier network is meeting in the valley. Eliminate Major Volkov, recover the ledger, and leave no trail.',
    briefing: 'Insertion is on the southern ridge. Volkov is expected at the village market at first light. A radio tower at the military annex is relaying his orders. Keep the shot clean, Ghost.',
    map: { x: 22, y: 43, scale: 0.88 },
    objectives: [
      { id: 'overwatch', type: 'reach', label: 'Reach the overwatch', hint: 'Move north along the ridge', pos: [12, 128], radius: 13, requires: [] },
      { id: 'hvt', type: 'eliminate', label: 'Eliminate Major Volkov', hint: 'Target marked in the village', target: 'hvt', requires: [] },
      { id: 'intel', type: 'interact', label: 'Recover the courier ledger', hint: 'Ledger is inside the chapel', pos: [43, -61], radius: 4.2, requires: ['hvt'] },
      { id: 'exfil', type: 'reach', label: 'Exfiltrate to extraction', hint: 'LZ is south-east of the village', pos: [84, 154], radius: 12, requires: ['overwatch', 'hvt', 'intel'] }
    ],
    spawn: { pos: [0, 171], yaw: 0 },
    timeOfDay: 0.24
  },
  {
    id: 'cold-front',
    index: 1,
    name: 'COLD FRONT',
    codename: 'OPERATION WHITEOUT',
    region: 'KARST VALLEY — ANNEX 9',
    time: '23:15',
    weather: 'snow',
    threat: 'HIGH',
    enemyCount: 16,
    difficulty: 'VETERAN',
    xp: 1800,
    description: 'The annex radar is guiding artillery onto friendly lines. Disable the array and silence the observation teams before the storm clears.',
    briefing: 'A blizzard is rolling through the pass. Use the noise. Two marksmen are dug into the watchtowers and the radar array sits inside the wire. Extraction is by the frozen creek.',
    map: { x: 65, y: 28, scale: 0.82 },
    objectives: [
      { id: 'sniper-north', type: 'eliminate', label: 'Silence north observation team', hint: 'North watchtower', target: 'sniper-north', requires: [] },
      { id: 'sniper-west', type: 'eliminate', label: 'Silence west observation team', hint: 'West watchtower', target: 'sniper-west', requires: [] },
      { id: 'radar', type: 'destroy', label: 'Destroy the radar array', hint: 'Inside the military annex', target: 'radar', requires: [] },
      { id: 'exfil', type: 'reach', label: 'Reach the frozen creek', hint: 'Extraction south of the annex', pos: [10, 110], radius: 14, requires: ['sniper-north', 'sniper-west', 'radar'] }
    ],
    spawn: { pos: [75, 148], yaw: -0.28 },
    timeOfDay: 0.02
  },
  {
    id: 'blackwatch',
    index: 2,
    name: 'BLACKWATCH',
    codename: 'OPERATION THUNDERHEAD',
    region: 'KARST VALLEY — FORWARD BASE',
    time: '18:55',
    weather: 'storm',
    threat: 'EXTREME',
    enemyCount: 19,
    difficulty: 'ELITE',
    xp: 2600,
    description: 'A coup is moving through the valley under cover of the storm. Break the forward element, destroy their transports, and disappear before the column arrives.',
    briefing: 'This is a direct action hit, not a quiet one. Six men from the forward element, two fuel trucks, then exfil across the eastern field. The storm will mask your sound for a while. Use it.',
    map: { x: 74, y: 33, scale: 0.84 },
    objectives: [
      { id: 'patrols', type: 'eliminate_count', label: 'Break the forward element', hint: 'Eliminate 6 hostiles', count: 6, requires: [] },
      { id: 'truck-1', type: 'destroy', label: 'Destroy transport ALPHA', hint: 'Fuel truck beside the hangar', target: 'truck-1', requires: [] },
      { id: 'truck-2', type: 'destroy', label: 'Destroy transport BRAVO', hint: 'Fuel truck by the east gate', target: 'truck-2', requires: [] },
      { id: 'survive', type: 'survive', label: 'Survive the counter-attack', hint: 'Hold position for 35 seconds', seconds: 35, requires: ['patrols'] },
      { id: 'exfil', type: 'reach', label: 'Escape across the eastern field', hint: 'Extraction east of the annex', pos: [205, 20], radius: 15, requires: ['patrols', 'truck-1', 'truck-2', 'survive'] }
    ],
    spawn: { pos: [138, -18], yaw: -0.5 },
    timeOfDay: 0.77
  }
]

export const QUALITY = {
  low: {
    label: 'LOW', pixelRatio: 0.75, shadowMap: 512, shadows: false, antialias: false,
    fogScale: 1.15, treeCount: 190, grassCount: 350, drawDistance: 420, particles: 0.5
  },
  medium: {
    label: 'MEDIUM', pixelRatio: 1.0, shadowMap: 1024, shadows: true, antialias: true,
    fogScale: 1, treeCount: 310, grassCount: 850, drawDistance: 520, particles: 0.8
  },
  high: {
    label: 'HIGH', pixelRatio: 1.35, shadowMap: 2048, shadows: true, antialias: true,
    fogScale: 0.92, treeCount: 430, grassCount: 1500, drawDistance: 620, particles: 1
  }
}

export function rankForXp (xp) {
  let idx = 0
  for (let i = 0; i < RANK_XP.length; i++) if (xp >= RANK_XP[i]) idx = i
  return idx
}

export function nextRankXp (xp) {
  const idx = rankForXp(xp)
  return RANK_XP[Math.min(idx + 1, RANK_XP.length - 1)]
}

export function defaultProfile () {
  return {
    xp: 0,
    kills: 0,
    headshots: 0,
    shots: 0,
    hits: 0,
    longestShot: 0,
    missions: {},
    equipped: { rifle: 'm24', scope: 'field', skin: 'olive' },
    settings: {
      sensitivity: 1,
      quality: 'high',
      volume: 0.72,
      invertY: false,
      aimToggle: true,
      showTutorial: true
    }
  }
}

export function loadProfile () {
  try {
    const raw = localStorage.getItem('ghostline.profile.v1')
    if (!raw) return defaultProfile()
    const p = JSON.parse(raw)
    return { ...defaultProfile(), ...p, settings: { ...defaultProfile().settings, ...(p.settings || {}) }, equipped: { ...defaultProfile().equipped, ...(p.equipped || {}) } }
  } catch {
    return defaultProfile()
  }
}

export function saveProfile (profile) {
  try { localStorage.setItem('ghostline.profile.v1', JSON.stringify(profile)) } catch {}
}

export function getRifle (id) { return RIFLES.find(r => r.id === id) || RIFLES[0] }
export function getScope (id) { return SCOPES.find(s => s.id === id) || SCOPES[0] }
export function getSkin (id) { return SKINS.find(s => s.id === id) || SKINS[0] }

export function isUnlocked (item, rank) {
  return rank >= item.unlock
}
