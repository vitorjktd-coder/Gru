import * as THREE from '../vendor/three/three.module.min.js'
import { WEATHERS, QUALITY } from './config.js'

const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const lerp = (a, b, t) => a + (b - a) * t
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
const dist2 = (x, z, px, pz) => Math.hypot(x - px, z - pz)

function mulberry32 (seed) {
  return function () {
    let t = seed += 0x6D2B79F5
    t = Math.imul(t ^ t >>> 15, t | 1)
    t ^= t + Math.imul(t ^ t >>> 7, t | 61)
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}

function makeTuftGeometry () {
  const verts = []
  const idx = []
  let vi = 0
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI
    const dx = Math.cos(a) * 0.42
    const dz = Math.sin(a) * 0.42
    verts.push(-dx, 0, -dz, dx, 0, dz, dx * 0.72, 0.7, dz * 0.72, -dx * 0.72, 0.7, -dz * 0.72)
    idx.push(vi, vi + 1, vi + 2, vi, vi + 2, vi + 3)
    vi += 4
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

function makeSphereTexture () {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const ctx = c.getContext('2d')
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
  grad.addColorStop(0, 'rgba(255,255,255,1)')
  grad.addColorStop(0.35, 'rgba(255,255,255,0.8)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 64, 64)
  return new THREE.CanvasTexture(c)
}

const SKY_VERT = `
  varying vec3 vWorldPosition;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorldPosition = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`

const SKY_FRAG = `
  uniform vec3 topColor;
  uniform vec3 bottomColor;
  uniform vec3 sunColor;
  uniform vec3 sunDirection;
  uniform vec3 moonDirection;
  uniform float time;
  uniform float cloudiness;
  uniform float night;
  uniform float flash;
  varying vec3 vWorldPosition;

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float n = 0.0;
    n += 0.58 * noise(p);
    n += 0.28 * noise(p * 2.1 + 11.7);
    n += 0.14 * noise(p * 4.3 + 3.2);
    return n;
  }
  void main() {
    vec3 dir = normalize(vWorldPosition);
    float horizon = pow(clamp(dir.y, 0.0, 1.0), 0.52);
    vec3 col = mix(bottomColor, topColor, horizon);

    float sunDot = max(dot(dir, normalize(sunDirection)), 0.0);
    col += sunColor * pow(sunDot, 620.0) * 2.3;
    col += sunColor * pow(sunDot, 9.0) * 0.14;

    float moonDot = max(dot(dir, normalize(moonDirection)), 0.0);
    col += vec3(0.72, 0.82, 0.96) * pow(moonDot, 900.0) * 1.7 * night;
    col += vec3(0.3, 0.42, 0.65) * pow(moonDot, 20.0) * 0.1 * night;

    if (night > 0.15 && dir.y > 0.02) {
      vec3 sp = dir * 420.0;
      vec2 cell = floor(sp.xz);
      float h = hash(cell + floor(sp.y) * 19.3);
      float star = step(0.996, h) * smoothstep(0.05, 0.36, dir.y) * night;
      col += vec3(0.75, 0.82, 1.0) * star * (0.65 + 0.35 * sin(time * 1.7 + h * 60.0));
    }

    float cloudBase = fbm(dir.xz / max(0.12, dir.y + 0.24) * 2.0 + vec2(time * 0.004, time * 0.0015));
    float cloudMask = smoothstep(0.48, 0.68, cloudBase + cloudiness * 0.22) * smoothstep(0.0, 0.25, dir.y);
    vec3 cloudCol = mix(vec3(0.12, 0.15, 0.18), vec3(0.78, 0.82, 0.85), max(0.12, 1.0 - cloudiness * 0.72));
    cloudCol = mix(cloudCol, sunColor * 0.68, pow(sunDot, 4.0) * 0.34 * (1.0 - night));
    col = mix(col, cloudCol, cloudMask * cloudiness * 0.9);

    col += vec3(0.55, 0.65, 0.9) * flash * 0.55;
    gl_FragColor = vec4(col, 1.0);
  }
`

export class World {
  constructor (scene, renderer, mission, qualityKey = 'high', onLightning = null) {
    this.scene = scene
    this.renderer = renderer
    this.mission = mission
    this.qualityKey = qualityKey
    this.quality = QUALITY[qualityKey] || QUALITY.high
    this.onLightning = onLightning
    this.rand = mulberry32(1337 + mission.index * 191)
    this.colliders = []
    this.destructibles = new Map()
    this.mapFeatures = []
    this.enemySpawns = []
    this.updatables = []
    this.weather = WEATHERS[mission.weather] || WEATHERS.clear
    const wr = this.weather.windDir * Math.PI / 180
    this.wind = new THREE.Vector3(Math.cos(wr), 0, Math.sin(wr)).multiplyScalar(this.weather.wind)
    this.flash = 0
    this.lightningTimer = 7 + this.rand() * 9
    this.time = 0
    this.shadowTimer = 0
    this.rain = null
    this.snow = null
    this.tmpV = new THREE.Vector3()
    this.materialCache = new Map()
    this.build()
  }

  material (color, opts = {}) {
    const key = color + JSON.stringify(opts)
    if (this.materialCache.has(key)) return this.materialCache.get(key)
    const m = new THREE.MeshStandardMaterial({ color, roughness: opts.roughness ?? 0.9, metalness: opts.metalness ?? 0.02, flatShading: !!opts.flat, side: opts.side || THREE.FrontSide, emissive: opts.emissive || 0x000000, emissiveIntensity: opts.emissiveIntensity || 0 })
    this.materialCache.set(key, m)
    return m
  }

  height (x, z) {
    let h = 1.65 * Math.sin(x * 0.021) + 1.25 * Math.cos(z * 0.017) + 0.65 * Math.sin((x + z) * 0.043)
    h += 0.32 * Math.sin(x * 0.11) * Math.cos(z * 0.08)
    const dv = dist2(x, z, 0, -94)
    h = lerp(h, 0.55 + 0.16 * Math.sin(x * 0.16), smoothstep(78, 28, dv))
    const db = dist2(x, z, 126, -166)
    h = lerp(h, 1.15 + 0.12 * Math.cos(z * 0.11), smoothstep(91, 45, db))
    h += 10.5 * Math.exp(-Math.pow((x - 22) / 112, 2) - Math.pow((z - 174) / 38, 2))
    h += 3.2 * Math.exp(-Math.pow((x + 88) / 72, 2) - Math.pow((z - 62) / 82, 2))
    const r = Math.hypot(x * 0.96, z)
    h += Math.max(0, r - 232) * 0.19 + Math.max(0, r - 298) * 0.42
    return h
  }

  build () {
    this.buildSky()
    this.buildLights()
    this.buildTerrain()
    this.buildRoads()
    this.buildMountains()
    this.buildTrees()
    this.buildRocks()
    this.buildVillage()
    this.buildBase()
    this.buildProps()
    this.buildEnemySpawns()
    this.buildWeather()
  }

  buildSky () {
    this.skyUniforms = {
      topColor: { value: new THREE.Color(0x284f78) },
      bottomColor: { value: new THREE.Color(0xd4a070) },
      sunColor: { value: new THREE.Color(0xffd3a0) },
      sunDirection: { value: new THREE.Vector3(0.4, 0.2, 0.7) },
      moonDirection: { value: new THREE.Vector3(-0.4, 0.6, -0.6) },
      time: { value: 0 },
      cloudiness: { value: this.weather.cloud },
      night: { value: 0 },
      flash: { value: 0 }
    }
    const mat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: true
    })
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(620, 32, 20), mat)
    this.sky.renderOrder = -10
    this.sky.frustumCulled = false
    this.scene.add(this.sky)
  }

  buildLights () {
    this.hemi = new THREE.HemisphereLight(0x9fb5c8, 0x3f3c2f, 0.85)
    this.scene.add(this.hemi)
    this.sun = new THREE.DirectionalLight(0xffd4a3, 2.2)
    this.sun.castShadow = this.quality.shadows
    this.sun.shadow.mapSize.set(this.quality.shadowMap, this.quality.shadowMap)
    this.sun.shadow.camera.near = 1
    this.sun.shadow.camera.far = 420
    const s = this.quality.shadows ? 118 : 80
    this.sun.shadow.camera.left = -s
    this.sun.shadow.camera.right = s
    this.sun.shadow.camera.top = s
    this.sun.shadow.camera.bottom = -s
    this.sun.shadow.bias = -0.00035
    this.sun.shadow.normalBias = 0.03
    this.scene.add(this.sun)
    this.scene.add(this.sun.target)
    this.ambient = new THREE.AmbientLight(0x6d7888, 0.24)
    this.scene.add(this.ambient)
    this.scene.fog = new THREE.FogExp2(0x98a4a7, this.weather.fog * this.quality.fogScale)
    this.renderer.shadowMap.enabled = this.quality.shadows
  }

  updateLighting (dt) {
    const t = this.mission.timeOfDay
    const day = smoothstep(0.14, 0.27, t) * (1 - smoothstep(0.72, 0.9, t))
    const dawn = Math.exp(-Math.pow((t - 0.24) / 0.075, 2))
    const dusk = Math.exp(-Math.pow((t - 0.78) / 0.09, 2))
    const night = clamp(1 - day * 1.35 + (t < 0.2 ? 0.4 : 0), 0, 1)
    const storm = this.weather.rain ? 0.58 : 0

    const dayTop = new THREE.Color(0x426f9f)
    const dayBottom = new THREE.Color(0xa9bdc5)
    const dawnTop = new THREE.Color(0x2f4b6a)
    const dawnBottom = new THREE.Color(0xd89461)
    const duskTop = new THREE.Color(0x342d43)
    const duskBottom = new THREE.Color(0xcf7b51)
    const nightTop = new THREE.Color(0x030812)
    const nightBottom = new THREE.Color(0x0c1728)
    let top = dayTop.clone().lerp(nightTop, night)
    let bottom = dayBottom.clone().lerp(nightBottom, night)
    top.lerp(dawnTop, dawn * 0.86)
    bottom.lerp(dawnBottom, dawn * 0.9)
    top.lerp(duskTop, dusk * 0.75)
    bottom.lerp(duskBottom, dusk * 0.92)
    const gray = new THREE.Color(0x566063)
    if (storm) {
      top.lerp(gray, 0.48)
      bottom.lerp(gray, 0.36)
    }

    const sunAz = (t * Math.PI * 2) + 0.45
    const sunEl = 0.09 + day * 0.78
    const sunDirection = new THREE.Vector3(Math.cos(sunAz), sunEl, Math.sin(sunAz) * 0.62).normalize()
    const moonDirection = new THREE.Vector3(-0.38, 0.64, -0.58).normalize()
    const lightDir = night > 0.55 ? moonDirection : sunDirection
    this.sunDirection = sunDirection
    this.moonDirection = moonDirection
    this.sun.position.copy(lightDir).multiplyScalar(185)
    this.sun.color.set(0xffd6a6).lerp(new THREE.Color(0xb8d2ff), night)
    if (storm) this.sun.color.lerp(new THREE.Color(0x93a6b7), 0.5)
    this.sun.intensity = (0.28 + day * 2.05) * (storm ? 0.62 : 1) + this.flash * 4.5
    this.hemi.color.copy(top).lerp(new THREE.Color(0xffffff), 0.34)
    this.hemi.groundColor.set(0x39392e).lerp(new THREE.Color(0x1b2230), night)
    this.hemi.intensity = 0.26 + day * 0.8 + this.flash * 1.5
    this.ambient.intensity = 0.15 + day * 0.18 + this.flash * 0.8
    this.scene.fog.color.copy(bottom).lerp(new THREE.Color(0x53616a), storm * 0.45)
    this.skyUniforms.topColor.value.copy(top)
    this.skyUniforms.bottomColor.value.copy(bottom)
    this.skyUniforms.sunColor.value.set(0xffd2a0).lerp(new THREE.Color(0x9cbcf8), night)
    this.skyUniforms.sunDirection.value.copy(sunDirection)
    this.skyUniforms.moonDirection.value.copy(moonDirection)
    this.skyUniforms.night.value = night
    this.skyUniforms.cloudiness.value = this.weather.cloud
    this.skyUniforms.flash.value = this.flash
    return { day, night, sunDirection, moonDirection }
  }

  buildTerrain () {
    const size = 700
    const segs = this.qualityKey === 'low' ? 100 : 150
    const geo = new THREE.PlaneGeometry(size, size, segs, segs)
    geo.rotateX(-Math.PI / 2)
    const pos = geo.attributes.position
    const colors = []
    const cGrass = new THREE.Color(0x5c683e)
    const cGrassDark = new THREE.Color(0x414d2e)
    const cDirt = new THREE.Color(0x776a4d)
    const cRock = new THREE.Color(0x6b675d)
    const cSnow = new THREE.Color(0xd5dbe0)
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i)
      const z = pos.getZ(i)
      const y = this.height(x, z)
      pos.setY(i, y)
      const n = (Math.sin(x * 0.31) * Math.cos(z * 0.27) + 1) * 0.5
      const slope = Math.abs(this.height(x + 1.6, z) - y) + Math.abs(this.height(x, z + 1.6) - y)
      let c = cGrass.clone().lerp(cGrassDark, n * 0.55)
      const path = Math.abs(x) < 11 && z > -170 && z < 210
      const basePad = dist2(x, z, 126, -166) < 92
      if (path || basePad) c.lerp(cDirt, path ? 0.52 : 0.23)
      if (slope > 0.7) c.lerp(cRock, smoothstep(0.7, 2.2, slope) * 0.85)
      if (y > 62) c.lerp(cSnow, smoothstep(62, 105, y) * 0.8)
      if (this.weather.snow) c.lerp(cSnow, smoothstep(25, 95, y) * 0.66 + 0.1)
      colors.push(c.r, c.g, c.b)
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    geo.computeVertexNormals()
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, flatShading: false })
    this.terrain = new THREE.Mesh(geo, mat)
    this.terrain.receiveShadow = true
    this.scene.add(this.terrain)
  }

  buildRoads () {
    const roadMat = new THREE.MeshStandardMaterial({ color: 0x75644b, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })
    const main = [[0, 226], [1, 180], [0, 140], [-2, 95], [-3, 42], [0, 2], [-4, -38], [0, -76], [0, -118], [22, -130], [58, -139], [92, -150], [126, -161], [160, -158]]
    const side = [[-4, -70], [-42, -74], [-78, -67], [-116, -53], [-158, -31]]
    this.addRibbon(main, 5.6, roadMat)
    this.addRibbon(side, 3.7, roadMat)
  }

  addRibbon (points, width, mat) {
    const verts = []
    const idx = []
    const hw = width / 2
    for (let i = 0; i < points.length; i++) {
      const [x, z] = points[i]
      const prev = points[Math.max(0, i - 1)]
      const next = points[Math.min(points.length - 1, i + 1)]
      const dx = next[0] - prev[0]
      const dz = next[1] - prev[1]
      const len = Math.hypot(dx, dz) || 1
      const px = -dz / len
      const pz = dx / len
      const y1 = this.height(x + px * hw, z + pz * hw) + 0.035
      const y2 = this.height(x - px * hw, z - pz * hw) + 0.035
      verts.push(x + px * hw, y1, z + pz * hw, x - px * hw, y2, z - pz * hw)
      if (i < points.length - 1) {
        const a = i * 2
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
      }
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3))
    geo.setIndex(idx)
    geo.computeVertexNormals()
    const mesh = new THREE.Mesh(geo, mat)
    mesh.receiveShadow = true
    this.scene.add(mesh)
  }

  buildMountains () {
    const colors = [0x4b5145, 0x3e4845, 0x565b50, 0x46493f, 0x5a5d52]
    const count = this.qualityKey === 'low' ? 15 : 23
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + this.rand() * 0.18
      const r = 288 + this.rand() * 105
      const x = Math.cos(a) * r
      const z = Math.sin(a) * r
      const h = 74 + this.rand() * 132
      const rad = 82 + this.rand() * 72
      const geo = new THREE.ConeGeometry(rad, h, 7, 3)
      const pos = geo.attributes.position
      for (let j = 0; j < pos.count; j++) {
        const y = pos.getY(j)
        if (y < h * 0.45) {
          pos.setX(j, pos.getX(j) * (0.8 + this.rand() * 0.35))
          pos.setZ(j, pos.getZ(j) * (0.8 + this.rand() * 0.35))
        }
      }
      geo.computeVertexNormals()
      const color = colors[Math.floor(this.rand() * colors.length)]
      const mat = new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading: true })
      const m = new THREE.Mesh(geo, mat)
      m.position.set(x, this.height(x, z) + h * 0.4 - 7, z)
      m.rotation.y = this.rand() * Math.PI
      this.scene.add(m)
      if (h > 152) {
        const cap = new THREE.Mesh(new THREE.ConeGeometry(rad * 0.29, h * 0.3, 7), new THREE.MeshStandardMaterial({ color: 0xd8dde0, roughness: 1, flatShading: true }))
        cap.position.set(x, this.height(x, z) + h * 0.4 - 7 + h * 0.36, z)
        cap.rotation.y = m.rotation.y
        this.scene.add(cap)
      }
    }
  }

  buildTrees () {
    const count = this.quality.treeCount
    const positions = []
    const village = [0, -94]
    const base = [126, -166]
    for (let i = 0; i < count * 4 && positions.length < count; i++) {
      const x = (this.rand() - 0.5) * 620
      const z = (this.rand() - 0.5) * 620
      if (Math.hypot(x, z) > 294) continue
      if (dist2(x, z, village[0], village[1]) < 88) continue
      if (dist2(x, z, base[0], base[1]) < 100) continue
      if (Math.abs(x) < 19 && z > -165 && z < 220) continue
      const forestWest = x < -52 && x > -235 && z > -190 && z < 130
      const forestEast = x > 175 && z < -40 && z > -220
      const chance = forestWest ? 0.92 : forestEast ? 0.72 : 0.2
      if (this.rand() > chance) continue
      if (positions.some(p => dist2(p[0], p[1], x, z) < 5.5)) continue
      positions.push([x, z])
    }
    const trunkGeo = new THREE.CylinderGeometry(0.22, 0.36, 4.8, 5)
    const canopyGeo = new THREE.ConeGeometry(2.4, 6.8, 7, 2)
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x493d2d, roughness: 1 })
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0x354b2d, roughness: 1, flatShading: true })
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, positions.length)
    const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, positions.length)
    trunks.castShadow = this.quality.shadows && this.qualityKey !== 'low'
    canopies.castShadow = this.quality.shadows && this.qualityKey === 'high'
    trunks.receiveShadow = true
    canopies.receiveShadow = true
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const s = new THREE.Vector3()
    const p = new THREE.Vector3()
    positions.forEach(([x, z], i) => {
      const y = this.height(x, z)
      const scale = 0.75 + this.rand() * 0.9
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.rand() * Math.PI * 2)
      p.set(x, y + 2.4 * scale, z)
      s.set(scale, scale, scale)
      m.compose(p, q, s)
      trunks.setMatrixAt(i, m)
      p.set(x, y + (4.7 + 3.2) * scale, z)
      s.set(scale * (0.82 + this.rand() * 0.42), scale, scale * (0.82 + this.rand() * 0.42))
      m.compose(p, q, s)
      canopies.setMatrixAt(i, m)
      const tint = 0.7 + this.rand() * 0.32
      canopies.setColorAt(i, new THREE.Color(0x3b522f).multiplyScalar(tint))
    })
    trunks.instanceMatrix.needsUpdate = true
    canopies.instanceMatrix.needsUpdate = true
    if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true
    this.scene.add(trunks, canopies)
    this.trees = [trunks, canopies]

    const tuftCount = this.quality.grassCount
    const tuftGeo = makeTuftGeometry()
    const tuftMat = new THREE.MeshStandardMaterial({ color: 0x677744, roughness: 1, side: THREE.DoubleSide })
    const grass = new THREE.InstancedMesh(tuftGeo, tuftMat, tuftCount)
    for (let i = 0; i < tuftCount; i++) {
      let x, z
      do {
        x = (this.rand() - 0.5) * 420
        z = (this.rand() - 0.5) * 420
      } while (dist2(x, z, 0, -90) < 25 || Math.abs(x) < 14)
      const y = this.height(x, z)
      const sc = 0.7 + this.rand() * 1.1
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.rand() * Math.PI)
      p.set(x, y + 0.02, z)
      s.set(sc, sc, sc)
      m.compose(p, q, s)
      grass.setMatrixAt(i, m)
    }
    grass.instanceMatrix.needsUpdate = true
    this.scene.add(grass)
  }

  buildRocks () {
    const count = this.qualityKey === 'low' ? 35 : 72
    const geo = new THREE.DodecahedronGeometry(1, 0)
    const mat = new THREE.MeshStandardMaterial({ color: 0x66645d, roughness: 1, flatShading: true })
    const rocks = new THREE.InstancedMesh(geo, mat, count)
    rocks.castShadow = this.quality.shadows
    rocks.receiveShadow = true
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    for (let i = 0; i < count; i++) {
      let x, z
      do {
        x = (this.rand() - 0.5) * 540
        z = (this.rand() - 0.5) * 540
      } while (dist2(x, z, 0, -94) < 65 || dist2(x, z, 126, -166) < 80)
      const sc = 0.6 + this.rand() * 2.1
      const y = this.height(x, z)
      q.setFromEuler(new THREE.Euler(this.rand() * 3, this.rand() * 3, this.rand() * 3))
      m.compose(new THREE.Vector3(x, y + sc * 0.35, z), q, new THREE.Vector3(sc, sc * 0.72, sc))
      rocks.setMatrixAt(i, m)
    }
    rocks.instanceMatrix.needsUpdate = true
    this.scene.add(rocks)
  }

  buildVillage () {
    const houses = [
      [-30, -88, 8, 6, 3.4, 0.04, 0xc2ab84],
      [14, -76, 9, 7, 3.2, -0.06, 0xb8a47e],
      [-11, -118, 8.5, 6, 3.5, 0.08, 0xc8b18b],
      [33, -111, 7, 5.5, 3.1, 0.32, 0xa99470],
      [-43, -121, 9, 6.5, 3.4, -0.22, 0xbfa982],
      [12, -137, 10, 6, 3.6, 0.02, 0xbca37a],
      [-22, -63, 7, 5, 3.0, 0.18, 0xc9b58e],
      [48, -91, 8, 5.5, 3.3, -0.14, 0xb7a27b],
      [-58, -92, 7.5, 5.8, 3.1, 0.1, 0xa99472]
    ]
    houses.forEach(([x, z, w, d, h, r, c], i) => this.makeHouse(x, z, w, d, h, r, c, i))
    this.makeChurch(50, -64)
    this.makeMarket(3, -96)

    const poleMat = this.material(0x3d3a31)
    for (let i = 0; i < 6; i++) {
      const x = -4 + i * 1.2
      const z = -116 + i * 7
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 4.2, 6), poleMat)
      pole.position.set(x, this.height(x, z) + 2.1, z)
      this.scene.add(pole)
    }

    this.makeWell(-27, -101)
    this.mapFeatures.push({ type: 'village', x: 0, z: -94, w: 112, h: 90 })
  }

  makeHouse (x, z, w, d, h, rot, color, index) {
    const y = this.height(x, z)
    const g = new THREE.Group()
    g.position.set(x, y, z)
    g.rotation.y = rot
    const wallMat = this.material(color, { roughness: 0.96 })
    const walls = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat)
    walls.position.y = h / 2
    walls.castShadow = this.quality.shadows
    walls.receiveShadow = true
    g.add(walls)
    const trim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.18, 0.22, d + 0.18), this.material(0x6c5d47))
    trim.position.y = h + 0.05
    g.add(trim)
    const roofMat = this.material(index % 3 === 0 ? 0x6d3e32 : index % 3 === 1 ? 0x51453b : 0x7a4f3d, { roughness: 0.94 })
    const roofAngle = 0.44
    for (const side of [-1, 1]) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(w + 0.9, 0.16, d * 0.64), roofMat)
      panel.position.set(0, h + 0.75, side * d * 0.24)
      panel.rotation.x = side * roofAngle
      panel.castShadow = this.quality.shadows
      panel.receiveShadow = true
      g.add(panel)
    }
    const winMat = new THREE.MeshStandardMaterial({ color: 0x171b18, emissive: 0xcf9a53, emissiveIntensity: this.mission.timeOfDay < 0.25 || this.mission.timeOfDay > 0.7 ? 0.35 : 0.03, roughness: 0.55, metalness: 0.1 })
    const winCount = Math.max(1, Math.floor(w / 3.5))
    for (let i = 0; i < winCount; i++) {
      for (const side of [-1, 1]) {
        const wx = (i - (winCount - 1) / 2) * (w / winCount) * 0.72
        const win = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.05, 0.08), winMat)
        win.position.set(wx, h * 0.58, side * (d / 2 + 0.02))
        g.add(win)
        const frame = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.22, 0.05), this.material(0x544837))
        frame.position.set(wx, h * 0.58, side * (d / 2 + 0.055))
        g.add(frame)
      }
    }
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.05, 2.0, 0.1), this.material(0x4a3728))
    door.position.set(-w * 0.22, 1.0, d / 2 + 0.06)
    g.add(door)
    this.scene.add(g)
    const cos = Math.abs(Math.cos(rot))
    const sin = Math.abs(Math.sin(rot))
    this.addCollider(x, z, (cos * w + sin * d) / 2 + 0.1, (sin * w + cos * d) / 2 + 0.1, y, y + h, 'building')
    this.mapFeatures.push({ type: 'building', x, z, w, h: d, rot })
  }

  makeChurch (x, z) {
    const y = this.height(x, z)
    const g = new THREE.Group()
    g.position.set(x, y, z)
    const stone = this.material(0xa89c86, { roughness: 1 })
    const body = new THREE.Mesh(new THREE.BoxGeometry(11, 7, 16), stone)
    body.position.y = 3.5
    body.castShadow = this.quality.shadows
    body.receiveShadow = true
    g.add(body)
    const roof = new THREE.Mesh(new THREE.BoxGeometry(12, 0.25, 17), this.material(0x4c4037))
    roof.position.y = 7.25
    roof.rotation.x = 0.16
    g.add(roof)
    const tower = new THREE.Mesh(new THREE.BoxGeometry(4.4, 14, 4.4), stone)
    tower.position.set(0, 7, 8.4)
    tower.castShadow = this.quality.shadows
    g.add(tower)
    const spire = new THREE.Mesh(new THREE.ConeGeometry(3.2, 5.5, 4), this.material(0x3d3630, { flat: true }))
    spire.position.set(0, 16.7, 8.4)
    spire.rotation.y = Math.PI / 4
    spire.castShadow = this.quality.shadows
    g.add(spire)
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.15, 1.4, 0.15), this.material(0x2e2a26))
    crossV.position.set(0, 20.1, 8.4)
    g.add(crossV)
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.15, 0.15), this.material(0x2e2a26))
    crossH.position.set(0, 20.3, 8.4)
    g.add(crossH)
    const door = new THREE.Mesh(new THREE.BoxGeometry(2.2, 3.4, 0.12), this.material(0x3a2b20))
    door.position.set(0, 1.7, -8.06)
    g.add(door)
    const winMat = new THREE.MeshStandardMaterial({ color: 0x201812, emissive: 0xd2a164, emissiveIntensity: 0.55 })
    for (let i = 0; i < 3; i++) {
      for (const side of [-1, 1]) {
        const win = new THREE.Mesh(new THREE.BoxGeometry(0.8, 2.2, 0.08), winMat)
        win.position.set(side * 5.54, 4.2, -3 + i * 4.4)
        win.rotation.y = Math.PI / 2
        g.add(win)
      }
    }
    this.scene.add(g)
    this.addCollider(x, z, 5.7, 8.2, y, y + 7.3, 'church')
    this.addCollider(x, z + 8.4, 2.4, 2.4, y, y + 16, 'tower')
    this.mapFeatures.push({ type: 'building', x, z, w: 11, h: 16 })
  }

  makeMarket (x, z) {
    const y = this.height(x, z)
    const wood = this.material(0x5a4632)
    const fabric = [0x8e3f34, 0xc1ad82, 0x445e4d]
    for (let i = 0; i < 3; i++) {
      const g = new THREE.Group()
      const px = x + (i - 1) * 10
      const pz = z + (i % 2) * 5 - 2
      g.position.set(px, this.height(px, pz), pz)
      for (const sx of [-1.7, 1.7]) for (const sz of [-1.3, 1.3]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 2.6, 5), wood)
        post.position.set(sx, 1.3, sz)
        g.add(post)
      }
      const cloth = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.1, 3.6), this.material(fabric[i]))
      cloth.position.y = 2.62
      cloth.rotation.z = 0.04
      cloth.castShadow = this.quality.shadows
      g.add(cloth)
      const table = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.12, 1.5), wood)
      table.position.set(0, 0.9, 0)
      g.add(table)
      for (const sx of [-1.2, 1.2]) for (const sz of [-0.45, 0.45]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.9, 0.1), wood)
        leg.position.set(sx, 0.45, sz)
        g.add(leg)
      }
      this.scene.add(g)
    }
    this.addCollider(x, z, 9, 5, y, y + 1.1, 'market')
  }

  makeWell (x, z) {
    const y = this.height(x, z)
    const stone = this.material(0x807b6d, { roughness: 1 })
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.4, 1.1, 12), stone)
    ring.position.set(x, y + 0.55, z)
    ring.castShadow = this.quality.shadows
    this.scene.add(ring)
    const postMat = this.material(0x4a3a29)
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.8, 0.14), postMat)
      post.position.set(x + sx * 1.1, y + 2.0, z)
      this.scene.add(post)
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.16, 0.16), postMat)
    beam.position.set(x, y + 3.3, z)
    this.scene.add(beam)
    this.addCollider(x, z, 1.5, 1.5, y, y + 1.2, 'well')
  }

  buildBase () {
    const bx = 126
    const bz = -166
    const y = this.height(bx, bz)
    this.makeHangar(153, -194, 28, 17, 9)
    this.makeBarracks(100, -194, 20, 9, 4.4)
    this.makeWarehouse(98, -143, 21, 13, 5.7)
    this.makeTower(77, -203)
    this.makeTower(181, -190)
    this.makeTower(80, -126)
    this.makeRadar(140, -157)
    this.makeTruck(108, -165, 'truck-1')
    this.makeTruck(168, -166, 'truck-2')

    const fenceMat = new THREE.LineBasicMaterial({ color: 0x4a4e46, transparent: true, opacity: 0.8 })
    const postMat = this.material(0x383d39)
    const fencePts = [[56, -226], [56, -111], [201, -111], [201, -226], [56, -226]]
    for (let s = 0; s < fencePts.length - 1; s++) {
      const [x1, z1] = fencePts[s]
      const [x2, z2] = fencePts[s + 1]
      const len = Math.hypot(x2 - x1, z2 - z1)
      const n = Math.floor(len / 4.2)
      for (let i = 0; i <= n; i++) {
        const t = i / n
        const x = lerp(x1, x2, t)
        const z = lerp(z1, z2, t)
        const h = this.height(x, z)
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.5, 0.09), postMat)
        post.position.set(x, h + 0.75, z)
        this.scene.add(post)
      }
      const linePoints = []
      for (let i = 0; i <= n; i++) {
        const t = i / n
        const x = lerp(x1, x2, t)
        const z = lerp(z1, z2, t)
        const h = this.height(x, z)
        linePoints.push(new THREE.Vector3(x, h + 1.35, z))
      }
      const geo = new THREE.BufferGeometry().setFromPoints(linePoints)
      this.scene.add(new THREE.Line(geo, fenceMat))
    }

    const sandMat = this.material(0x8d8062)
    const gateY = this.height(126, -111)
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 2; j++) {
        const bag = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.42, 0.7), sandMat)
        bag.position.set(126 + i * 1.1 - 1.1, gateY + 0.22 + j * 0.42, -111.8 + (j % 2) * 0.2)
        bag.rotation.y = (i % 2) * 0.06
        bag.castShadow = this.quality.shadows
        this.scene.add(bag)
      }
    }
    this.addCollider(126, -111.8, 2.8, 0.7, gateY, gateY + 1.1, 'sandbags')

    const tentMat = this.material(0x4b5240)
    for (let i = 0; i < 3; i++) {
      const tx = 112 + i * 11
      const tz = -214
      const ty = this.height(tx, tz)
      const tent = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 2.7, 6.4, 8, 1, false, 0, Math.PI), tentMat)
      tent.rotation.z = Math.PI / 2
      tent.position.set(tx, ty + 1.15, tz)
      tent.scale.set(1, 1, 0.7)
      this.scene.add(tent)
    }

    const flagPole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 8, 6), this.material(0x5e5c54))
    flagPole.position.set(126, this.height(126, -126) + 4, -126)
    this.scene.add(flagPole)
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.4, 8, 1), new THREE.MeshStandardMaterial({ color: 0x6d2320, side: THREE.DoubleSide, roughness: 1 }))
    flag.position.set(127.2, this.height(126, -126) + 7, -126)
    this.scene.add(flag)
    this.updatables.push((dt, time) => {
      const pos = flag.geometry.attributes.position
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i)
        pos.setZ(i, Math.sin(time * 3 + x * 2.1) * 0.12 * (x + 1.2))
      }
      pos.needsUpdate = true
    })

    this.makeTank(58, -184)
    this.mapFeatures.push({ type: 'base', x: 126, z: -166, w: 150, h: 115 })
  }

  makeHangar (x, z, w, d, h) {
    const y = this.height(x, z)
    const g = new THREE.Group()
    g.position.set(x, y, z)
    const wallMat = this.material(0x5a5f58, { roughness: 0.82, metalness: 0.25 })
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat)
    body.position.y = h / 2
    body.castShadow = this.quality.shadows
    body.receiveShadow = true
    g.add(body)
    for (const side of [-1, 1]) {
      const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 1.2, 0.3, d * 0.62), this.material(0x3a3f3b, { metalness: 0.3 }))
      roof.position.set(0, h + 0.7, side * d * 0.22)
      roof.rotation.x = side * 0.38
      g.add(roof)
    }
    const door = new THREE.Mesh(new THREE.BoxGeometry(w * 0.62, h * 0.82, 0.14), this.material(0x2b2f2c))
    door.position.set(0, h * 0.41, d / 2 + 0.08)
    g.add(door)
    for (let i = 0; i < 5; i++) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(w * 0.62, 0.2, 0.17), this.material(i % 2 ? 0x1e1f1b : 0xb4993e))
      stripe.position.set(0, h * 0.12 + i * 0.31, d / 2 + 0.18)
      g.add(stripe)
    }
    this.scene.add(g)
    this.addCollider(x, z, w / 2, d / 2, y, y + h, 'hangar')
    this.mapFeatures.push({ type: 'building', x, z, w, h: d })
  }

  makeBarracks (x, z, w, d, h) {
    const y = this.height(x, z)
    const g = new THREE.Group()
    g.position.set(x, y, z)
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.material(0x73715f, { roughness: 0.95 }))
    wall.position.y = h / 2
    wall.castShadow = this.quality.shadows
    wall.receiveShadow = true
    g.add(wall)
    const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.7, 0.2, d * 1.18), this.material(0x4a493f))
    roof.position.y = h + 0.2
    roof.rotation.z = 0.03
    g.add(roof)
    const winMat = new THREE.MeshStandardMaterial({ color: 0x121912, emissive: 0xcf9c55, emissiveIntensity: 0.2 })
    for (let i = 0; i < 5; i++) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.8, 0.07), winMat)
      win.position.set((i - 2) * 3.1, 2.7, d / 2 + 0.02)
      g.add(win)
    }
    this.scene.add(g)
    this.addCollider(x, z, w / 2, d / 2, y, y + h, 'barracks')
    this.mapFeatures.push({ type: 'building', x, z, w, h: d })
  }

  makeWarehouse (x, z, w, d, h) {
    const y = this.height(x, z)
    const g = new THREE.Group()
    g.position.set(x, y, z)
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.material(0x5e5c4d, { roughness: 0.94 }))
    wall.position.y = h / 2
    wall.castShadow = this.quality.shadows
    wall.receiveShadow = true
    g.add(wall)
    const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.22, d + 0.6), this.material(0x3d3c35))
    roof.position.y = h + 0.15
    g.add(roof)
    const door = new THREE.Mesh(new THREE.BoxGeometry(4.5, 3.7, 0.1), this.material(0x292b27))
    door.position.set(3, 1.85, d / 2 + 0.06)
    g.add(door)
    this.scene.add(g)
    this.addCollider(x, z, w / 2, d / 2, y, y + h, 'warehouse')
    this.mapFeatures.push({ type: 'building', x, z, w, h: d })
  }

  makeTower (x, z) {
    const y = this.height(x, z)
    const g = new THREE.Group()
    g.position.set(x, y, z)
    const wood = this.material(0x4b4031)
    for (const sx of [-1.5, 1.5]) for (const sz of [-1.5, 1.5]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.18, 7.4, 0.18), wood)
      leg.position.set(sx * 0.85, 3.7, sz * 0.85)
      leg.rotation.z = -sx * 0.055
      leg.rotation.x = sz * 0.055
      g.add(leg)
    }
    const platform = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.25, 4.2), this.material(0x574a36))
    platform.position.y = 7.4
    platform.castShadow = this.quality.shadows
    g.add(platform)
    for (let i = 0; i < 4; i++) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(i % 2 ? 0.08 : 4.2, 0.8, i % 2 ? 4.2 : 0.08), wood)
      rail.position.set(i % 2 ? (i === 1 ? -2.05 : 2.05) : 0, 7.85, i % 2 ? 0 : (i === 0 ? -2.05 : 2.05))
      g.add(rail)
    }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.18, 4.8), this.material(0x3b3a30))
    roof.position.y = 9.1
    g.add(roof)
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.7, 0.12), wood)
    post.position.set(0, 8.25, 2.0)
    g.add(post)
    this.scene.add(g)
    this.towerData = this.towerData || []
    this.towerData.push({ x, z, y: y + 7.55 })
    this.addCollider(x, z, 1.7, 1.7, y, y + 1.2, 'tower-base')
  }

  makeRadar (x, z) {
    const y = this.height(x, z)
    const g = new THREE.Group()
    g.position.set(x, y, z)
    const base = new THREE.Mesh(new THREE.BoxGeometry(5, 0.5, 5), this.material(0x4a4f4a, { metalness: 0.3 }))
    base.position.y = 0.25
    g.add(base)
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.4, 2.2, 8), this.material(0x343a37, { metalness: 0.4 }))
    pedestal.position.y = 1.5
    g.add(pedestal)
    const dishGroup = new THREE.Group()
    dishGroup.position.y = 3.4
    const dish = new THREE.Mesh(new THREE.SphereGeometry(3.2, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2.5), new THREE.MeshStandardMaterial({ color: 0x9ea29b, metalness: 0.5, roughness: 0.6, side: THREE.DoubleSide }))
    dish.rotation.x = -1.2
    dish.position.z = 0.2
    dishGroup.add(dish)
    const feed = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 4.8, 5), this.material(0x2c302d, { metalness: 0.5 }))
    feed.rotation.x = Math.PI / 2
    feed.position.z = -1.5
    dishGroup.add(feed)
    g.add(dishGroup)
    const lightMat = new THREE.MeshBasicMaterial({ color: 0xff3b25 })
    const blinker = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), lightMat)
    blinker.position.set(2.7, 5.8, 0)
    g.add(blinker)
    this.scene.add(g)
    this.radarDish = dishGroup
    this.updatables.push((dt) => { if (this.destructibles.get('radar')?.alive !== false) dishGroup.rotation.y += dt * 0.38 })
    this.addCollider(x, z, 3.4, 3.4, y, y + 7, 'radar', 'radar')
    this.registerDestructible('radar', g, x, z, y, 3.4, 3.4, 7, 220, true, 'RADAR ARRAY')
    this.mapFeatures.push({ type: 'target', x, z })
  }

  makeTruck (x, z, id) {
    const y = this.height(x, z)
    const g = new THREE.Group()
    g.position.set(x, y, z)
    g.rotation.y = -0.14
    const bodyMat = this.material(id === 'truck-1' ? 0x50543d : 0x5d4d38, { metalness: 0.18, roughness: 0.82 })
    const cab = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.5, 2.4), bodyMat)
    cab.position.set(2.6, 1.45, 0)
    cab.castShadow = this.quality.shadows
    g.add(cab)
    const cargo = new THREE.Mesh(new THREE.BoxGeometry(4.8, 2.8, 2.6), bodyMat)
    cargo.position.set(-1.2, 1.65, 0)
    cargo.castShadow = this.quality.shadows
    g.add(cargo)
    const canvas = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.2, 2.4), this.material(0x393b2d))
    canvas.position.set(-1.2, 3.13, 0)
    g.add(canvas)
    const wheelMat = this.material(0x171918)
    for (const wx of [-2.4, 0.6, 2.9]) {
      for (const wz of [-1.2, 1.2]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.34, 10), wheelMat)
        wheel.rotation.x = Math.PI / 2
        wheel.position.set(wx, 0.62, wz)
        g.add(wheel)
      }
    }
    this.scene.add(g)
    this.addCollider(x, z, 3.8, 1.6, y, y + 3.2, 'truck', id)
    this.registerDestructible(id, g, x, z, y, 3.8, 1.6, 3.2, 130, true, id === 'truck-1' ? 'TRANSPORT ALPHA' : 'TRANSPORT BRAVO')
  }

  makeTank (x, z) {
    const y = this.height(x, z)
    const g = new THREE.Group()
    g.position.set(x, y, z)
    g.rotation.y = 0.6
    const mat = this.material(0x454b3c, { metalness: 0.25 })
    const hull = new THREE.Mesh(new THREE.BoxGeometry(7, 1.8, 3.6), mat)
    hull.position.y = 1.4
    hull.castShadow = this.quality.shadows
    g.add(hull)
    const turret = new THREE.Mesh(new THREE.BoxGeometry(4, 1.4, 2.7), mat)
    turret.position.set(-0.4, 2.9, 0)
    g.add(turret)
    const gun = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 5, 7), this.material(0x2b2e27))
    gun.rotation.z = Math.PI / 2
    gun.position.set(3.2, 3, 0)
    g.add(gun)
    for (const wx of [-2.2, 0.2, 2.2]) {
      for (const wz of [-1.65, 1.65]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 0.4, 10), this.material(0x171918))
        wheel.rotation.x = Math.PI / 2
        wheel.position.set(wx, 0.58, wz)
        g.add(wheel)
      }
    }
    this.scene.add(g)
    this.addCollider(x, z, 4.1, 2.3, y, y + 3.6, 'tank')
  }

  buildProps () {
    const barrelPositions = [[6, -91], [7.4, -91.8], [-16, -92], [19, -104], [102, -172], [118, -176], [146, -148], [170, -156], [-35, -82]]
    for (const [x, z] of barrelPositions) this.makeBarrel(x, z, 'barrel-' + x + '-' + z)
    const cratePositions = [[-8, -88], [-7, -87], [22, -80], [24, -80.6], [31, -104], [-31, -113], [96, -152], [92, -151], [131, -176], [184, -164]]
    for (const [x, z] of cratePositions) this.makeCrate(x, z, 'crate-' + x + '-' + z)
    this.makeSandbagWall(-14, -72, 6)
    this.makeSandbagWall(29, -124, 5)
    this.makeSandbagWall(135, -112, 7)
    this.makeSandbagWall(72, -168, 5)
  }

  makeBarrel (x, z, id) {
    const y = this.height(x, z)
    const g = new THREE.Group()
    g.position.set(x, y, z)
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 1.1, 12), this.material(0x6b3326, { metalness: 0.28, roughness: 0.7 }))
    barrel.position.y = 0.55
    barrel.castShadow = this.quality.shadows
    g.add(barrel)
    for (const yy of [0.25, 0.85]) {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.08, 12), this.material(0x2a2924, { metalness: 0.5 }))
      band.position.y = yy
      g.add(band)
    }
    this.scene.add(g)
    this.addCollider(x, z, 0.45, 0.45, y, y + 1.15, 'barrel', id)
    this.registerDestructible(id, g, x, z, y, 0.45, 0.45, 1.15, 18, true, 'FUEL BARREL')
  }

  makeCrate (x, z, id) {
    const y = this.height(x, z)
    const g = new THREE.Group()
    g.position.set(x, y, z)
    g.rotation.y = this.rand() * 0.4
    const crate = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.9, 1.1), this.material(0x6b563a, { roughness: 1 }))
    crate.position.y = 0.45
    crate.castShadow = this.quality.shadows
    g.add(crate)
    const slatMat = this.material(0x493c2a)
    for (const s of [-1, 1]) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.13, 0.08), slatMat)
      slat.position.set(0, 0.45, s * 0.56)
      g.add(slat)
    }
    this.scene.add(g)
    this.addCollider(x, z, 0.58, 0.58, y, y + 0.92, 'crate', id)
    this.registerDestructible(id, g, x, z, y, 0.58, 0.58, 0.92, 28, false, 'SUPPLY CRATE')
  }

  makeSandbagWall (x, z, length) {
    const mat = this.material(0x7b7158, { roughness: 1 })
    for (let row = 0; row < 3; row++) {
      for (let i = 0; i < length; i++) {
        const bx = x + (i - (length - 1) / 2) * 0.9 + (row % 2) * 0.28
        const bz = z
        const y = this.height(bx, bz)
        const bag = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.36, 0.62), mat)
        bag.position.set(bx, y + 0.18 + row * 0.35, bz)
        bag.rotation.y = (Math.random() - 0.5) * 0.12
        bag.castShadow = this.quality.shadows
        this.scene.add(bag)
      }
    }
    this.addCollider(x, z, length * 0.47, 0.35, this.height(x, z), this.height(x, z) + 1.05, 'sandbags')
  }

  addCollider (x, z, hx, hz, minY, maxY, type = 'world', destructibleId = null) {
    const c = {
      minX: x - hx, maxX: x + hx,
      minZ: z - hz, maxZ: z + hz,
      minY, maxY, type, destructibleId
    }
    this.colliders.push(c)
    return c
  }

  registerDestructible (id, group, x, z, y, hx, hz, h, health, explosive, label) {
    const item = { id, group, x, z, y, hx, hz, h, health, maxHealth: health, explosive, label, alive: true }
    this.destructibles.set(id, item)
    return item
  }

  damageDestructible (id, amount) {
    const d = this.destructibles.get(id)
    if (!d || !d.alive) return null
    d.health -= amount
    if (d.health <= 0) {
      d.alive = false
      d.group.visible = false
      for (const c of this.colliders) if (c.destructibleId === id) c.disabled = true
      return { destroyed: true, item: d, point: new THREE.Vector3(d.x, d.y + d.h * 0.55, d.z) }
    }
    return { destroyed: false, item: d, point: new THREE.Vector3(d.x, d.y + d.h * 0.55, d.z) }
  }

  buildWeather () {
    this.weatherGroup = new THREE.Group()
    this.scene.add(this.weatherGroup)
    if (this.weather.rain) {
      const count = this.qualityKey === 'low' ? 430 : 820
      const positions = new Float32Array(count * 6)
      this.rainDrops = []
      for (let i = 0; i < count; i++) {
        this.rainDrops.push({
          x: (this.rand() - 0.5) * 84, y: this.rand() * 40, z: (this.rand() - 0.5) * 84,
          speed: 25 + this.rand() * 18
        })
      }
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
      const mat = new THREE.LineBasicMaterial({ color: 0xa9c1cf, transparent: true, opacity: 0.3, depthWrite: false })
      this.rain = new THREE.LineSegments(geo, mat)
      this.rain.frustumCulled = false
      this.weatherGroup.add(this.rain)
    }
    if (this.weather.snow) {
      const count = this.qualityKey === 'low' ? 550 : 1100
      const positions = new Float32Array(count * 3)
      this.snowDrops = []
      for (let i = 0; i < count; i++) {
        this.snowDrops.push({
          x: (this.rand() - 0.5) * 82, y: this.rand() * 38, z: (this.rand() - 0.5) * 82,
          speed: 1.3 + this.rand() * 2.5, phase: this.rand() * Math.PI * 2
        })
      }
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
      const mat = new THREE.PointsMaterial({ color: 0xe7edf2, size: 0.16, map: makeSphereTexture(), transparent: true, opacity: 0.78, depthWrite: false, blending: THREE.NormalBlending, sizeAttenuation: true })
      this.snow = new THREE.Points(geo, mat)
      this.snow.frustumCulled = false
      this.weatherGroup.add(this.snow)
    }
  }

  updateWeather (dt, camera, timeScale = 1) {
    const t = dt * timeScale
    const cx = camera.position.x
    const cy = camera.position.y
    const cz = camera.position.z
    const windX = this.wind.x
    const windZ = this.wind.z
    if (this.rain) {
      const attr = this.rain.geometry.attributes.position
      const arr = attr.array
      for (let i = 0; i < this.rainDrops.length; i++) {
        const d = this.rainDrops[i]
        d.y -= d.speed * t
        d.x += windX * t * 0.65
        d.z += windZ * t * 0.65
        if (d.y < -8) d.y += 46
        if (d.x > 44) d.x -= 88
        if (d.x < -44) d.x += 88
        if (d.z > 44) d.z -= 88
        if (d.z < -44) d.z += 88
        const i6 = i * 6
        arr[i6] = cx + d.x
        arr[i6 + 1] = cy + d.y - 1.1
        arr[i6 + 2] = cz + d.z
        arr[i6 + 3] = cx + d.x - windX * 0.012
        arr[i6 + 4] = cy + d.y
        arr[i6 + 5] = cz + d.z - windZ * 0.012
      }
      attr.needsUpdate = true
    }
    if (this.snow) {
      const attr = this.snow.geometry.attributes.position
      const arr = attr.array
      for (let i = 0; i < this.snowDrops.length; i++) {
        const d = this.snowDrops[i]
        d.y -= d.speed * t
        d.phase += t * 1.4
        d.x += (windX * 0.4 + Math.sin(d.phase) * 0.35) * t
        d.z += (windZ * 0.4 + Math.cos(d.phase * 0.8) * 0.25) * t
        if (d.y < -4) d.y += 38
        if (d.x > 42) d.x -= 84
        if (d.x < -42) d.x += 84
        if (d.z > 42) d.z -= 84
        if (d.z < -42) d.z += 84
        const i3 = i * 3
        arr[i3] = cx + d.x
        arr[i3 + 1] = cy + d.y
        arr[i3 + 2] = cz + d.z
      }
      attr.needsUpdate = true
    }
  }

  update (dt, camera, playerPos, timeScale = 1) {
    this.time += dt
    this.skyUniforms.time.value = this.time
    this.flash = Math.max(0, this.flash - dt * 5)
    const lights = this.updateLighting(dt)
    this.updateWeather(dt, camera, timeScale)
    for (const fn of this.updatables) fn(dt * timeScale, this.time)
    if (this.weather.rain) {
      this.lightningTimer -= dt
      if (this.lightningTimer <= 0) {
        this.lightningTimer = 9 + this.rand() * 11
        this.flash = 1
        this.onLightning?.(0.4 + this.rand() * 1.2)
      }
    }
    this.shadowTimer -= dt
    if (this.shadowTimer <= 0 && playerPos) {
      this.shadowTimer = 0.15
      const dir = lights.night > 0.55 ? lights.moonDirection : lights.sunDirection
      this.sun.position.copy(playerPos).addScaledVector(dir, 170)
      this.sun.target.position.copy(playerPos)
      this.sun.target.updateMatrixWorld()
    }
  }

  resolveCollision (pos, radius = 0.42) {
    let px = pos.x
    let pz = pos.z
    px = clamp(px, -332, 332)
    pz = clamp(pz, -332, 332)
    const y = pos.y
    for (const c of this.colliders) {
      if (c.disabled) continue
      if (y + 1.5 < c.minY || y + 0.1 > c.maxY) continue
      if (px > c.minX - radius && px < c.maxX + radius && pz > c.minZ - radius && pz < c.maxZ + radius) {
        const left = Math.abs(px - (c.minX - radius))
        const right = Math.abs((c.maxX + radius) - px)
        const near = Math.abs(pz - (c.minZ - radius))
        const far = Math.abs((c.maxZ + radius) - pz)
        const m = Math.min(left, right, near, far)
        if (m === left) px = c.minX - radius
        else if (m === right) px = c.maxX + radius
        else if (m === near) pz = c.minZ - radius
        else pz = c.maxZ + radius
      }
    }
    pos.x = px
    pos.z = pz
  }

  raySegment (from, to) {
    let closestT = 1
    let hit = null
    const dx = to.x - from.x
    const dy = to.y - from.y
    const dz = to.z - from.z
    const len = Math.hypot(dx, dy, dz)
    if (len < 0.0001) return null

    const steps = Math.max(3, Math.ceil(len / 12))
    for (let i = 1; i <= steps; i++) {
      const t = i / steps
      const x = from.x + dx * t
      const z = from.z + dz * t
      const y = from.y + dy * t
      if (y <= this.height(x, z)) {
        let lo = (i - 1) / steps
        let hi = t
        for (let k = 0; k < 7; k++) {
          const mid = (lo + hi) * 0.5
          const my = from.y + dy * mid
          if (my <= this.height(from.x + dx * mid, from.z + dz * mid)) hi = mid
          else lo = mid
        }
        const hx = from.x + dx * hi
        const hz = from.z + dz * hi
        const hy = this.height(hx, hz)
        const e = 0.5
        const nx = this.height(hx - e, hz) - this.height(hx + e, hz)
        const nz = this.height(hx, hz - e) - this.height(hx, hz + e)
        closestT = hi
        hit = {
          point: new THREE.Vector3(hx, hy + 0.02, hz),
          normal: new THREE.Vector3(nx, 2 * e, nz).normalize(),
          type: 'terrain',
          t: hi
        }
        break
      }
    }

    for (const c of this.colliders) {
      if (c.disabled) continue
      const r = this.rayBox(from, to, c)
      if (r && r.t < closestT) {
        closestT = r.t
        hit = { point: r.point, normal: r.normal, type: c.type, destructibleId: c.destructibleId, collider: c, t: r.t }
      }
    }
    return hit
  }

  rayBox (from, to, c) {
    const dx = to.x - from.x
    const dy = to.y - from.y
    const dz = to.z - from.z
    let tmin = 0
    let tmax = 1
    let nx = 0, ny = 0, nz = 0
    for (const axis of ['x', 'y', 'z']) {
      const d = axis === 'x' ? dx : axis === 'y' ? dy : dz
      const o = from[axis]
      const mn = c['min' + axis.toUpperCase()]
      const mx = c['max' + axis.toUpperCase()]
      if (Math.abs(d) < 0.000001) {
        if (o < mn || o > mx) return null
      } else {
        let t1 = (mn - o) / d
        let t2 = (mx - o) / d
        let sign = -1
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; sign = 1 }
        if (t1 > tmin) {
          tmin = t1
          nx = axis === 'x' ? sign : 0
          ny = axis === 'y' ? sign : 0
          nz = axis === 'z' ? sign : 0
        }
        if (t2 < tmax) tmax = t2
        if (tmin > tmax) return null
      }
    }
    if (tmin < 0 || tmin > 1) return null
    return {
      t: tmin,
      point: new THREE.Vector3(from.x + dx * tmin, from.y + dy * tmin, from.z + dz * tmin),
      normal: new THREE.Vector3(nx, ny, nz)
    }
  }

  hasLineOfSight (from, to) {
    const hit = this.raySegment(from, to)
    if (!hit) return true
    const dist = from.distanceTo(to)
    return hit.t * dist > dist - 0.55
  }

  buildEnemySpawns () {
    const village = [
      [6, -86], [15, -103], [-17, -84], [-25, -111], [24, -118], [38, -78], [-38, -103], [5, -132]
    ]
    const base = [
      [92, -126], [110, -140], [142, -137], [151, -174], [116, -183], [84, -162], [178, -158], [184, -125], [132, -201]
    ]
    if (this.mission.id === 'silent-dawn') {
      this.enemySpawns = [
        { tag: 'hvt', role: 'officer', name: 'MAJOR VOLKOV', x: 7, z: -92, route: [[-7, -83], [14, -87], [18, -105], [-9, -111]], speed: 1.15, health: 125, accuracy: 0.32, weapon: 'rifle' },
        { tag: 'g1', role: 'grunt', name: 'VILLAGE PATROL', x: -26, z: -80, route: [[-29, -80], [-37, -96], [-24, -116], [-11, -98]], speed: 1.35, health: 100, accuracy: 0.28 },
        { tag: 'g2', role: 'grunt', name: 'VILLAGE PATROL', x: 21, z: -84, route: [[-2, -76], [25, -82], [31, -107], [8, -112]], speed: 1.25, health: 100, accuracy: 0.27 },
        { tag: 'g3', role: 'grunt', name: 'CHAPEL SENTRY', x: 38, z: -78, route: [[31, -72], [41, -68], [42, -52]], speed: 1.05, health: 100, accuracy: 0.3 },
        { tag: 'g4', role: 'grunt', name: 'ROAD CHECKPOINT', x: 5, z: -139, route: [[-1, -132], [11, -143], [18, -131]], speed: 1.2, health: 100, accuracy: 0.28 },
        { tag: 'g5', role: 'grunt', name: 'ANNEX PATROL', x: 89, z: -130, route: [[82, -126], [104, -131], [112, -146], [91, -152]], speed: 1.35, health: 100, accuracy: 0.3 },
        { tag: 'g6', role: 'grunt', name: 'ANNEX PATROL', x: 155, z: -148, route: [[147, -143], [169, -139], [178, -158], [155, -173]], speed: 1.3, health: 100, accuracy: 0.3 },
        { tag: 'g7', role: 'grunt', name: 'FUEL DEPOT GUARD', x: 116, z: -182, route: [[107, -184], [127, -183], [137, -193]], speed: 1.0, health: 100, accuracy: 0.27 },
        { tag: 'sniper-north', role: 'sniper', name: 'NORTH WATCH', x: 77, z: -203, station: true, tower: true, health: 100, accuracy: 0.48, weapon: 'sniper' },
        { tag: 'sniper-east', role: 'sniper', name: 'EAST WATCH', x: 181, z: -190, station: true, tower: true, health: 100, accuracy: 0.46, weapon: 'sniper' },
        { tag: 'g8', role: 'grunt', name: 'GATE GUARD', x: 129, z: -114, route: [[124, -113], [135, -114], [138, -125]], speed: 1.1, health: 100, accuracy: 0.32 },
        { tag: 'g9', role: 'grunt', name: 'VILLAGE WATCH', x: -39, z: -107, route: [[-42, -104], [-52, -116], [-38, -130]], speed: 1.2, health: 100, accuracy: 0.28 },
        { tag: 'g10', role: 'grunt', name: 'MARKET GUARD', x: 8, z: -76, route: [[0, -72], [17, -78], [14, -94]], speed: 1.15, health: 100, accuracy: 0.3 }
      ]
    } else if (this.mission.id === 'cold-front') {
      this.enemySpawns = [
        { tag: 'sniper-north', role: 'sniper', name: 'NORTH OBSERVATION', x: 77, z: -203, station: true, tower: true, health: 110, accuracy: 0.55, weapon: 'sniper' },
        { tag: 'sniper-west', role: 'sniper', name: 'WEST OBSERVATION', x: 80, z: -126, station: true, tower: true, health: 110, accuracy: 0.55, weapon: 'sniper' },
        { tag: 'e1', role: 'officer', name: 'RADAR CONTROL', x: 132, z: -166, route: [[120, -162], [141, -160], [151, -170], [133, -180]], speed: 1.1, health: 120, accuracy: 0.4 },
        { tag: 'e2', role: 'grunt', name: 'ANNEX PATROL', x: 96, z: -128, route: [[90, -126], [113, -130], [119, -146], [98, -150]], speed: 1.3, health: 100, accuracy: 0.34 },
        { tag: 'e3', role: 'grunt', name: 'ANNEX PATROL', x: 157, z: -148, route: [[147, -138], [169, -137], [182, -158], [157, -174]], speed: 1.25, health: 100, accuracy: 0.34 },
        { tag: 'e4', role: 'grunt', name: 'EAST GATE', x: 183, z: -123, route: [[178, -120], [190, -132], [178, -145]], speed: 1.2, health: 100, accuracy: 0.32 },
        { tag: 'e5', role: 'grunt', name: 'HANGAR GUARD', x: 152, z: -194, route: [[141, -191], [163, -185], [173, -200]], speed: 1.2, health: 100, accuracy: 0.33 },
        { tag: 'e6', role: 'grunt', name: 'BARRACKS PATROL', x: 103, z: -193, route: [[91, -190], [112, -190], [122, -205], [97, -208]], speed: 1.25, health: 100, accuracy: 0.33 },
        { tag: 'e7', role: 'grunt', name: 'FUEL DEPOT GUARD', x: 111, z: -167, route: [[101, -160], [119, -162], [122, -178]], speed: 1.15, health: 100, accuracy: 0.32 },
        { tag: 'e8', role: 'grunt', name: 'SOUTH GATE', x: 129, z: -114, route: [[123, -112], [136, -115], [140, -128]], speed: 1.15, health: 100, accuracy: 0.34 },
        { tag: 'e9', role: 'grunt', name: 'WAREHOUSE GUARD', x: 91, z: -143, route: [[84, -139], [103, -138], [108, -151]], speed: 1.2, health: 100, accuracy: 0.32 },
        { tag: 'e10', role: 'grunt', name: 'BRIDGE PATROL', x: 67, z: -103, route: [[55, -101], [78, -107], [91, -118]], speed: 1.35, health: 100, accuracy: 0.3 },
        { tag: 'e11', role: 'grunt', name: 'WEST WIRE', x: 62, z: -156, route: [[58, -151], [67, -173], [79, -185]], speed: 1.3, health: 100, accuracy: 0.3 },
        { tag: 'e12', role: 'grunt', name: 'EAST WIRE', x: 190, z: -176, route: [[185, -168], [198, -184], [183, -203]], speed: 1.3, health: 100, accuracy: 0.3 },
        { tag: 'e13', role: 'grunt', name: 'RADAR SENTRY', x: 147, z: -146, route: [[143, -142], [154, -149], [155, -164]], speed: 1.05, health: 100, accuracy: 0.34 },
        { tag: 'e14', role: 'grunt', name: 'MOTOR POOL', x: 173, z: -171, route: [[163, -168], [181, -166], [188, -181]], speed: 1.2, health: 100, accuracy: 0.32 }
      ]
    } else {
      this.enemySpawns = [
        { tag: 'b1', role: 'officer', name: 'FORWARD COMMANDER', x: 138, z: -140, route: [[124, -136], [147, -134], [158, -151], [137, -161]], speed: 1.35, health: 130, accuracy: 0.42 },
        { tag: 'b2', role: 'grunt', name: 'ASSAULT TEAM', x: 111, z: -126, route: [[98, -122], [120, -123], [124, -140], [103, -143]], speed: 1.45, health: 100, accuracy: 0.38 },
        { tag: 'b3', role: 'grunt', name: 'ASSAULT TEAM', x: 170, z: -125, route: [[158, -120], [184, -123], [188, -142], [167, -147]], speed: 1.4, health: 100, accuracy: 0.38 },
        { tag: 'b4', role: 'grunt', name: 'ASSAULT TEAM', x: 93, z: -169, route: [[84, -163], [104, -162], [111, -178], [89, -182]], speed: 1.4, health: 100, accuracy: 0.38 },
        { tag: 'b5', role: 'grunt', name: 'ASSAULT TEAM', x: 154, z: -182, route: [[142, -178], [166, -174], [179, -190], [154, -198]], speed: 1.4, health: 100, accuracy: 0.38 },
        { tag: 'b6', role: 'grunt', name: 'ASSAULT TEAM', x: 190, z: -164, route: [[183, -157], [199, -164], [196, -181], [181, -183]], speed: 1.35, health: 100, accuracy: 0.36 },
        { tag: 'b7', role: 'grunt', name: 'ASSAULT TEAM', x: 68, z: -158, route: [[58, -151], [77, -155], [80, -171], [62, -174]], speed: 1.35, health: 100, accuracy: 0.36 },
        { tag: 'b8', role: 'sniper', name: 'ROOFTOP OVERWATCH', x: 181, z: -190, station: true, tower: true, health: 110, accuracy: 0.58, weapon: 'sniper' },
        { tag: 'b9', role: 'sniper', name: 'ROOFTOP OVERWATCH', x: 77, z: -203, station: true, tower: true, health: 110, accuracy: 0.58, weapon: 'sniper' },
        { tag: 'b10', role: 'grunt', name: 'VILLAGE REAR GUARD', x: 3, z: -126, route: [[-7, -124], [14, -125], [16, -141], [-3, -143]], speed: 1.3, health: 100, accuracy: 0.32 },
        { tag: 'b11', role: 'grunt', name: 'VILLAGE REAR GUARD', x: 28, z: -108, route: [[18, -103], [37, -106], [42, -120], [22, -124]], speed: 1.3, health: 100, accuracy: 0.32 },
        { tag: 'b12', role: 'grunt', name: 'ROAD PATROL', x: 62, z: -104, route: [[49, -101], [72, -105], [84, -118], [65, -126]], speed: 1.35, health: 100, accuracy: 0.33 },
        { tag: 'b13', role: 'grunt', name: 'ROAD PATROL', x: 116, z: -113, route: [[105, -110], [128, -112], [140, -124], [120, -132]], speed: 1.35, health: 100, accuracy: 0.33 },
        { tag: 'b14', role: 'grunt', name: 'WEST PERIMETER', x: 55, z: -137, route: [[50, -132], [63, -141], [58, -160]], speed: 1.25, health: 100, accuracy: 0.32 },
        { tag: 'b15', role: 'grunt', name: 'EAST PERIMETER', x: 192, z: -145, route: [[185, -140], [200, -149], [193, -163]], speed: 1.25, health: 100, accuracy: 0.32 },
        { tag: 'b16', role: 'grunt', name: 'MOTOR POOL', x: 174, z: -173, route: [[163, -170], [183, -168], [188, -181], [168, -185]], speed: 1.2, health: 100, accuracy: 0.34 },
        { tag: 'b17', role: 'grunt', name: 'MOTOR POOL', x: 106, z: -180, route: [[97, -177], [116, -176], [121, -190], [101, -194]], speed: 1.2, health: 100, accuracy: 0.34 },
        { tag: 'b18', role: 'grunt', name: 'SOUTH WIRE', x: 124, z: -113, route: [[113, -110], [136, -112], [143, -125]], speed: 1.3, health: 100, accuracy: 0.33 },
        { tag: 'b19', role: 'grunt', name: 'HANGAR WATCH', x: 142, z: -193, route: [[131, -190], [152, -187], [159, -202]], speed: 1.2, health: 100, accuracy: 0.32 }
      ]
    }
    for (const s of this.enemySpawns) {
      if (s.tower) {
        const tower = (this.towerData || []).reduce((best, t) => {
          const d = dist2(t.x, t.z, s.x, s.z)
          return d < best.d ? { t, d } : best
        }, { t: null, d: 1e9 }).t
        s.y = tower ? tower.y : this.height(s.x, s.z) + 7.5
      }
    }
  }

  getDestructibleTarget (id) {
    const d = this.destructibles.get(id)
    if (!d) return null
    return new THREE.Vector3(d.x, d.y + d.h + 1.7, d.z)
  }

  dispose () {
    this.scene.traverse(obj => {
      if (obj.geometry) obj.geometry.dispose()
      if (obj.material) {
        if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose())
        else obj.material.dispose()
      }
    })
    this.scene.clear()
  }
}
