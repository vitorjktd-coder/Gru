import * as THREE from '../vendor/three/three.module.min.js'
import {
  MISSIONS, WEATHERS, RIFLES, SCOPES, SKINS, QUALITY,
  rankForXp, nextRankXp, RANK_XP, RANKS, loadProfile, saveProfile, defaultProfile,
  getRifle, getScope, getSkin, isUnlocked
} from './config.js'
import { AudioEngine } from './audio.js'
import { World } from './world.js'
import { Enemy } from './enemy.js'
import { Effects } from './particles.js'

const $ = id => document.getElementById(id)
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const lerp = (a, b, t) => a + (b - a) * t
const normAngle = a => {
  let x = a % (Math.PI * 2)
  if (x < 0) x += Math.PI * 2
  return x
}
const fmtTime = s => {
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
}
const bearingDeg = (dx, dz) => (Math.atan2(dx, -dz) * 180 / Math.PI + 360) % 360

function segmentSphere (p1, p2, center, radius) {
  const dx = p2.x - p1.x
  const dy = p2.y - p1.y
  const dz = p2.z - p1.z
  const fx = center.x - p1.x
  const fy = center.y - p1.y
  const fz = center.z - p1.z
  const ll = dx * dx + dy * dy + dz * dz
  let t = 0
  if (ll > 0) t = clamp((fx * dx + fy * dy + fz * dz) / ll, 0, 1)
  const cx = p1.x + dx * t
  const cy = p1.y + dy * t
  const cz = p1.z + dz * t
  const ex = center.x - cx
  const ey = center.y - cy
  const ez = center.z - cz
  if (ex * ex + ey * ey + ez * ez <= radius * radius) return { t, point: new THREE.Vector3(cx, cy, cz) }
  return null
}

function makeMarkerTexture (kind, label) {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const ctx = c.getContext('2d')
  const colors = { eliminate: '#ff6350', destroy: '#ffa24d', reach: '#e6a847', interact: '#8fd2a8', exfil: '#80c79b', survive: '#e6a847' }
  const color = colors[kind] || '#e6a847'
  ctx.clearRect(0, 0, 128, 128)
  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.lineWidth = 2.2
  ctx.shadowColor = color
  ctx.shadowBlur = 8
  ctx.beginPath()
  ctx.moveTo(64, 16)
  ctx.lineTo(86, 38)
  ctx.lineTo(64, 60)
  ctx.lineTo(42, 38)
  ctx.closePath()
  ctx.stroke()
  ctx.shadowBlur = 0
  ctx.globalAlpha = 0.55
  ctx.beginPath()
  ctx.arc(64, 42, 26, 0, Math.PI * 2)
  ctx.stroke()
  ctx.globalAlpha = 1
  ctx.beginPath()
  ctx.arc(64, 42, 3.2, 0, Math.PI * 2)
  ctx.fill()
  ctx.font = 'bold 15px monospace'
  ctx.textAlign = 'center'
  ctx.fillText(label || 'OBJ', 64, 88)
  ctx.globalAlpha = 0.72
  ctx.font = '9px monospace'
  ctx.fillText('◈', 64, 105)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function makeMapCanvasTexture (mission) {
  const c = document.createElement('canvas')
  c.width = 420
  c.height = 200
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#0a1210'
  ctx.fillRect(0, 0, 420, 200)
  const g = ctx.createRadialGradient(210, 100, 10, 210, 100, 240)
  g.addColorStop(0, 'rgba(38,68,54,.35)')
  g.addColorStop(1, 'rgba(4,8,7,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 420, 200)
  ctx.strokeStyle = 'rgba(106,145,123,.16)'
  ctx.lineWidth = 1
  for (let i = 0; i < 9; i++) {
    ctx.beginPath()
    const r = 20 + i * 20
    ctx.ellipse(205, 108, r * 1.6, r * 0.72, -0.2, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.setLineDash([3, 7])
  ctx.strokeStyle = 'rgba(171,193,173,.35)'
  ctx.beginPath()
  ctx.moveTo(205, 190)
  ctx.lineTo(205, 118)
  ctx.lineTo(260, 100)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.fillStyle = 'rgba(177,154,111,.5)'
  for (let i = 0; i < 14; i++) {
    const x = 190 + (i % 7) * 5 + (i > 6 ? 6 : 0)
    const y = 89 + Math.floor(i / 7) * 5
    ctx.fillRect(x, y, 3, 3)
  }
  ctx.fillStyle = 'rgba(143,174,149,.5)'
  for (let i = 0; i < 12; i++) {
    const x = 268 + (i % 6) * 6
    const y = 105 + Math.floor(i / 6) * 7
    ctx.fillRect(x, y, 4, 4)
  }
  ctx.strokeStyle = '#d7a14b'
  ctx.lineWidth = 1.4
  const mx = 205
  const my = 86
  ctx.beginPath()
  ctx.arc(mx, my, 9, 0, Math.PI * 2)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(mx - 14, my); ctx.lineTo(mx - 3, my)
  ctx.moveTo(mx + 3, my); ctx.lineTo(mx + 14, my)
  ctx.moveTo(mx, my - 14); ctx.lineTo(mx, my - 3)
  ctx.moveTo(mx, my + 3); ctx.lineTo(mx, my + 14)
  ctx.stroke()
  ctx.strokeStyle = 'rgba(230,168,71,.55)'
  ctx.beginPath()
  ctx.moveTo(205, 188)
  ctx.lineTo(205, 122)
  ctx.stroke()
  ctx.fillStyle = 'rgba(229,206,163,.72)'
  ctx.font = '8px monospace'
  ctx.fillText('VILLAGE', 194, 78)
  ctx.fillText('ANNEX 9', 259, 96)
  ctx.fillText('OVERWATCH', 164, 152)
  ctx.fillStyle = 'rgba(148,170,152,.5)'
  ctx.fillText('46°21 N', 12, 185)
  ctx.fillText('13°42 E', 354, 185)
  ctx.fillStyle = 'rgba(230,168,71,.62)'
  ctx.fillText(mission.name, 12, 22)
  return c.toDataURL('image/png')
}

class Ghostline {
  constructor () {
    this.isTouch = (navigator.maxTouchPoints > 0) || window.matchMedia('(pointer: coarse)').matches
    const hadProfile = !!localStorage.getItem('ghostline.profile.v1')
    this.profile = loadProfile()
    if (!hadProfile && this.isTouch) this.profile.settings.quality = 'medium'
    if (this.isTouch) document.body.classList.add('touch')
    this.qualityKey = this.profile.settings.quality || 'high'
    this.quality = QUALITY[this.qualityKey] || QUALITY.high
    this.state = 'loading'
    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.02, 1350)
    this.camera.rotation.order = 'YXZ'
    this.scene.add(this.camera)
    this.canvas = $('game-canvas')
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: this.quality.antialias, powerPreference: 'high-performance', stencil: false })
    this.renderer.setSize(window.innerWidth, window.innerHeight, false)
    this.renderer.setPixelRatio(this.pixelRatio())
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.02
    this.renderer.shadowMap.enabled = this.quality.shadows
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.clock = new THREE.Clock()
    this.audio = new AudioEngine()
    this.audio.volume = this.profile.settings.volume
    this.enemies = []
    this.bullets = []
    this.objectives = []
    this.world = null
    this.effects = null
    this.viewModel = null
    this.selectedMissionIndex = clamp(this.profile.lastMission || 0, 0, MISSIONS.length - 1)
    this.currentView = 'menu'
    this.missionElapsed = 0
    this.menuTime = 0
    this.animateTime = 0
    this.input = {
      keys: new Set(),
      joystick: { x: 0, y: 0, active: false },
      lookId: null,
      lastLookX: 0,
      lastLookY: 0,
      dragging: false
    }
    this.aiming = false
    this.mobileSteady = false
    this.reloading = false
    this.reloadTimer = 0
    this.reloadStage = 0
    this.boltTimer = 0
    this.interactHolding = false
    this.scopeZoom = 6
    this.zeroDistance = 250
    this.currentRange = null
    this.killcam = null
    this.screenFlash = 0
    this.damageFlash = 0
    this.hudAccum = 0
    this.mapAccum = 0
    this.fpsAccum = 0
    this.fpsFrames = 0
    this.fps = 60
    this.lowFpsTime = 0
    this.adaptiveRatio = 1
    this.time = 0
    this.menuClockAccum = 0
    this.notifications = []
    this.bindUI()
    this.bindInput()
    this.onResize()
    window.addEventListener('resize', () => this.onResize())
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'playing') this.pauseGame()
    })
    requestAnimationFrame(() => this.boot())
    this.animate = this.animate.bind(this)
    requestAnimationFrame(this.animate)
  }

  pixelRatio () {
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    return clamp(this.quality.pixelRatio * dpr * this.adaptiveRatio, 0.55, 2.2)
  }

  boot () {
    try {
      const status = $('load-status')
      const fill = $('load-fill')
      fill.style.width = '26%'
      status.textContent = 'TRIANGULATING TERRAIN'
      this.buildMission(this.selectedMissionIndex, { preview: true })
      fill.style.width = '72%'
      status.textContent = 'CALIBRATING BALLISTIC SOLVER'
      this.updateMenu()
      setTimeout(() => {
        fill.style.width = '100%'
        status.textContent = 'OPTICS ONLINE'
        setTimeout(() => {
          $('loading').classList.add('fade')
          setTimeout(() => {
            $('loading').classList.add('hidden')
            $('main-menu').classList.remove('hidden')
            this.state = 'menu'
            window.__ghostlineReady = true
          }, 480)
        }, 220)
      }, 180)
    } catch (error) {
      console.error(error)
      $('load-status').textContent = 'SYSTEM FAULT — ' + error.message
    }
  }

  buildMission (index, { preview = true } = {}) {
    this.selectedMissionIndex = clamp(index, 0, MISSIONS.length - 1)
    this.profile.lastMission = this.selectedMissionIndex
    saveProfile(this.profile)
    this.disposeViewModel()
    if (this.world) {
      this.world.dispose()
      this.world = null
    } else if (this.scene) {
      this.scene.clear()
    }
    this.effects = null
    this.enemies = []
    this.bullets = []
    this.objectives = []
    this.killcam = null
    this.scene = new THREE.Scene()
    this.scene.add(this.camera)
    const mission = MISSIONS[this.selectedMissionIndex]
    this.mission = mission
    this.world = new World(this.scene, this.renderer, mission, this.qualityKey, delay => {
      this.screenFlash = Math.max(this.screenFlash, 0.75)
      this.audio.thunder(delay)
    })
    this.renderer.shadowMap.enabled = this.quality.shadows
    this.effects = new Effects(this.scene, this.quality.particles)
    this.rifle = getRifle(this.profile.equipped.rifle)
    this.scope = getScope(this.profile.equipped.scope)
    this.skin = getSkin(this.profile.equipped.skin)
    this.scopeZoom = clamp((this.scope.minZoom + this.scope.maxZoom) / 2, this.scope.minZoom, this.scope.maxZoom)
    this.createEnemies()
    this.setupObjectives()
    this.buildViewModel()
    this.resetPlayer()
    this.drawMenuMap()
    if (preview) this.startMenuCamera()
    document.body.classList.remove('killcam')
    $('scope-overlay').classList.add('hidden')
    $('killcam-caption').classList.add('hidden')
    $('interaction-prompt').classList.add('hidden')
    $('interact-fill').style.width = '0%'
    $('letterbox').style.opacity = ''
    this.hudDirty = true
  }

  startMenuCamera () {
    this.currentView = 'menu'
    this.camera.fov = 53
    this.camera.updateProjectionMatrix()
    this.menuTime = 0
    this.camera.position.set(34, 15, 48)
    this.camera.lookAt(0, 5, -95)
    $('hud').classList.add('hidden')
    $('desktop-hint').style.display = ''
  }

  createEnemies () {
    for (const spawn of this.world.enemySpawns) {
      this.enemies.push(new Enemy(this.scene, this.world, spawn))
    }
  }

  setupObjectives () {
    this.objectives = this.mission.objectives.map(o => ({
      ...o,
      status: (o.requires && o.requires.length) ? 'locked' : 'active',
      progress: 0
    }))
    this.markers = new Map()
    for (const obj of this.objectives) {
      if (obj.type === 'eliminate_count' || obj.type === 'survive') continue
      const label = obj.type === 'eliminate' ? 'HVT' : obj.type === 'destroy' ? 'TGT' : obj.type === 'exfil' ? 'LZ' : obj.type === 'interact' ? 'INTEL' : 'OBJ'
      const tex = makeMarkerTexture(obj.type, label)
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: true, depthWrite: false, color: 0xffffff })
      const sprite = new THREE.Sprite(mat)
      sprite.scale.set(4.8, 4.8, 1)
      sprite.renderOrder = 15
      sprite.visible = false
      this.scene.add(sprite)
      this.markers.set(obj.id, sprite)
    }
    this.missionStats = {
      kills: 0,
      headshots: 0,
      shots: 0,
      hits: 0,
      longest: 0,
      xp: 0,
      alerts: 0,
      lastAlert: -20,
      start: 0,
      time: 0,
      destroyed: 0,
      intel: 0
    }
    this.alerted = false
    this.pendingMissionComplete = false
    this.missionCompleteTimer = 0
    this.hudDirty = true
  }

  resetPlayer () {
    const [sx, sz] = this.mission.spawn.pos
    const gy = this.world.height(sx, sz)
    this.player = {
      position: new THREE.Vector3(sx, gy, sz),
      head: new THREE.Vector3(sx, gy + 1.72, sz),
      yaw: this.mission.spawn.yaw,
      pitch: -0.025,
      health: 100,
      stamina: 100,
      crouched: false,
      sprinting: false,
      moving: false,
      eyeHeight: 1.72,
      damageTimer: 99,
      bobPhase: 0
    }
    this.ammo = this.rifle.magazine
    this.reloading = false
    this.reloadTimer = 0
    this.boltTimer = 0
    this.aiming = false
    this.mobileSteady = false
    this.recoilPitch = 0
    this.recoilVel = 0
    this.cameraShake = 0
    this.shakeX = 0
    this.shakeY = 0
    this.swayX = 0
    this.swayY = 0
    this.camera.fov = 64
    this.camera.updateProjectionMatrix()
    this.camera.position.copy(this.player.head)
    this.camera.rotation.set(this.player.pitch, this.player.yaw, 0)
    this.camera.getWorldDirection(new THREE.Vector3())
    this.player.head.copy(this.camera.position)
    this.currentRange = null
    this.damageFlash = 0
    this.killcam = null
    this.missionElapsed = 0
    this.alerted = false
    this.interactHolding = false
    this.missionStats.start = 0
    this.missionStats.time = 0
    if (this.viewModel) this.viewModel.visible = !this.aiming
    document.body.classList.remove('killcam')
    $('scope-overlay').classList.add('hidden')
    $('killcam-caption').classList.add('hidden')
    $('interaction-prompt').classList.add('hidden')
    $('interact-fill').style.width = '0%'
    $('hud').classList.remove('aiming')
    $('hud').classList.remove('cine')
    this.updateAmmoHud()
    this.updateObjectiveHud()
    this.hudDirty = true
  }

  drawMenuMap () {
    const c = $('menu-map')
    if (!c) return
    const ctx = c.getContext('2d')
    const tex = makeMapCanvasTexture(this.mission)
    const img = new Image()
    img.onload = () => {
      ctx.clearRect(0, 0, c.width, c.height)
      ctx.drawImage(img, 0, 0, c.width, c.height)
    }
    img.src = tex
  }

  updateMenu () {
    const mission = MISSIONS[this.selectedMissionIndex]
    this.mission = mission
    this.profile.lastMission = this.selectedMissionIndex
    const rank = rankForXp(this.profile.xp)
    const next = nextRankXp(this.profile.xp)
    const floor = [0, ...RANK_XP.slice(1)][rank]
    const span = Math.max(1, next - floor)
    const pct = this.profile.xp >= RANK_XP[RANK_XP.length - 1] ? 100 : clamp(((this.profile.xp - floor) / span) * 100, 0, 100)
    $('menu-rank').textContent = RANKS[rank]
    $('menu-rank-num').textContent = `RANK ${String(rank + 1).padStart(2, '0')}`
    $('menu-xp-fill').style.width = pct + '%'
    $('menu-xp').textContent = `${this.profile.xp.toLocaleString()} XP`
    $('menu-next').textContent = this.profile.xp >= RANK_XP[RANK_XP.length - 1] ? 'MAX RANK' : `${Math.max(0, next - this.profile.xp).toLocaleString()} TO NEXT`
    $('menu-kills').textContent = this.profile.kills
    $('menu-headshots').textContent = this.profile.headshots
    $('menu-longest').textContent = `${Math.round(this.profile.longestShot)} M`
    $('dossier-code').textContent = mission.codename
    $('dossier-name').textContent = mission.name
    $('dossier-desc').textContent = mission.description
    $('dossier-difficulty').textContent = mission.difficulty
    $('dossier-region').textContent = mission.region
    $('dossier-time').textContent = mission.time
    $('dossier-weather').textContent = (WEATHERS[mission.weather] || WEATHERS.clear).name
    $('dossier-threat').textContent = mission.threat
    $('dossier-enemies').textContent = mission.enemyCount
    $('dossier-xp').textContent = `${mission.xp} XP`
    $('map-label').textContent = `${mission.region} // ${mission.name}`
    $('map-coords').textContent = mission.id === 'silent-dawn' ? "46°21' N / 13°42' E" : mission.id === 'cold-front' ? "46°23' N / 13°47' E" : "46°19' N / 13°51' E"
    const rifle = getRifle(this.profile.equipped.rifle)
    const scope = getScope(this.profile.equipped.scope)
    const skin = getSkin(this.profile.equipped.skin)
    $('loadout-rifle').textContent = rifle.name
    $('loadout-scope').textContent = scope.name
    $('loadout-skin').textContent = skin.name
    const list = $('mission-list')
    list.innerHTML = MISSIONS.map((m, i) => {
      const done = this.profile.missions[m.id]
      const status = done ? 'CLEARED' : i === 0 ? 'NEW' : 'OPEN'
      return `<button class="mission-row ${i === this.selectedMissionIndex ? 'active' : ''}" data-mission="${i}">
        <span class="mission-index">${String(i + 1).padStart(2, '0')}</span>
        <span><strong>${m.name}</strong><small>${m.codename} · ${m.enemyCount} HOSTILES</small></span>
        <span class="mission-status">${status}</span>
      </button>`
    }).join('')
    list.querySelectorAll('[data-mission]').forEach(btn => btn.addEventListener('click', () => {
      const i = Number(btn.dataset.mission)
      if (i === this.selectedMissionIndex) return
      this.audio.click()
      this.selectedMissionIndex = i
      this.buildMission(i, { preview: true })
      this.updateMenu()
    }))
    $('dossier-weather').textContent = (WEATHERS[mission.weather] || WEATHERS.clear).name
    this.drawMenuMap()
  }

  async startGame () {
    if (this.state === 'loading') return
    await this.audio.init()
    this.audio.setVolume(this.profile.settings.volume)
    this.audio.startAmbience(this.mission.weather)
    this.audio.click()
    this.state = 'playing'
    this.currentView = 'game'
    this.resetPlayer()
    this.setupObjectives()
    this.missionElapsed = 0
    this.missionStats.start = 0
    this.selectedMissionIndex = clamp(this.selectedMissionIndex, 0, MISSIONS.length - 1)
    this.profile.lastMission = this.selectedMissionIndex
    saveProfile(this.profile)
    $('main-menu').classList.add('hidden')
    $('armory-menu').classList.add('hidden')
    $('settings-menu').classList.add('hidden')
    $('debrief').classList.add('hidden')
    $('fail-screen').classList.add('hidden')
    $('pause-menu').classList.add('hidden')
    $('hud').classList.remove('hidden')
    $('scope-overlay').classList.add('hidden')
    $('hud').classList.remove('aiming')
    $('killcam-caption').classList.add('hidden')
    document.body.classList.remove('killcam')
    $('hud-mission-name').textContent = this.mission.name
    $('hud-time').textContent = this.mission.time
    $('hud-weather').textContent = (WEATHERS[this.mission.weather] || WEATHERS.clear).name
    $('pause-mission').textContent = this.mission.name
    this.player.health = 100
    this.ammo = this.rifle.magazine
    this.scopeZoom = clamp(this.scopeZoom, this.scope.minZoom, this.scope.maxZoom)
    this.camera.fov = 64
    this.camera.updateProjectionMatrix()
    this.updateAmmoHud()
    this.updateObjectiveHud()
    this.updateHUD(0)
    this.hudDirty = true
    this.notify('OPERATION LIVE', `${this.mission.codename} // ${this.mission.time} LOCAL`, 'xp')
    this.showTutorial()
    this.updateOrientation()
    if (!this.isTouch) $('desktop-hint').style.display = ''
    this.menuClockAccum = 0
    this.lastAlertTime = -20
    this.audio.objective()
    this.setAiming(false)
    this.updateMobileZoom()
  }

  quitToMenu () {
    this.state = 'menu'
    this.currentView = 'menu'
    this.aiming = false
    this.audio.stopAmbience()
    if (document.pointerLockElement) document.exitPointerLock()
    $('hud').classList.add('hidden')
    $('pause-menu').classList.add('hidden')
    $('settings-menu').classList.add('hidden')
    $('armory-menu').classList.add('hidden')
    $('debrief').classList.add('hidden')
    $('fail-screen').classList.add('hidden')
    $('main-menu').classList.remove('hidden')
    $('scope-overlay').classList.add('hidden')
    document.body.classList.remove('killcam')
    $('killcam-caption').classList.add('hidden')
    this.buildMission(this.selectedMissionIndex, { preview: true })
    this.updateMenu()
  }

  bindUI () {
    $('btn-start').addEventListener('click', () => this.startGame())
    $('btn-armory').addEventListener('click', () => this.openArmory('menu'))
    $('btn-settings').addEventListener('click', () => this.openSettings('menu'))
    $('btn-pause').addEventListener('click', () => this.pauseGame())
    $('btn-resume').addEventListener('click', () => this.resumeGame())
    $('btn-pause-armory').addEventListener('click', () => this.openArmory('pause'))
    $('btn-pause-settings').addEventListener('click', () => this.openSettings('pause'))
    $('btn-restart').addEventListener('click', () => this.restartMission())
    $('btn-quit').addEventListener('click', () => this.quitToMenu())
    $('btn-armory-close').addEventListener('click', () => this.closeArmory())
    $('btn-armory-deploy').addEventListener('click', () => this.closeArmory())
    $('btn-settings-close').addEventListener('click', () => this.closeSettings())
    $('btn-settings-apply').addEventListener('click', () => this.applySettings())
    $('btn-reset-settings').addEventListener('click', () => this.resetSettingsFields())
    $('btn-next-mission').addEventListener('click', () => {
      const next = (this.selectedMissionIndex + 1) % MISSIONS.length
      this.startSpecificMission(next)
    })
    $('btn-replay').addEventListener('click', () => this.restartMission())
    $('btn-debrief-command').addEventListener('click', () => this.quitToMenu())
    $('btn-retry').addEventListener('click', () => this.restartMission())
    $('btn-fail-command').addEventListener('click', () => this.quitToMenu())
    $('btn-mobile-aim').addEventListener('click', e => {
      e.stopPropagation()
      if (this.profile.settings.aimToggle) this.setAiming(!this.aiming)
      else {
        this.setAiming(true)
        setTimeout(() => { if (!this.mobileSteady) this.setAiming(false) }, 5000)
      }
    })
    $('btn-mobile-fire').addEventListener('click', e => { e.stopPropagation(); this.shoot() })
    $('btn-mobile-reload').addEventListener('click', e => { e.stopPropagation(); this.startReload() })
    $('btn-mobile-crouch').addEventListener('click', e => { e.stopPropagation(); this.toggleCrouch() })
    $('btn-mobile-interact').addEventListener('pointerdown', e => { e.stopPropagation(); this.interactHolding = true })
    $('btn-mobile-interact').addEventListener('pointerup', e => { e.stopPropagation(); this.interactHolding = false })
    $('btn-mobile-interact').addEventListener('pointercancel', () => { this.interactHolding = false })
    $('btn-mobile-steady').addEventListener('pointerdown', e => { e.stopPropagation(); this.mobileSteady = true; $('btn-mobile-steady').classList.add('active') })
    const steadyEnd = () => { this.mobileSteady = false; $('btn-mobile-steady').classList.remove('active') }
    $('btn-mobile-steady').addEventListener('pointerup', steadyEnd)
    $('btn-mobile-steady').addEventListener('pointercancel', steadyEnd)
    $('btn-zoom-in').addEventListener('click', e => { e.stopPropagation(); this.adjustZoom(1) })
    $('btn-zoom-out').addEventListener('click', e => { e.stopPropagation(); this.adjustZoom(-1) })
    document.querySelectorAll('.armory-tabs button').forEach(btn => btn.addEventListener('click', () => {
      this.audio.click()
      this.armoryTab = btn.dataset.tab
      document.querySelectorAll('.armory-tabs button').forEach(b => b.classList.toggle('active', b === btn))
      this.renderArmory()
    }))
    document.querySelectorAll('#quality-control button').forEach(btn => btn.addEventListener('click', () => {
      document.querySelectorAll('#quality-control button').forEach(b => b.classList.toggle('active', b === btn))
    }))
    $('setting-sensitivity').addEventListener('input', e => { $('sens-value').textContent = Number(e.target.value).toFixed(2) })
    $('setting-volume').addEventListener('input', e => { $('volume-value').textContent = Math.round(Number(e.target.value) * 100) + '%' })
    document.addEventListener('pointerlockchange', () => {
      if (!document.pointerLockElement) this.aiming = false
    })
    document.addEventListener('keydown', e => {
      if (e.target.tagName === 'INPUT') return
      if (e.code === 'Escape') {
        if (this.state === 'playing') { this.pauseGame(); return }
        if (this.state === 'paused') { this.resumeGame(); return }
      }
      if (e.code === 'KeyP' && this.state === 'playing') { this.pauseGame(); return }
      if (this.state !== 'playing') return
      if (e.code === 'KeyR') this.startReload()
      if (e.code === 'KeyC' || e.code === 'ControlLeft') this.toggleCrouch()
      if (e.code === 'KeyF') this.interactHolding = true
      if (e.code === 'KeyV') this.setAiming(!this.aiming)
      if (e.code === 'KeyZ' || e.code === 'BracketRight') this.adjustZoom(1)
      if (e.code === 'KeyX' || e.code === 'BracketLeft') this.adjustZoom(-1)
    })
    document.addEventListener('keyup', e => {
      if (e.code === 'KeyF') this.interactHolding = false
    })
    window.addEventListener('wheel', e => {
      if (this.state === 'playing' && this.aiming) {
        e.preventDefault()
        this.adjustZoom(e.deltaY < 0 ? 1 : -1)
      }
    }, { passive: false })
  }

  bindInput () {
    window.addEventListener('keydown', e => {
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight'].includes(e.code)) {
        this.input.keys.add(e.code)
        if (this.state === 'playing') e.preventDefault()
      }
    })
    window.addEventListener('keyup', e => this.input.keys.delete(e.code))
    window.addEventListener('blur', () => { this.input.keys.clear(); this.input.joystick.x = 0; this.input.joystick.y = 0 })
    this.canvas.addEventListener('contextmenu', e => e.preventDefault())
    this.canvas.addEventListener('mousedown', e => {
      if (this.state !== 'playing' || this.isTouch) return
      if (!document.pointerLockElement) {
        this.requestLock()
        return
      }
      if (e.button === 0) this.shoot()
      if (e.button === 2) this.setAiming(true)
    })
    window.addEventListener('mouseup', e => {
      if (e.button === 2 && !this.isTouch) this.setAiming(false)
    })
    document.addEventListener('mousemove', e => {
      if (this.state !== 'playing' || this.isTouch) return
      if (document.pointerLockElement === this.canvas) {
        this.applyLook(e.movementX, e.movementY)
      }
    })
    this.canvas.addEventListener('click', () => {
      if (this.state === 'playing' && !this.isTouch && !document.pointerLockElement) this.requestLock()
    })
    const look = $('look-zone')
    look.addEventListener('pointerdown', e => {
      if (this.state !== 'playing') return
      this.input.lookId = e.pointerId
      this.input.lastLookX = e.clientX
      this.input.lastLookY = e.clientY
      look.setPointerCapture(e.pointerId)
    })
    look.addEventListener('pointermove', e => {
      if (this.state !== 'playing' || this.input.lookId !== e.pointerId) return
      this.applyLook((e.clientX - this.input.lastLookX) * 1.8, (e.clientY - this.input.lastLookY) * 1.8)
      this.input.lastLookX = e.clientX
      this.input.lastLookY = e.clientY
    })
    const endLook = e => { if (this.input.lookId === e.pointerId) this.input.lookId = null }
    look.addEventListener('pointerup', endLook)
    look.addEventListener('pointercancel', endLook)
    const joy = $('joystick')
    const knob = $('joystick-knob')
    let joyId = null
    const startJoy = e => {
      if (this.state !== 'playing') return
      e.preventDefault()
      joyId = e.pointerId
      joy.setPointerCapture(e.pointerId)
      this.input.joystick.active = true
      moveJoy(e)
    }
    const moveJoy = e => {
      if (joyId !== e.pointerId) return
      const r = joy.getBoundingClientRect()
      let dx = e.clientX - (r.left + r.width / 2)
      let dy = e.clientY - (r.top + r.height / 2)
      const max = r.width * 0.36
      const len = Math.hypot(dx, dy)
      if (len > max) { dx = dx / len * max; dy = dy / len * max }
      this.input.joystick.x = dx / max
      this.input.joystick.y = -dy / max
      knob.style.transform = `translate(${dx}px, ${dy}px)`
    }
    const endJoy = e => {
      if (joyId !== e.pointerId) return
      joyId = null
      this.input.joystick.active = false
      this.input.joystick.x = 0
      this.input.joystick.y = 0
      knob.style.transform = 'translate(0,0)'
    }
    joy.addEventListener('pointerdown', startJoy)
    joy.addEventListener('pointermove', moveJoy)
    joy.addEventListener('pointerup', endJoy)
    joy.addEventListener('pointercancel', endJoy)
    this.canvas.addEventListener('touchstart', e => { if (this.state === 'playing') e.preventDefault() }, { passive: false })
  }

  requestLock () {
    try {
      const promise = this.canvas.requestPointerLock()
      if (promise?.catch) promise.catch(() => {})
    } catch {}
  }

  applyLook (dx, dy) {
    const sens = this.profile.settings.sensitivity * (this.aiming ? clamp(0.42 * Math.pow(6 / this.scopeZoom, 0.62), 0.08, 0.42) : 0.0021)
    const f = this.aiming ? sens * 0.23 : sens * 0.8
    this.player.yaw -= dx * f
    const inv = this.profile.settings.invertY ? -1 : 1
    this.player.pitch = clamp(this.player.pitch - dy * f * 0.82 * inv, -1.3, 1.28)
  }

  setAiming (value) {
    if (this.state !== 'playing') value = false
    if (value === this.aiming) return
    this.aiming = value
    $('hud').classList.toggle('aiming', value)
    $('scope-overlay').classList.toggle('hidden', !value)
    $('btn-mobile-aim').classList.toggle('active', value)
    if (this.viewModel) this.viewModel.visible = !value && !this.killcam
    if (value && this.currentRange) $('scope-range').textContent = `${Math.round(this.currentRange)} M`
  }

  adjustZoom (dir) {
    if (!this.scope) return
    const step = (this.scope.maxZoom - this.scope.minZoom) >= 6 ? 1 : 0.5
    this.scopeZoom = clamp(this.scopeZoom + dir * step, this.scope.minZoom, this.scope.maxZoom)
    this.audio.click()
    this.updateMobileZoom()
  }

  updateMobileZoom () {
    $('mobile-zoom-val').textContent = `${this.scopeZoom.toFixed(0)}×`
    $('scope-zoom').textContent = `${this.scopeZoom.toFixed(1)}×`
  }

  toggleCrouch () {
    if (this.state !== 'playing') return
    this.player.crouched = !this.player.crouched
    this.audio.step(true)
  }

  pauseGame () {
    if (this.state !== 'playing') return
    this.state = 'paused'
    this.setAiming(false)
    if (document.pointerLockElement) document.exitPointerLock()
    $('pause-menu').classList.remove('hidden')
    $('pause-stats').innerHTML = `<div>KILLS<b>${this.missionStats.kills}</b></div><div>ACCURACY<b>${this.accuracy()}%</b></div><div>TIME<b>${fmtTime(this.missionElapsed)}</b></div>`
    $('hud').classList.remove('hidden')
  }

  resumeGame () {
    if (this.state !== 'paused') return
    this.state = 'playing'
    $('pause-menu').classList.add('hidden')
    $('armory-menu').classList.add('hidden')
    $('settings-menu').classList.add('hidden')
    this.updateOrientation()
  }

  restartMission () {
    $('pause-menu').classList.add('hidden')
    $('debrief').classList.add('hidden')
    $('fail-screen').classList.add('hidden')
    this.buildMission(this.selectedMissionIndex, { preview: false })
    this.startGame()
  }

  startSpecificMission (index) {
    this.selectedMissionIndex = clamp(index, 0, MISSIONS.length - 1)
    this.buildMission(this.selectedMissionIndex, { preview: false })
    $('main-menu').classList.add('hidden')
    this.startGame()
  }

  accuracy () {
    if (!this.missionStats || !this.missionStats.shots) return 0
    return Math.round(this.missionStats.hits / this.missionStats.shots * 100)
  }

  openArmory (from) {
    this.overlayReturn = from
    this.armoryTab = this.armoryTab || 'rifle'
    this.armorySelection = this.profile.equipped[this.armoryTab === 'rifle' ? 'rifle' : this.armoryTab === 'scope' ? 'scope' : 'skin']
    if (from === 'pause') $('pause-menu').classList.add('hidden')
    $('armory-menu').classList.remove('hidden')
    this.renderArmory()
  }

  closeArmory () {
    $('armory-menu').classList.add('hidden')
    this.audio.click()
    this.applyLoadout()
    this.updateMenu()
    if (this.overlayReturn === 'pause' && this.state === 'paused') $('pause-menu').classList.remove('hidden')
  }

  renderArmory () {
    const tab = this.armoryTab || 'rifle'
    const rank = rankForXp(this.profile.xp)
    const list = tab === 'rifle' ? RIFLES : tab === 'scope' ? SCOPES : SKINS
    const equippedId = tab === 'rifle' ? this.profile.equipped.rifle : tab === 'scope' ? this.profile.equipped.scope : this.profile.equipped.skin
    $('armory-grid').innerHTML = list.map((item, i) => {
      const unlocked = isUnlocked(item, rank)
      const selected = item.id === this.armorySelection
      const statBars = tab === 'rifle' ? Object.values(item.stats).slice(0, 4).map(v => `<i class="${v > 55 ? 'on' : ''}"></i>`).join('') : tab === 'scope' ? `<i class="on"></i><i class="${item.clarity > 1.05 ? 'on' : ''}"></i><i class="${item.maxZoom > 10 ? 'on' : ''}"></i>` : `<i class="on" style="background:${'#' + item.body.toString(16).padStart(6, '0')}"></i><i style="background:${'#' + item.accent.toString(16).padStart(6, '0')}"></i>`
      return `<button class="armory-item ${selected ? 'selected' : ''} ${unlocked ? '' : 'locked'}" data-id="${item.id}">
        ${unlocked ? (equippedId === item.id ? '<span class="equipped-tag">EQUIPPED</span>' : '') : `<span class="lock-tag">RANK ${item.unlock + 1}</span>`}
        <div class="item-name">${item.name}</div>
        <div class="item-meta">${tab === 'rifle' ? item.caliber : tab === 'scope' ? `${item.minZoom}–${item.maxZoom}× MAGNIFICATION` : unlocked ? 'FIELD CAMOUFLAGE' : `UNLOCKS AT RANK ${item.unlock + 1}`}</div>
        <div class="item-stats">${statBars}</div>
      </button>`
    }).join('')
    $('armory-grid').querySelectorAll('[data-id]').forEach(btn => btn.addEventListener('click', () => {
      const item = list.find(x => x.id === btn.dataset.id)
      if (!item) return
      this.armorySelection = item.id
      if (!isUnlocked(item, rank)) {
        this.showToast(`LOCKED — REACHES RANK ${item.unlock + 1}`, 'bad')
        this.audio.empty()
        this.renderArmory()
        return
      }
      if (tab === 'rifle') this.profile.equipped.rifle = item.id
      if (tab === 'scope') this.profile.equipped.scope = item.id
      if (tab === 'skin') this.profile.equipped.skin = item.id
      this.audio.click()
      this.showToast(`${item.name} EQUIPPED`, 'good')
      saveProfile(this.profile)
      this.renderArmory()
      this.applyLoadout(false)
      this.updateMenu()
    }))
    const item = list.find(x => x.id === this.armorySelection) || list[0]
    this.armorySelection = item.id
    const unlocked = isUnlocked(item, rank)
    let specs = ''
    if (tab === 'rifle') {
      specs = `<div class="detail-spec"><span>CALIBER</span><b>${item.caliber}</b></div>
        <div class="detail-spec"><span>MUZZLE VELOCITY</span><b>${item.velocity} M/S</b></div>
        <div class="detail-spec"><span>MAGAZINE</span><b>${item.magazine} ROUNDS</b></div>
        <div class="detail-spec"><span>ACTION</span><b>${item.boltAction ? 'BOLT-ACTION' : 'SEMI-AUTO'}</b></div>
        <div class="detail-spec"><span>CONTROL</span><b>${item.stats.control}</b></div>`
    } else if (tab === 'scope') {
      specs = `<div class="detail-spec"><span>MAGNIFICATION</span><b>${item.minZoom}–${item.maxZoom}×</b></div>
        <div class="detail-spec"><span>CLARITY INDEX</span><b>${item.clarity.toFixed(2)}</b></div>
        <div class="detail-spec"><span>RETICLE</span><b>MIL-DOT ILLUM.</b></div>`
    } else {
      specs = `<div class="detail-spec"><span>FINISH</span><b>${item.name}</b></div>
        <div class="detail-spec"><span>CAMO TYPE</span><b>FIELD APPLIED</b></div>
        <div class="detail-spec"><span>BODY</span><b><span style="display:inline-block;width:38px;height:8px;background:#${item.body.toString(16).padStart(6, '0')}"></span></b></div>`
    }
    $('armory-detail').innerHTML = `<div class="micro-label">${unlocked ? 'AVAILABLE' : 'CLEARANCE REQUIRED'}</div>
      <h3>${item.name}</h3>
      <p>${tab === 'rifle' ? item.desc : tab === 'scope' ? item.desc : 'Durable field coating. Changes the visual signature of your weapon system.'}</p>
      <div class="detail-specs">${specs}</div>
      ${unlocked ? '<div class="detail-ok">✓ CLEARED FOR OPERATION</div>' : `<div class="detail-req">LOCKED — REACH RANK ${item.unlock + 1}</div>`}`
    const rifle = getRifle(this.profile.equipped.rifle)
    const scope = getScope(this.profile.equipped.scope)
    const skin = getSkin(this.profile.equipped.skin)
    $('armory-active-rifle').textContent = rifle.name
    $('armory-active-optic').textContent = scope.name
    $('armory-active-skin').textContent = skin.name
  }

  applyLoadout (resetAmmo = true) {
    this.rifle = getRifle(this.profile.equipped.rifle)
    this.scope = getScope(this.profile.equipped.scope)
    this.skin = getSkin(this.profile.equipped.skin)
    this.scopeZoom = clamp(this.scopeZoom, this.scope.minZoom, this.scope.maxZoom)
    if (resetAmmo && this.state === 'playing') this.ammo = Math.min(this.ammo, this.rifle.magazine)
    if (this.ammo > this.rifle.magazine) this.ammo = this.rifle.magazine
    if (this.world && this.scene) {
      this.disposeViewModel()
      this.buildViewModel()
    }
    this.updateAmmoHud()
    this.updateMobileZoom()
    saveProfile(this.profile)
  }

  openSettings (from) {
    this.overlayReturn = from
    if (from === 'pause') $('pause-menu').classList.add('hidden')
    $('settings-menu').classList.remove('hidden')
    this.settingsDraft = { ...this.profile.settings }
    $('setting-sensitivity').value = this.profile.settings.sensitivity
    $('sens-value').textContent = Number(this.profile.settings.sensitivity).toFixed(2)
    $('setting-volume').value = this.profile.settings.volume
    $('volume-value').textContent = Math.round(this.profile.settings.volume * 100) + '%'
    $('setting-invert').checked = !!this.profile.settings.invertY
    $('setting-aimtoggle').checked = !!this.profile.settings.aimToggle
    $('setting-tutorial').checked = !!this.profile.settings.showTutorial
    document.querySelectorAll('#quality-control button').forEach(b => b.classList.toggle('active', b.dataset.quality === this.qualityKey))
    $('settings-fps').textContent = `${this.fps} FPS`
    $('settings-renderer').textContent = `WEBGL 2 / ${this.quality.label} PRESET / DPR ${this.pixelRatio().toFixed(2)}`
  }

  closeSettings () {
    $('settings-menu').classList.add('hidden')
    if (this.overlayReturn === 'pause' && this.state === 'paused') $('pause-menu').classList.remove('hidden')
    saveProfile(this.profile)
  }

  applySettings () {
    const s = this.profile.settings
    s.sensitivity = Number($('setting-sensitivity').value)
    s.volume = Number($('setting-volume').value)
    s.invertY = $('setting-invert').checked
    s.aimToggle = $('setting-aimtoggle').checked
    s.showTutorial = $('setting-tutorial').checked
    const activeQuality = document.querySelector('#quality-control button.active')?.dataset.quality || 'high'
    s.quality = activeQuality
    this.qualityKey = activeQuality
    this.quality = QUALITY[activeQuality]
    this.adaptiveRatio = 1
    this.renderer.setPixelRatio(this.pixelRatio())
    this.renderer.shadowMap.enabled = this.quality.shadows
    if (this.world) {
      this.world.quality = this.quality
      this.world.sun.castShadow = this.quality.shadows
      if (this.world.sun.shadow.map) {
        this.world.sun.shadow.map.dispose()
        this.world.sun.shadow.map = null
      }
      this.world.sun.shadow.mapSize.set(this.quality.shadowMap, this.quality.shadowMap)
    }
    this.audio.setVolume(s.volume)
    saveProfile(this.profile)
    this.showToast(`SETTINGS APPLIED — ${this.quality.label} / SENS ${s.sensitivity.toFixed(2)}`, 'good')
    this.audio.click()
    this.closeSettings()
  }

  resetSettingsFields () {
    const d = defaultProfile().settings
    $('setting-sensitivity').value = d.sensitivity
    $('sens-value').textContent = d.sensitivity.toFixed(2)
    $('setting-volume').value = d.volume
    $('volume-value').textContent = Math.round(d.volume * 100) + '%'
    $('setting-invert').checked = d.invertY
    $('setting-aimtoggle').checked = d.aimToggle
    $('setting-tutorial').checked = d.showTutorial
    document.querySelectorAll('#quality-control button').forEach(b => b.classList.toggle('active', b.dataset.quality === 'medium'))
    this.showToast('DEFAULTS RESTORED — PRESS APPLY')
  }

  disposeViewModel () {
    if (!this.viewModel) return
    if (this.viewModel.userData.light) this.camera.remove(this.viewModel.userData.light)
    this.camera.remove(this.viewModel)
    this.viewModel.traverse(o => {
      if (o.geometry) o.geometry.dispose()
      if (o.material) {
        if (Array.isArray(o.material)) o.material.forEach(m => m.dispose())
        else o.material.dispose()
      }
    })
    this.viewModel = null
    this.vmBolt = null
    this.vmScope = null
  }

  buildViewModel () {
    const g = new THREE.Group()
    const bodyMat = new THREE.MeshStandardMaterial({ color: this.skin.body, roughness: 0.64, metalness: 0.12 })
    const accentMat = new THREE.MeshStandardMaterial({ color: this.skin.accent, roughness: 0.82, metalness: 0.08 })
    const metalMat = new THREE.MeshStandardMaterial({ color: this.skin.metal, roughness: 0.32, metalness: 0.7 })
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x1a2a31, roughness: 0.12, metalness: 0.8, emissive: 0x0b2029, emissiveIntensity: 0.35 })
    const box = (w, h, d, m, x, y, z, rx = 0, ry = 0, rz = 0) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m)
      mesh.position.set(x, y, z)
      mesh.rotation.set(rx, ry, rz)
      g.add(mesh)
      return mesh
    }
    const cyl = (r1, r2, len, m, x, y, z, rx = 0, ry = 0, rz = 0) => {
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, len, 10), m)
      mesh.position.set(x, y, z)
      mesh.rotation.set(rx, ry, rz)
      g.add(mesh)
      return mesh
    }
    box(0.075, 0.12, 0.36, accentMat, 0, -0.035, 0.12)
    box(0.115, 0.15, 0.46, bodyMat, 0, 0.005, -0.07)
    box(0.06, 0.055, 0.2, accentMat, 0, 0.086, -0.06)
    cyl(0.018, 0.022, 0.82, metalMat, 0, 0.015, -0.63, Math.PI / 2, 0, 0)
    cyl(0.027, 0.027, 0.1, metalMat, 0, 0.015, -1.06, Math.PI / 2, 0, 0)
    box(0.07, 0.05, 0.28, accentMat, 0, -0.055, 0.25, 0, 0, 0)
    box(0.09, 0.19, 0.1, bodyMat, 0, -0.12, -0.08)
    box(0.065, 0.22, 0.095, metalMat, 0, -0.15, 0.05, 0, 0, 0)
    box(0.12, 0.055, 0.09, accentMat, 0, -0.065, 0.06)
    const scope = new THREE.Group()
    scope.position.set(0, 0.135, -0.12)
    const scopeBody = new THREE.Mesh(new THREE.CylinderGeometry(0.043, 0.043, 0.36, 14), metalMat)
    scopeBody.rotation.x = Math.PI / 2
    scope.add(scopeBody)
    const scopeFront = new THREE.Mesh(new THREE.CylinderGeometry(0.053, 0.043, 0.1, 14), metalMat)
    scopeFront.rotation.x = Math.PI / 2
    scopeFront.position.z = -0.21
    scope.add(scopeFront)
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.046, 16), glassMat)
    lens.position.z = -0.262
    lens.rotation.y = Math.PI
    scope.add(lens)
    for (const z of [-0.09, 0.09]) {
      const mount = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.09, 0.06), accentMat)
      mount.position.set(0, -0.07, z)
      scope.add(mount)
    }
    g.add(scope)
    const bolt = new THREE.Group()
    bolt.position.set(0.075, 0.03, 0.025)
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.13, 7), metalMat)
    handle.rotation.z = -1.15
    handle.position.set(0.04, -0.025, 0)
    bolt.add(handle)
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 6), metalMat)
    ball.position.set(0.095, -0.07, 0)
    bolt.add(ball)
    g.add(bolt)
    const handMat = new THREE.MeshStandardMaterial({ color: 0x3b3528, roughness: 0.95 })
    const gloveR = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.13, 0.16), handMat)
    gloveR.position.set(0.02, -0.13, 0.1)
    gloveR.rotation.x = -0.2
    g.add(gloveR)
    const gloveL = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.1, 0.15), handMat)
    gloveL.position.set(-0.055, -0.105, -0.35)
    gloveL.rotation.z = 0.15
    g.add(gloveL)
    const sling = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.03, 0.7), accentMat)
    sling.position.set(-0.065, -0.09, -0.1)
    sling.rotation.x = -0.15
    g.add(sling)
    g.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false } })
    g.position.set(0.255, -0.235, -0.52)
    g.rotation.set(0.012, 0.055, -0.01)
    this.camera.add(g)
    const weaponLight = new THREE.PointLight(0xffe3bd, 1.25, 3.2, 2)
    weaponLight.position.set(0.2, 0.22, 0.2)
    this.camera.add(weaponLight)
    g.userData.light = weaponLight
    this.viewModel = g
    this.vmBase = { x: 0.255, y: -0.235, z: -0.52 }
    this.vmBolt = bolt
    this.vmScope = scope
  }

  animate () {
    requestAnimationFrame(this.animate)
    const realDelta = this.clock.getDelta()
    const raw = Math.min(realDelta, 0.06)
    this.animateTime += raw
    this.updateFps(realDelta)
    let ts = 1
    if (this.state === 'playing') {
      if (this.killcam) {
        this.updateKillcam(raw)
        ts = 0.24
      } else {
        this.updateGame(raw)
      }
    } else if (this.state === 'menu') {
      this.updateMenuCamera(raw)
    } else if (this.state === 'debrief' || this.state === 'failed' || this.state === 'paused') {
      ts = 0.08
      if (this.world) this.world.update(raw, this.camera, this.player?.position, ts)
      this.effects?.update(raw * ts)
    }
    if (this.world && this.state !== 'paused') {
      if (this.state === 'playing' && !this.killcam) this.world.update(raw, this.camera, this.player.position, ts)
      else if (this.state === 'playing' && this.killcam) this.world.update(raw, this.camera, this.player.position, ts)
    }
    if (this.effects && this.state === 'playing') this.effects.update(raw * ts)
    this.updateScreenFx(raw)
    if (this.state === 'playing' && !this.killcam) this.updateAmmoEffects(raw)
    this.renderer.render(this.scene, this.camera)
  }

  updateMenuCamera (dt) {
    this.menuTime += dt
    const t = this.menuTime
    const x = 36 + Math.sin(t * 0.055) * 14
    const z = 50 + Math.cos(t * 0.043) * 9
    const y = 15.5 + Math.sin(t * 0.07) * 1.2
    this.camera.position.set(x, y, z)
    this.camera.lookAt(-2 + Math.sin(t * 0.04) * 5, 4.5, -95)
    this.camera.rotation.z = Math.sin(t * 0.03) * 0.003
    this.menuClockAccum += dt
    if (this.menuClockAccum > 1) {
      this.menuClockAccum = 0
      const now = new Date()
      $('menu-clock').textContent = `${String(now.getUTCHours()).padStart(2, '0')}:${String(now.getUTCMinutes()).padStart(2, '0')}:${String(now.getUTCSeconds()).padStart(2, '0')} ZULU`
    }
  }

  updateGame (dt) {
    if (!this.player || this.state !== 'playing') return
    this.missionElapsed += dt
    this.missionStats.time = this.missionElapsed
    this.updatePlayer(dt)
    this.updateWeapon(dt)
    this.updateEnemies(dt)
    this.updateBullets(dt)
    this.updateObjectives(dt)
    this.updateMarkers(dt)
    this.updateHUD(dt)
    this.updateViewModel(dt)
    const maxSusp = this.enemies.reduce((m, e) => e.alive ? Math.max(m, e.suspicion) : m, 0)
    if (this.player.health <= 0) this.failMission('You were compromised and eliminated. The valley remembers.')
    if (this.alerted && maxSusp < 0.2 && !this.enemies.some(e => e.alive && e.state === 'alert')) {
      // remains compromised until alert decays, no action needed
    }
  }

  updatePlayer (dt) {
    const p = this.player
    if (!p) return
    const keys = this.input.keys
    let fwd = 0
    let right = 0
    if (keys.has('KeyW') || keys.has('ArrowUp')) fwd += 1
    if (keys.has('KeyS') || keys.has('ArrowDown')) fwd -= 1
    if (keys.has('KeyD') || keys.has('ArrowRight')) right += 1
    if (keys.has('KeyA') || keys.has('ArrowLeft')) right -= 1
    fwd += this.input.joystick.y
    right += this.input.joystick.x
    let len = Math.hypot(fwd, right)
    if (len > 1) { fwd /= len; right /= len; len = 1 }
    const shift = keys.has('ShiftLeft') || keys.has('ShiftRight')
    const steady = this.aiming && (shift || this.mobileSteady) && p.stamina > 1
    if (steady) p.stamina = Math.max(0, p.stamina - dt * 17)
    else p.stamina = Math.min(100, p.stamina + dt * 11)
    const canSprint = shift && !this.aiming && !p.crouched && p.stamina > 3
    p.sprinting = canSprint && len > 0.15
    if (p.sprinting) p.stamina = Math.max(0, p.stamina - dt * 21)
    p.moving = len > 0.12
    let speed = p.crouched ? 2.15 : 4.55
    if (p.sprinting) speed = 6.35
    if (this.aiming) speed *= 0.5
    if (this.reloading) speed *= 0.72
    const forward = new THREE.Vector3(-Math.sin(p.yaw), 0, -Math.cos(p.yaw))
    const strafe = new THREE.Vector3(Math.cos(p.yaw), 0, -Math.sin(p.yaw))
    const move = new THREE.Vector3().addScaledVector(forward, fwd).addScaledVector(strafe, right)
    if (move.lengthSq() > 0) {
      move.normalize().multiplyScalar(speed * dt)
      p.position.x += move.x
      p.position.z += move.z
      this.world.resolveCollision(p.position, 0.4)
      p.bobPhase += dt * (p.sprinting ? 11 : p.crouched ? 5.4 : 8.2)
    } else {
      p.bobPhase += dt * 1.15
    }
    p.position.y = this.world.height(p.position.x, p.position.z)
    const targetEye = p.crouched ? 1.12 : 1.72
    p.eyeHeight = lerp(p.eyeHeight, targetEye, Math.min(1, dt * 9))
    const bobAmt = p.moving ? (p.sprinting ? 0.058 : p.crouched ? 0.018 : 0.034) : 0.007
    const bob = Math.sin(p.bobPhase * 2) * bobAmt
    if (this.recoilPitch !== undefined) {
      this.recoilPitch += this.recoilVel * dt
      this.recoilVel += -this.recoilPitch * 92 * dt
      this.recoilVel *= Math.exp(-10.5 * dt)
      if (Math.abs(this.recoilPitch) < 0.00002) this.recoilPitch = 0
    }
    const t = this.missionElapsed
    const steadyFactor = steady ? 0.14 : 1
    const aimAmp = this.aiming ? 0.00165 * (p.moving ? 2.4 : 1) * steadyFactor : 0.0022
    const breathing = this.aiming ? aimAmp : aimAmp * 0.55
    const swayX = Math.sin(t * 1.37) * breathing + Math.sin(t * 0.41) * breathing * 0.55
    const swayY = Math.cos(t * 1.13) * breathing * 0.7 + Math.sin(t * 0.63) * breathing * 0.4
    this.swayX = swayX
    this.swayY = swayY
    if (this.cameraShake > 0) {
      this.cameraShake = Math.max(0, this.cameraShake - dt * 2.7)
      const s = this.cameraShake * this.cameraShake
      this.shakeX = (Math.random() - 0.5) * s * 0.024
      this.shakeY = (Math.random() - 0.5) * s * 0.02
    } else {
      this.shakeX *= 0.8
      this.shakeY *= 0.8
    }
    const targetFov = this.aiming ? 66 / this.scopeZoom : 64
    this.camera.fov = lerp(this.camera.fov, targetFov, Math.min(1, dt * 12))
    this.camera.updateProjectionMatrix()
    this.camera.position.set(p.position.x, p.position.y + p.eyeHeight + bob, p.position.z)
    this.camera.rotation.set(
      clamp(p.pitch + this.recoilPitch + swayY + this.shakeY, -1.45, 1.45),
      p.yaw + swayX + this.shakeX,
      -right * 0.006 + Math.sin(p.bobPhase) * (p.moving ? 0.0025 : 0.0008)
    )
    p.head.copy(this.camera.position)
    p.damageTimer += dt
    if (p.damageTimer > 8 && p.health < 100 && p.health > 0) p.health = Math.min(100, p.health + dt * 1.4)
    if (p.moving) {
      this.stepTimer = (this.stepTimer || 0) - dt
      if (this.stepTimer <= 0) {
        this.audio.step(p.sprinting)
        this.stepTimer = p.sprinting ? 0.31 : p.crouched ? 0.8 : 0.53
      }
    } else {
      this.stepTimer = 0
    }
    this.aimSteady = steady
  }

  updateWeapon (dt) {
    if (this.boltTimer > 0) this.boltTimer = Math.max(0, this.boltTimer - dt)
    if (this.reloading) {
      this.reloadTimer -= dt
      const progress = 1 - this.reloadTimer / this.reloadDuration
      if (progress > 0.44 && this.reloadStage < 1) {
        this.reloadStage = 1
        this.audio.reload(1)
      }
      if (progress > 0.78 && this.reloadStage < 2) {
        this.reloadStage = 2
        this.audio.reload(2)
      }
      if (this.reloadTimer <= 0) {
        this.reloading = false
        this.reloadTimer = 0
        this.ammo = this.rifle.magazine
        this.reloadStage = 0
        this.updateAmmoHud()
        this.audio.reload(2)
      }
    }
  }

  updateAmmoEffects (dt) {
    const stateEl = $('weapon-state')
    const st = $('weapon-state-text')
    if (this.reloading) {
      stateEl.classList.add('busy')
      stateEl.classList.remove('empty')
      st.textContent = 'RELOADING'
    } else if (this.ammo <= 0) {
      stateEl.classList.add('empty')
      stateEl.classList.remove('busy')
      st.textContent = 'EMPTY'
    } else if (this.boltTimer > 0) {
      stateEl.classList.add('busy')
      stateEl.classList.remove('empty')
      st.textContent = 'CYCLING'
    } else {
      stateEl.classList.remove('busy', 'empty')
      st.textContent = 'READY'
    }
    $('reload-fill').style.width = this.reloading ? `${(1 - this.reloadTimer / this.reloadDuration) * 100}%` : '0%'
    $('bolt-state').textContent = this.rifle.boltAction ? 'BOLT' : 'SEMI'
  }

  updateViewModel (dt) {
    if (!this.viewModel) return
    this.viewModel.visible = !this.aiming && !this.killcam && this.state === 'playing'
    if (!this.viewModel.visible) return
    const p = this.player
    const bob = p.moving ? Math.sin(p.bobPhase * 2) * (p.sprinting ? 0.013 : 0.006) : Math.sin(this.animateTime * 1.2) * 0.002
    let x = this.vmBase.x + Math.sin(this.animateTime * 0.9) * 0.003
    let y = this.vmBase.y + bob
    let z = this.vmBase.z
    let rx = 0.012
    let ry = 0.055
    let rz = -0.01
    if (this.reloading) {
      const prog = 1 - this.reloadTimer / this.reloadDuration
      const arc = Math.sin(clamp(prog, 0, 1) * Math.PI)
      y -= arc * 0.2
      z += arc * 0.05
      rx -= arc * 0.55
      rz += arc * 0.36
    }
    if (this.boltTimer > 0) {
      const cycle = 1 - this.boltTimer / Math.max(0.05, this.rifle.boltTime)
      rz += Math.sin(cycle * Math.PI) * 0.13
      if (this.vmBolt) this.vmBolt.rotation.z = Math.sin(cycle * Math.PI) * 0.65
    } else if (this.vmBolt) {
      this.vmBolt.rotation.z *= 0.85
    }
    this.viewModel.position.set(x, y, z)
    this.viewModel.rotation.set(rx, ry, rz)
  }

  startReload () {
    if (this.state !== 'playing' || this.reloading || this.ammo === this.rifle.magazine) return
    this.reloading = true
    this.reloadDuration = this.rifle.reloadTime
    this.reloadTimer = this.rifle.reloadTime
    this.reloadStage = 0
    this.audio.reload(0)
    this.updateAmmoHud()
  }

  updateAmmoHud () {
    if (!this.rifle) return
    $('ammo').textContent = String(this.ammo).padStart(2, '0')
    $('ammo-mag').textContent = String(this.rifle.magazine).padStart(2, '0')
    $('weapon-name').textContent = this.rifle.name
    $('weapon-caliber').textContent = this.rifle.caliber
    $('bolt-state').textContent = this.rifle.boltAction ? 'BOLT' : 'SEMI'
    $('scope-ammo').textContent = `${String(this.ammo).padStart(2, '0')} / ${String(this.rifle.magazine).padStart(2, '0')}`
  }

  shoot () {
    if (this.state !== 'playing' || this.killcam || !this.player) return
    if (this.reloading || this.boltTimer > 0) return
    if (this.ammo <= 0) {
      this.audio.empty()
      this.startReload()
      return
    }
    this.ammo--
    this.missionStats.shots++
    this.profile.shots++
    this.boltTimer = this.rifle.boltTime
    this.recoilVel += (this.rifle.recoil * 2.4)
    this.cameraShake = Math.max(this.cameraShake, this.rifle.recoil * 0.32)
    this.screenFlash = Math.max(this.screenFlash, 0.28)
    this.audio.shot(this.rifle)
    const dir = new THREE.Vector3()
    this.camera.getWorldDirection(dir)
    const right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize()
    const up = new THREE.Vector3().crossVectors(right, dir).normalize()
    const movementSpread = this.player.moving ? (this.player.sprinting ? 0.025 : this.player.crouched ? 0.004 : 0.012) : 0
    const spread = this.aiming ? 0.00055 + movementSpread * 0.35 : 0.017 + movementSpread
    dir.addScaledVector(right, (Math.random() - 0.5) * spread)
    dir.addScaledVector(up, (Math.random() - 0.5) * spread)
    dir.normalize()
    const origin = this.camera.position.clone().addScaledVector(dir, 0.52)
    const velocity = dir.clone().multiplyScalar(this.rifle.velocity)
    const zeroT = this.zeroDistance / this.rifle.velocity
    velocity.y += 0.5 * 9.81 * zeroT
    const bullet = {
      pos: origin.clone(),
      prev: origin.clone(),
      vel: velocity,
      origin: origin.clone(),
      life: 4,
      distance: 0,
      tracer: null,
      tracerMat: null
    }
    const geo = new THREE.BufferGeometry().setFromPoints([origin, origin])
    const mat = new THREE.LineBasicMaterial({ color: 0xffc266, transparent: true, opacity: 0.82, blending: THREE.AdditiveBlending, depthWrite: false })
    const line = new THREE.Line(geo, mat)
    line.frustumCulled = false
    line.renderOrder = 9
    this.scene.add(line)
    bullet.tracer = line
    bullet.tracerMat = mat
    this.bullets.push(bullet)
    const muzzlePoint = this.camera.position.clone().addScaledVector(dir, 0.9).addScaledVector(right, 0.13).addScaledVector(up, -0.03)
    this.effects.flash(muzzlePoint, 0.5, 0.065)
    this.effects.dust(muzzlePoint, dir.clone().multiplyScalar(-1), 0.4)
    this.alertEnemiesNear(this.player.position, 195, true)
    this.updateAmmoHud()
  }

  alertEnemiesNear (position, radius, fromShot = false) {
    for (const enemy of this.enemies) {
      if (!enemy.alive || enemy.state === 'alert') continue
      const d = enemy.root.position.distanceTo(position)
      if (d < radius) {
        enemy.alertTo(position, fromShot && d < radius * 0.55)
      }
    }
  }

  onEnemyShoot (enemy, origin, target, damage, accuracy, distance) {
    if (this.state !== 'playing' || this.killcam) return
    this.effects.flash(origin, 0.7, 0.055)
    this.audio.shot({ boltAction: false }, distance)
    const hit = Math.random() < accuracy
    const end = target.clone()
    if (hit) {
      end.x += (Math.random() - 0.5) * 0.18
      end.y += (Math.random() - 0.5) * 0.15
      end.z += (Math.random() - 0.5) * 0.18
    } else {
      const spread = 1.8 + Math.random() * 2.7
      end.x += (Math.random() - 0.5) * spread
      end.y += (Math.random() - 0.5) * spread * 0.5 + 0.25
      end.z += (Math.random() - 0.5) * spread
    }
    this.effects.tracer(origin, end, 0xffb066, 0.16)
    if (hit) this.damagePlayer(damage, enemy)
    else if (Math.random() < 0.5) {
      this.effects.dust(end, new THREE.Vector3(0, 1, 0), 0.5)
    }
  }

  damagePlayer (amount, enemy) {
    if (!this.player || this.player.health <= 0) return
    this.player.health = Math.max(0, this.player.health - amount)
    this.player.damageTimer = 0
    this.damageFlash = Math.max(this.damageFlash, 0.85)
    this.cameraShake = Math.max(this.cameraShake, 0.7)
    this.audio.impact(5)
    $('health-fill').style.width = this.player.health + '%'
    $('health-number').textContent = Math.round(this.player.health)
    if (this.player.health <= 0) {
      this.failMission('You were compromised and eliminated. The valley remembers.')
    } else if (this.player.health < 35) {
      this.notify('WOUNDED', 'Find cover — combat stims unavailable', 'warn')
    }
  }

  updateBullets (dt) {
    if (!this.bullets.length) return
    const gravity = -9.81
    const wind = this.world.wind
    for (let bi = this.bullets.length - 1; bi >= 0; bi--) {
      const b = this.bullets[bi]
      b.life -= dt
      let dead = false
      const steps = Math.max(1, Math.ceil(dt / 0.007))
      const sub = dt / steps
      for (let s = 0; s < steps && !dead; s++) {
        b.prev.copy(b.pos)
        b.vel.y += gravity * sub
        b.vel.x += wind.x * 0.62 * sub
        b.vel.z += wind.z * 0.62 * sub
        b.pos.addScaledVector(b.vel, sub)
        b.distance += b.vel.length() * sub
        const segLen = b.prev.distanceTo(b.pos)
        let closestT = 1.02
        let closestHit = null
        for (const enemy of this.enemies) {
          if (!enemy.alive) continue
          for (const sphere of enemy.hitSpheres) {
            const hit = segmentSphere(b.prev, b.pos, sphere.center, sphere.radius)
            if (hit && hit.t < closestT) {
              closestT = hit.t
              closestHit = { type: 'enemy', enemy, part: sphere.part, point: hit.point, t: hit.t }
            }
          }
        }
        const worldHit = this.world.raySegment(b.prev, b.pos)
        if (worldHit && worldHit.t < closestT) {
          closestT = worldHit.t
          closestHit = { type: 'world', ...worldHit }
        }
        if (closestHit) {
          const point = closestHit.point || b.pos
          const dir = b.vel.clone().normalize()
          if (closestHit.type === 'enemy') {
            this.hitEnemy(closestHit.enemy, closestHit.part, point, dir, b)
          } else {
            this.hitWorld(closestHit, point, dir)
          }
          dead = true
        }
      }
      if (b.tracer) {
        const tail = b.pos.clone().addScaledVector(b.vel.clone().normalize(), -Math.min(16, b.distance))
        b.tracer.geometry.setFromPoints([tail, b.pos])
        b.tracer.geometry.attributes.position.needsUpdate = true
        b.tracerMat.opacity = Math.max(0, Math.min(0.82, b.life * 1.4))
      }
      if (dead || b.life <= 0 || b.distance > 2400) {
        if (b.tracer) {
          this.scene.remove(b.tracer)
          b.tracer.geometry.dispose()
          b.tracerMat.dispose()
        }
        this.bullets.splice(bi, 1)
      }
    }
  }

  hitEnemy (enemy, part, point, direction, bullet) {
    if (!enemy.alive) return
    const head = part === 'head'
    let damage = this.rifle.damage
    if (head) damage *= this.rifle.headMult
    else if (part === 'legs') damage *= 0.72
    else if (part === 'pelvis') damage *= 0.9
    const result = enemy.damage(damage, part)
    const dist = this.player.position.distanceTo(enemy.root.position)
    this.missionStats.hits++
    this.profile.hits++
    this.effects.blood(point, direction)
    this.audio.hit(head)
    if (head || result.killed) this.showHitmarker(true, result.killed)
    else this.showHitmarker(false, false)
    this.missionStats.longest = Math.max(this.missionStats.longest, dist)
    this.profile.longestShot = Math.max(this.profile.longestShot, dist)
    if (result.killed) {
      this.onEnemyKilled(enemy, head, dist, point, bullet)
    } else {
      enemy.alertTo(this.player.position, true)
      enemy.stagger = 0.18
      this.notify(head ? 'HEAD HIT' : 'TARGET HIT', `${Math.round(damage)} DMG // ${Math.round(dist)} M`, '')
    }
  }

  onEnemyKilled (enemy, headshot, dist, point, bullet) {
    this.missionStats.kills++
    if (headshot) this.missionStats.headshots++
    this.profile.kills++
    if (headshot) this.profile.headshots++
    const xp = 100 + (headshot ? 60 : 0) + (dist > 200 ? 70 : 0)
    this.missionStats.xp += xp
    this.audio.kill()
    const title = enemy.tag === 'hvt' ? 'HIGH VALUE TARGET' : headshot ? 'HEADSHOT' : 'TARGET DOWN'
    this.showKillBanner(title, `${enemy.name} // ${Math.round(dist)} M // +${xp} XP`)
    this.notify(title, `${Math.round(dist)} M · +${xp} XP`, 'xp')
    this.effects.blood(point, bullet ? bullet.vel.clone().normalize() : new THREE.Vector3(0, 1, 0))
    this.alertEnemiesNear(enemy.root.position, 65)
    this.checkObjectivesNow()
    if ((headshot || dist > 175) && !this.killcam && enemy.tag !== 'hvt' || (headshot && enemy.tag === 'hvt')) {
      this.triggerKillcam(bullet ? bullet.origin : this.camera.position.clone(), point, headshot, dist)
    } else if (headshot) {
      this.triggerKillcam(bullet ? bullet.origin : this.camera.position.clone(), point, true, dist)
    }
  }

  hitWorld (hit, point, direction) {
    const t = hit.type
    if (hit.destructibleId) {
      const result = this.world.damageDestructible(hit.destructibleId, this.rifle.damage * 1.25)
      if (result?.destroyed) {
        this.destroyDestructible(result.item, result.point)
      } else if (result) {
        this.effects.dust(point, hit.normal, 0.8)
        if (result.item.explosive) this.effects.sparksBurst(point)
      }
      this.audio.impact(this.player.position.distanceTo(point))
      this.effects.impactDecal(point, hit.normal)
      return
    }
    this.effects.dust(point, hit.normal, t === 'terrain' ? 0.6 : 0.95)
    this.effects.impactDecal(point, hit.normal)
    this.effects.sparksBurst(point, 0xd4b789)
    this.audio.impact(this.player.position.distanceTo(point))
  }

  destroyDestructible (item, point) {
    this.missionStats.destroyed++
    if (item.explosive) {
      this.effects.explosion(point)
      this.audio.explosion(this.player.position.distanceTo(point))
      this.cameraShake = Math.max(this.cameraShake, 0.45)
      this.screenFlash = Math.max(this.screenFlash, 0.42)
      for (const e of this.enemies) {
        if (!e.alive) continue
        const d = e.root.position.distanceTo(point)
        if (d < 14) {
          const res = e.damage(130 * (1 - d / 18), 'torso')
          if (res.killed) this.onEnemyKilled(e, false, d, e.root.position.clone(), null)
        }
      }
      this.alertEnemiesNear(point, 240)
    } else {
      this.effects.dust(point, new THREE.Vector3(0, 1, 0), 2)
      this.effects.sparksBurst(point, 0xc4a472)
      this.audio.impact(this.player.position.distanceTo(point))
    }
    this.notify(item.explosive ? 'TARGET DESTROYED' : 'OBJECT DESTROYED', item.label, 'xp')
    this.missionStats.xp += 150
    this.checkObjectivesNow()
  }

  checkObjectivesNow () {
    if (!this.objectives) return
    for (const obj of this.objectives) {
      if (obj.status !== 'active') continue
      if (obj.type === 'eliminate') {
        const e = this.enemies.find(x => x.tag === obj.target)
        if (e && !e.alive) this.completeObjective(obj)
      } else if (obj.type === 'destroy') {
        const d = this.world.destructibles.get(obj.target)
        if (d && !d.alive) this.completeObjective(obj)
      } else if (obj.type === 'eliminate_count') {
        if (this.missionStats.kills >= obj.count) this.completeObjective(obj)
      }
    }
  }

  showHitmarker (head, kill) {
    const el = $('hitmarker')
    el.classList.remove('show', 'head', 'kill')
    void el.offsetWidth
    el.classList.add('show')
    if (head) el.classList.add('head')
    if (kill) el.classList.add('kill')
    $('crosshair').classList.add('hit')
    setTimeout(() => $('crosshair').classList.remove('hit'), 120)
  }

  showKillBanner (title, sub) {
    const el = $('kill-banner')
    el.innerHTML = `<strong>${title}</strong><span>${sub}</span>`
    el.classList.add('show')
    clearTimeout(this.killBannerTimer)
    this.killBannerTimer = setTimeout(() => el.classList.remove('show'), 2100)
  }

  triggerKillcam (origin, hit, headshot, dist) {
    if (this.killcam) return
    this.setAiming(false)
    this.aiming = false
    const dir = hit.clone().sub(origin).normalize()
    const side = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize()
    if (side.lengthSq() < 0.01) side.set(1, 0, 0)
    this.killcam = {
      t: 0,
      duration: 3.55,
      origin: origin.clone(),
      hit: hit.clone(),
      dir,
      side: side.multiplyScalar(Math.random() > 0.5 ? 1 : -1),
      headshot,
      dist,
      impacted: false,
      tracerLine: null,
      bulletSprite: null,
      lastTrail: origin.clone()
    }
    const geo = new THREE.BufferGeometry().setFromPoints([origin, origin])
    const mat = new THREE.LineBasicMaterial({ color: 0xffd18a, transparent: true, opacity: 0.86, blending: THREE.AdditiveBlending, depthWrite: false })
    const line = new THREE.Line(geo, mat)
    line.frustumCulled = false
    line.renderOrder = 20
    this.scene.add(line)
    this.killcam.tracerLine = line
    const spriteMat = new THREE.SpriteMaterial({ map: this.effects?.flashTexture || null, color: 0xffd59b, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false })
    const sprite = new THREE.Sprite(spriteMat)
    sprite.scale.set(0.46, 0.46, 1)
    sprite.renderOrder = 21
    this.scene.add(sprite)
    this.killcam.bulletSprite = sprite
    this.killcam.camPos = this.camera.position.clone()
    if (this.markers) for (const sprite of this.markers.values()) sprite.visible = false
    $('interaction-prompt').classList.add('hidden')
    document.body.classList.add('killcam')
    $('hud').classList.add('cine')
    $('scope-overlay').classList.add('hidden')
    $('killcam-caption').classList.remove('hidden')
    $('kc-title').textContent = headshot ? 'CRITICAL SHOT' : 'LONG RANGE KILL'
    $('kc-sub').textContent = `${Math.round(dist)} M · ${headshot ? 'HEADSHOT' : 'CONFIRMED KILL'}`
    this.camera.fov = 38
    this.camera.updateProjectionMatrix()
    this.audio.suppressedShot()
    if (this.viewModel) this.viewModel.visible = false
  }

  updateKillcam (dt) {
    const k = this.killcam
    if (!k) return
    k.t += dt
    const total = k.duration
    const t = clamp(k.t / total, 0, 1)
    const flyT = clamp(t / 0.78, 0, 1)
    const eased = 1 - Math.pow(1 - flyT, 3)
    const bulletPos = k.origin.clone().addScaledVector(k.dir, k.origin.distanceTo(k.hit) * eased)
    const cameraRight = k.side
    const camDist = 4.5 - Math.sin(flyT * Math.PI) * 1.1
    const back = k.dir.clone().multiplyScalar(-1.4)
    const targetCam = bulletPos.clone().addScaledVector(cameraRight, camDist).addScaledVector(new THREE.Vector3(0, 1, 0), 1.6 + Math.sin(t * 5) * 0.18).add(back)
    if (k.t < dt * 1.5) {
      this.killcam.camPos.copy(targetCam)
    } else {
      this.killcam.camPos.lerp(targetCam, Math.min(1, dt * 18))
    }
    this.camera.position.copy(this.killcam.camPos)
    const lookAt = bulletPos.clone().add(k.dir.clone().multiplyScalar(1.2))
    this.camera.lookAt(lookAt)
    this.killcam.bulletSprite.position.copy(bulletPos)
    this.killcam.bulletSprite.material.opacity = 0.9
    const trailStart = bulletPos.clone().addScaledVector(k.dir, -Math.max(1.4, k.origin.distanceTo(k.hit) * 0.025))
    k.tracerLine.geometry.setFromPoints([trailStart, bulletPos])
    k.tracerLine.geometry.attributes.position.needsUpdate = true
    if (flyT >= 0.995 && !k.impacted) {
      k.impacted = true
      this.effects.blood(k.hit, k.dir)
      this.effects.sparksBurst(k.hit, 0xffd38d)
      this.effects.flash(k.hit, 1.2, 0.16)
      this.cameraShake = 0.2
    }
    for (const e of this.enemies) {
      if (!e.alive) e.update(dt * 0.38, this.player, this.world, {})
    }
    if (k.t > total - 0.55) {
      $('killcam-caption').style.opacity = String(clamp((total - k.t) / 0.55, 0, 1))
    }
    if (k.t >= total) {
      this.camera.position.set(this.player.position.x, this.player.position.y + this.player.eyeHeight, this.player.position.z)
      this.camera.fov = this.aiming ? 66 / this.scopeZoom : 64
      this.camera.updateProjectionMatrix()
      if (k.tracerLine) {
        this.scene.remove(k.tracerLine)
        k.tracerLine.geometry.dispose()
        k.tracerLine.material.dispose()
      }
      if (k.bulletSprite) {
        this.scene.remove(k.bulletSprite)
        k.bulletSprite.material.dispose()
      }
      $('killcam-caption').classList.add('hidden')
      $('killcam-caption').style.opacity = ''
      document.body.classList.remove('killcam')
      $('hud').classList.remove('cine')
      if (this.viewModel) this.viewModel.visible = true
      this.killcam = null
      this.updateMobileZoom()
    }
  }

  updateEnemies (dt) {
    const playerState = {
      position: this.player.position,
      head: this.player.head,
      crouched: this.player.crouched,
      moving: this.player.moving,
      sprinting: this.player.sprinting
    }
    for (const enemy of this.enemies) {
      enemy.update(dt, playerState, this.world, {
        onAlert: e => this.onEnemyAlert(e),
        onShoot: (e, origin, target, damage, accuracy, distance) => this.onEnemyShoot(e, origin, target, damage, accuracy, distance)
      })
    }
  }

  onEnemyAlert (enemy) {
    if (!this.alerted) {
      this.alerted = true
      this.audio.alert()
      this.notify('COMPROMISED', 'Hostile patrol has eyes on you', 'warn')
    }
    if (this.missionElapsed - (this.missionStats.lastAlert || -20) > 4) {
      this.missionStats.alerts++
      this.missionStats.lastAlert = this.missionElapsed
    }
    for (const other of this.enemies) {
      if (other === enemy || !other.alive || other.state === 'alert') continue
      if (other.root.position.distanceTo(enemy.root.position) < 66) other.alertTo(enemy.lastKnown)
    }
  }

  updateObjectives (dt) {
    if (!this.objectives) return
    let changed = false
    for (const obj of this.objectives) {
      if (obj.status === 'locked') {
        const ready = (obj.requires || []).every(id => this.objectives.find(o => o.id === id)?.status === 'complete')
        if (ready) {
          obj.status = 'active'
          changed = true
          this.notify('NEW OBJECTIVE', obj.label, 'xp')
          this.audio.objective()
        }
        continue
      }
      if (obj.status !== 'active') continue
      if (obj.type === 'reach') {
        const d = Math.hypot(this.player.position.x - obj.pos[0], this.player.position.z - obj.pos[1])
        if (d < obj.radius) this.completeObjective(obj)
      } else if (obj.type === 'eliminate') {
        const e = this.enemies.find(x => x.tag === obj.target)
        if (e && !e.alive) this.completeObjective(obj)
      } else if (obj.type === 'destroy') {
        const d = this.world.destructibles.get(obj.target)
        if (d && !d.alive) this.completeObjective(obj)
      } else if (obj.type === 'eliminate_count') {
        if (this.missionStats.kills >= obj.count) this.completeObjective(obj)
      } else if (obj.type === 'survive') {
        obj.progress += dt
        if (obj.progress >= obj.seconds) this.completeObjective(obj)
      } else if (obj.type === 'interact') {
        const d = Math.hypot(this.player.position.x - obj.pos[0], this.player.position.z - obj.pos[1])
        const near = d < obj.radius + 3.2
        if (near && this.interactHolding && !this.aiming) {
          obj.progress += dt
          if (obj.progress >= 1.25) this.completeObjective(obj)
        } else {
          obj.progress = Math.max(0, obj.progress - dt * 0.65)
        }
        this.updateInteractionPrompt(near ? obj : null)
      }
    }
    if (changed) {
      this.updateObjectiveHud()
      this.hudDirty = true
    }
    if (!this.pendingMissionComplete && this.objectives.every(o => o.status === 'complete')) {
      this.pendingMissionComplete = true
      this.missionCompleteTimer = 1.4
      this.notify('OBJECTIVES COMPLETE', 'Extraction confirmed — mission accomplished', 'good')
    }
    if (this.pendingMissionComplete) {
      this.missionCompleteTimer -= dt
      if (this.missionCompleteTimer <= 0) this.completeMission()
    }
  }

  updateInteractionPrompt (obj) {
    const prompt = $('interaction-prompt')
    if (!obj) {
      prompt.classList.add('hidden')
      $('interact-fill').style.width = '0%'
      return
    }
    prompt.classList.remove('hidden')
    $('interact-label').textContent = obj.label.toUpperCase()
    $('interact-fill').style.width = `${clamp(obj.progress / 1.25, 0, 1) * 100}%`
  }

  completeObjective (obj) {
    if (!obj || obj.status === 'complete') return
    obj.status = 'complete'
    obj.progress = obj.seconds || 0
    this.missionStats.xp += 220
    this.audio.objective()
    this.notify('OBJECTIVE COMPLETE', obj.label, 'good')
    if (obj.type === 'interact') this.missionStats.intel++
    this.updateObjectiveHud()
    this.hudDirty = true
    this.checkObjectivesNow()
  }

  updateMarkers (dt) {
    if (!this.markers) return
    const t = this.animateTime
    for (const obj of this.objectives) {
      const sprite = this.markers.get(obj.id)
      if (!sprite) continue
      let pos = null
      if (obj.type === 'eliminate') {
        const e = this.enemies.find(x => x.tag === obj.target)
        if (e && e.alive) pos = new THREE.Vector3(e.root.position.x, e.root.position.y + 2.45, e.root.position.z)
      } else if (obj.type === 'destroy') {
        const d = this.world.destructibles.get(obj.target)
        if (d && d.alive) pos = new THREE.Vector3(d.x, d.y + d.h + 1.9, d.z)
      } else if (obj.type === 'reach' || obj.type === 'interact') {
        pos = new THREE.Vector3(obj.pos[0], this.world.height(obj.pos[0], obj.pos[1]) + 2.7, obj.pos[1])
      }
      const visible = this.state === 'playing' && obj.status === 'active' && !!pos && !this.killcam
      sprite.visible = visible
      if (!visible) continue
      sprite.position.copy(pos)
      const pulse = 4.6 + Math.sin(t * (obj.type === 'eliminate' ? 4.5 : 2.8)) * 0.35
      sprite.scale.set(pulse, pulse, 1)
      sprite.material.opacity = 0.72 + Math.sin(t * 3.2) * 0.16
    }
  }

  updateHUD (dt) {
    if (!this.player) return
    this.hudAccum += dt
    this.mapAccum += dt
    const p = this.player
    if (this.hudAccum > 0.075) {
      this.hudAccum = 0
      $('health-fill').style.width = clamp(p.health, 0, 100) + '%'
      $('stamina-fill').style.width = clamp(p.stamina, 0, 100) + '%'
      $('health-number').textContent = Math.round(p.health)
      $('ammo').textContent = String(this.ammo).padStart(2, '0')
      $('ammo-mag').textContent = String(this.rifle.magazine).padStart(2, '0')
      $('scope-ammo').textContent = `${String(this.ammo).padStart(2, '0')} / ${String(this.rifle.magazine).padStart(2, '0')}`
      $('stance-icon').textContent = p.crouched ? 'CROUCHED' : p.sprinting ? 'SPRINTING' : 'STANDING'
      $('stealth-tag').textContent = this.alerted ? 'ENGAGED' : 'STEALTH'
      $('stealth-tag').style.color = this.alerted ? '#df8a7c' : ''
      $('hud-time').textContent = fmtTime(this.missionElapsed)
      $('range-tag').textContent = this.currentRange ? `${Math.round(this.currentRange)} M` : '-- M'
      this.updateScopeReadout()
      this.updateThreat()
      this.updateObjectiveDistances()
      if (this.mapAccum > 0.13) {
        this.mapAccum = 0
        this.drawCompass()
        this.drawMinimap()
      }
    }
    const spread = this.aiming ? 0 : 3 + (p.moving ? 4 : 0) + (p.sprinting ? 4 : 0) + (this.reloading ? 4 : 0)
    const chs = document.querySelectorAll('#crosshair .ch')
    if (chs.length === 4) {
      chs[0].style.transform = `translateY(${-spread}px)`
      chs[1].style.transform = `translateY(${spread}px)`
      chs[2].style.transform = `translateX(${-spread}px)`
      chs[3].style.transform = `translateX(${spread}px)`
    }
    this.computeRangefinder()
  }

  updateScopeReadout () {
    if (!this.scope) return
    $('scope-zoom').textContent = `${this.scopeZoom.toFixed(1)}×`
    $('scope-range').textContent = this.currentRange ? `${Math.round(this.currentRange)} M` : '--- M'
    $('scope-zero').textContent = `${this.zeroDistance} M`
    const speed = this.world ? this.world.wind.length() : 0
    const heading = ((-this.player.yaw * 180 / Math.PI) % 360 + 360) % 360
    const windHeading = (bearingDeg(this.world?.wind.x || 0, this.world?.wind.z || 0)) % 360
    let rel = windHeading - heading
    while (rel > 180) rel -= 360
    while (rel < -180) rel += 360
    const comp = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(windHeading / 45) % 8]
    $('scope-wind').textContent = `${speed.toFixed(1)} M/S ${comp}`
    $('scope-wind-arrow').style.transform = `translateX(-50%) rotate(${rel}deg)`
    $('scope-name').textContent = this.scope.name
    const level = this.scopeZoom <= this.scope.minZoom + 0.1 ? 'MIN' : this.scopeZoom >= this.scope.maxZoom - 0.1 ? 'MAX' : 'OPTIC'
    $('scope-wind-arrow').title = level
    $('mobile-zoom-val').textContent = `${this.scopeZoom.toFixed(0)}×`
  }

  updateThreat () {
    let maxSusp = 0
    let compromised = false
    let searching = false
    for (const e of this.enemies) {
      if (!e.alive) continue
      maxSusp = Math.max(maxSusp, e.suspicion)
      if (e.state === 'alert') {
        searching = true
        if (e.visibleToPlayer) compromised = true
      }
    }
    let label = 'UNDETECTED'
    if (compromised) label = 'COMPROMISED'
    else if (searching) label = 'SEARCHING'
    else if (maxSusp > 0.12) label = 'SUSPICIOUS'
    $('threat-label').textContent = label
    const bars = $('threat-bars')
    if (bars.children.length !== 5) bars.innerHTML = '<i></i><i></i><i></i><i></i><i></i>'
    const lit = compromised ? 5 : Math.ceil(clamp(maxSusp, 0, 1) * 5)
    for (let i = 0; i < 5; i++) bars.children[i].classList.toggle('on', i < lit)
    const meter = $('threat-meter')
    meter.classList.toggle('compromised', compromised)
    if (compromised) bars.querySelectorAll('i').forEach(i => i.style.background = 'var(--red)')
    else bars.querySelectorAll('i').forEach(i => i.style.background = '')
    $('stealth-tag').textContent = compromised ? 'COMPROMISED' : searching ? 'HUNTED' : 'STEALTH'
  }

  getObjectivePosition (obj) {
    if (obj.type === 'eliminate') {
      const e = this.enemies.find(x => x.tag === obj.target)
      return e ? e.root.position : null
    }
    if (obj.type === 'destroy') {
      const d = this.world.destructibles.get(obj.target)
      return d ? new THREE.Vector3(d.x, d.y, d.z) : null
    }
    if (obj.type === 'reach' || obj.type === 'interact') return new THREE.Vector3(obj.pos[0], this.world.height(obj.pos[0], obj.pos[1]), obj.pos[1])
    return null
  }

  updateObjectiveDistances () {
    const items = $('objective-list').querySelectorAll('.obj-item')
    if (items.length !== this.objectives.length) { this.updateObjectiveHud(); return }
    for (let i = 0; i < this.objectives.length; i++) {
      const obj = this.objectives[i]
      const item = items[i]
      let distText = ''
      if (obj.status === 'active') {
        if (obj.type === 'eliminate_count') distText = `${Math.min(this.missionStats.kills, obj.count)}/${obj.count}`
        else if (obj.type === 'survive') distText = `${Math.max(0, Math.ceil(obj.seconds - obj.progress))}S`
        else {
          const pos = this.getObjectivePosition(obj)
          if (pos) {
            const d = Math.hypot(pos.x - this.player.position.x, pos.z - this.player.position.z)
            distText = `${Math.round(d)} M`
          }
        }
      }
      if (item.querySelector('.obj-distance')?.textContent !== distText) item.querySelector('.obj-distance').textContent = distText
    }
  }

  updateObjectiveHud () {
    if (!this.objectives) return
    const list = $('objective-list')
    list.innerHTML = this.objectives.map(obj => {
      const cls = obj.status === 'complete' ? 'complete' : obj.status === 'active' ? 'active' : 'locked'
      return `<div class="obj-item ${cls}"><span class="box"></span><span>${obj.label}</span><span class="obj-distance"></span></div>`
    }).join('')
    this.updateObjectiveDistances()
  }

  drawCompass () {
    const c = $('compass')
    if (!c) return
    const ctx = c.getContext('2d')
    const w = c.width
    const h = c.height
    ctx.clearRect(0, 0, w, h)
    const heading = ((-this.player.yaw * 180 / Math.PI) % 360 + 360) % 360
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    for (let d = -52; d <= 52; d += 5) {
      const deg = (heading + d + 360) % 360
      const x = w / 2 + d * (w / 104)
      const major = Math.abs(deg % 45) < 2.5
      ctx.strokeStyle = major ? 'rgba(230,225,209,.62)' : 'rgba(210,215,205,.22)'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(x, h - (major ? 14 : 9))
      ctx.lineTo(x, h - 4)
      ctx.stroke()
      if (major) {
        const labels = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' }
        const key = Math.round(deg / 45) * 45 % 360
        ctx.fillStyle = key === 0 ? '#e6a847' : 'rgba(213,214,202,.72)'
        ctx.font = key === 0 ? 'bold 11px monospace' : '9px monospace'
        ctx.fillText(labels[key], x, 13)
      }
    }
    ctx.fillStyle = 'rgba(230,168,71,.72)'
    for (const obj of this.objectives) {
      if (obj.status !== 'active') continue
      const pos = this.getObjectivePosition(obj)
      if (!pos) continue
      const b = bearingDeg(pos.x - this.player.position.x, pos.z - this.player.position.z)
      let rel = b - heading
      while (rel > 180) rel -= 360
      while (rel < -180) rel += 360
      if (Math.abs(rel) < 52) {
        const x = w / 2 + rel * (w / 104)
        ctx.beginPath()
        ctx.moveTo(x, 2)
        ctx.lineTo(x - 4, 7)
        ctx.lineTo(x + 4, 7)
        ctx.closePath()
        ctx.fill()
      }
    }
    $('heading').textContent = String(Math.round(heading)).padStart(3, '0')
  }

  drawMinimap () {
    const c = $('minimap')
    if (!c || !this.player) return
    const ctx = c.getContext('2d')
    const s = c.width
    const range = 285
    const mx = x => s / 2 + x / range * s * 0.5
    const mz = z => s / 2 + z / range * s * 0.5
    ctx.clearRect(0, 0, s, s)
    ctx.fillStyle = 'rgba(5,12,10,.86)'
    ctx.fillRect(0, 0, s, s)
    const grd = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s * 0.7)
    grd.addColorStop(0, 'rgba(44,71,56,.18)')
    grd.addColorStop(1, 'rgba(5,12,10,0)')
    ctx.fillStyle = grd
    ctx.fillRect(0, 0, s, s)
    ctx.strokeStyle = 'rgba(128,155,137,.1)'
    ctx.lineWidth = 1
    for (let i = -3; i <= 3; i++) {
      ctx.beginPath(); ctx.moveTo(s / 2 + i * s / 7, 0); ctx.lineTo(s / 2 + i * s / 7, s); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(0, s / 2 + i * s / 7); ctx.lineTo(s, s / 2 + i * s / 7); ctx.stroke()
    }
    const road = [[0, 226], [0, 140], [0, 2], [0, -76], [22, -130], [92, -150], [160, -158]]
    ctx.strokeStyle = 'rgba(173,151,113,.32)'
    ctx.lineWidth = 3
    ctx.beginPath()
    road.forEach(([x, z], i) => { if (i === 0) ctx.moveTo(mx(x), mz(z)); else ctx.lineTo(mx(x), mz(z)) })
    ctx.stroke()
    ctx.fillStyle = 'rgba(102,127,105,.24)'
    for (const f of this.world.mapFeatures || []) {
      if (f.type === 'building' || f.type === 'village' || f.type === 'base') {
        ctx.fillRect(mx(f.x - f.w / 2), mz(f.z - f.h / 2), (f.w / range) * s * 0.5, (f.h / range) * s * 0.5)
      }
    }
    for (const obj of this.objectives) {
      if (obj.status !== 'active') continue
      const pos = this.getObjectivePosition(obj)
      if (!pos) continue
      const x = mx(pos.x)
      const y = mz(pos.z)
      ctx.strokeStyle = '#e6a847'
      ctx.fillStyle = 'rgba(230,168,71,.3)'
      ctx.lineWidth = 2
      ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(x - 8, y); ctx.lineTo(x + 8, y); ctx.moveTo(x, y - 8); ctx.lineTo(x, y + 8); ctx.stroke()
    }
    for (const e of this.enemies) {
      if (!e.alive) continue
      const d = this.player.position.distanceTo(e.root.position)
      if (e.state !== 'alert' && !e.visibleToPlayer && d > 55) continue
      ctx.fillStyle = '#e76d5b'
      ctx.beginPath(); ctx.arc(mx(e.root.position.x), mz(e.root.position.z), 3.2, 0, Math.PI * 2); ctx.fill()
    }
    const px = mx(this.player.position.x)
    const py = mz(this.player.position.z)
    ctx.save()
    ctx.translate(px, py)
    ctx.rotate(-this.player.yaw)
    ctx.fillStyle = '#f1dfb4'
    ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(5, 5); ctx.lineTo(0, 3); ctx.lineTo(-5, 5); ctx.closePath(); ctx.fill()
    ctx.restore()
    ctx.strokeStyle = 'rgba(230,168,71,.35)'
    ctx.lineWidth = 1
    ctx.beginPath(); ctx.arc(px, py, 12, 0, Math.PI * 2); ctx.stroke()
    $('minimap-coord').textContent = `${(46.3 + this.player.position.z * 0.0002).toFixed(2)} / ${(13.7 + this.player.position.x * 0.0002).toFixed(2)}`
  }

  computeRangefinder () {
    if (!this.player || this.state !== 'playing') return
    if (!this.aiming && this.hudAccum !== 0) return
    const origin = this.camera.position.clone()
    const dir = new THREE.Vector3()
    this.camera.getWorldDirection(dir)
    let best = Infinity
    for (const e of this.enemies) {
      if (!e.alive) continue
      for (const sp of e.hitSpheres) {
        const to = sp.center.clone().sub(origin)
        const t = to.dot(dir)
        if (t <= 0) continue
        const closest = origin.clone().addScaledVector(dir, t)
        if (closest.distanceTo(sp.center) < sp.radius + 0.16) best = Math.min(best, t)
      }
    }
    const end = origin.clone().addScaledVector(dir, 950)
    const hit = this.world.raySegment(origin, end)
    if (hit) best = Math.min(best, origin.distanceTo(hit.point))
    this.currentRange = best < 949 ? best : null
  }

  updateScreenFx (dt) {
    this.screenFlash = Math.max(0, this.screenFlash - dt * 3.7)
    this.damageFlash = Math.max(0, this.damageFlash - dt * 1.45)
    $('flash-fx').style.opacity = String(clamp(this.screenFlash * 0.7, 0, 0.65))
    let lowHealth = 0
    if (this.player && this.player.health > 0 && this.player.health < 35 && this.state === 'playing') {
      lowHealth = (0.12 + (Math.sin(this.animateTime * 4) * 0.5 + 0.5) * 0.16) * (1 - this.player.health / 35)
    }
    $('damage-vignette').style.opacity = String(clamp(this.damageFlash * 0.9 + lowHealth, 0, 1))
  }

  updateFps (dt) {
    this.fpsAccum += dt
    this.fpsFrames++
    if (this.fpsAccum >= 0.5) {
      this.fps = Math.round(this.fpsFrames / this.fpsAccum)
      this.fpsAccum = 0
      this.fpsFrames = 0
      $('fps').textContent = `${this.fps} FPS`
      if (!$('settings-menu').classList.contains('hidden')) {
        $('settings-fps').textContent = `${this.fps} FPS`
        $('settings-renderer').textContent = `WEBGL 2 / ${this.quality.label} PRESET / DPR ${this.pixelRatio().toFixed(2)}`
      }
      if (this.state === 'playing') {
        if (this.fps < 27) this.lowFpsTime += 0.5
        else this.lowFpsTime = Math.max(0, this.lowFpsTime - 0.25)
        if (this.lowFpsTime > 4 && this.adaptiveRatio > 0.62) {
          this.adaptiveRatio = Math.max(0.62, this.adaptiveRatio - 0.08)
          this.renderer.setPixelRatio(this.pixelRatio())
          this.lowFpsTime = 0
        } else if (this.fps > 55 && this.adaptiveRatio < 1) {
          this.adaptiveRatio = Math.min(1, this.adaptiveRatio + 0.025)
          this.renderer.setPixelRatio(this.pixelRatio())
        }
      }
    }
  }

  notify (title, sub = '', kind = '') {
    const feed = $('notification-feed')
    if (!feed) return
    const el = document.createElement('div')
    el.className = 'notification ' + kind
    el.innerHTML = `<strong>${title}</strong><small>${sub}</small>`
    feed.prepend(el)
    while (feed.children.length > 5) feed.lastElementChild.remove()
    setTimeout(() => {
      el.classList.add('out')
      setTimeout(() => el.remove(), 380)
    }, 4600)
  }

  showToast (text, kind = '') {
    const layer = $('toast-layer')
    const el = document.createElement('div')
    el.className = 'toast ' + kind
    el.textContent = text
    layer.appendChild(el)
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .35s'; setTimeout(() => el.remove(), 350) }, 2800)
  }

  showTutorial () {
    if (!this.profile.settings.showTutorial) return
    const toast = $('tutorial-toast')
    $('tutorial-text').textContent = this.isTouch
      ? 'Left joystick to move · drag to look · AIM then FIRE · R reload · USE to interact'
      : 'WASD to move · Right mouse to scope · Left mouse to fire · R reload · F interact · Shift steady/sprint'
    toast.classList.add('show')
    clearTimeout(this.tutorialTimer)
    this.tutorialTimer = setTimeout(() => toast.classList.remove('show'), 11000)
  }

  updateOrientation () {
    const hint = $('orientation-hint')
    const portrait = window.innerHeight > window.innerWidth
    hint.classList.toggle('hidden', !(this.isTouch && portrait && this.state === 'playing'))
  }

  completeMission () {
    if (this.state !== 'playing') return
    this.state = 'debrief'
    this.pendingMissionComplete = false
    if (this.killcam) {
      if (this.killcam.tracerLine) this.scene.remove(this.killcam.tracerLine)
      if (this.killcam.bulletSprite) this.scene.remove(this.killcam.bulletSprite)
      this.killcam = null
    }
    this.setAiming(false)
    if (document.pointerLockElement) document.exitPointerLock()
    this.audio.missionComplete()
    setTimeout(() => this.audio.stopAmbience(), 2200)
    const rankBefore = rankForXp(this.profile.xp)
    const accuracy = this.accuracy()
    const stars = 1 + (this.missionStats.alerts <= 2 ? 1 : 0) + (accuracy >= 42 ? 1 : 0)
    const stealthBonus = this.missionStats.alerts === 0 ? 300 : 0
    const accuracyBonus = accuracy >= 50 ? 150 : 0
    const totalXp = this.mission.xp + this.missionStats.xp + stealthBonus + accuracyBonus
    this.profile.xp += totalXp
    const prev = this.profile.missions[this.mission.id]
    this.profile.missions[this.mission.id] = {
      stars: Math.max(prev?.stars || 0, stars),
      bestTime: Math.min(prev?.bestTime || Infinity, this.missionElapsed),
      bestAccuracy: Math.max(prev?.bestAccuracy || 0, accuracy),
      completed: true
    }
    saveProfile(this.profile)
    const afterRank = rankForXp(this.profile.xp)
    const next = nextRankXp(this.profile.xp)
    const floor = [0, ...RANK_XP.slice(1)][afterRank]
    const fill = this.profile.xp >= RANK_XP[RANK_XP.length - 1] ? 100 : clamp((this.profile.xp - floor) / Math.max(1, next - floor) * 100, 0, 100)
    $('debrief-code').textContent = this.mission.codename
    $('debrief-name').textContent = this.mission.name
    $('debrief-sub').textContent = this.missionStats.alerts === 0
      ? 'No alarm raised. No trail left behind. Command has the package. WELL DONE, GHOST.'
      : 'The operation is complete. The valley is quieter than it was. Extraction confirmed.'
    $('debrief-stars').innerHTML = [0, 1, 2].map(i => `<span class="${i < stars ? 'on' : ''}">★</span>`).join('')
    $('deb-kills').textContent = this.missionStats.kills
    $('deb-headshots').textContent = `${this.missionStats.headshots} headshots`
    $('deb-accuracy').textContent = `${accuracy}%`
    $('deb-shots').textContent = `${this.missionStats.hits} / ${this.missionStats.shots} shots`
    $('deb-longest').textContent = `${Math.round(this.missionStats.longest)} M`
    $('deb-time').textContent = fmtTime(this.missionElapsed)
    $('deb-alerts').textContent = `${this.missionStats.alerts} ALERTS`
    $('deb-xp').textContent = `+${totalXp.toLocaleString()}`
    $('deb-xp-fill').style.width = fill + '%'
    $('deb-rankup').textContent = afterRank > rankBefore ? `PROMOTED — ${RANKS[afterRank]}` : `RANK ${afterRank + 1} · ${RANKS[afterRank]}`
    $('debrief').classList.remove('hidden')
    $('hud').classList.add('hidden')
    $('orientation-hint').classList.add('hidden')
    this.updateMenu()
    this.showDebriefToast = true
  }

  failMission (reason) {
    if (this.state !== 'playing') return
    this.state = 'failed'
    this.audio.fail()
    this.audio.stopAmbience()
    this.setAiming(false)
    if (document.pointerLockElement) document.exitPointerLock()
    $('fail-reason').textContent = reason
    $('fail-screen').classList.remove('hidden')
    $('hud').classList.add('hidden')
    $('pause-menu').classList.add('hidden')
    $('orientation-hint').classList.add('hidden')
  }

  onResize () {
    const w = window.innerWidth
    const h = window.innerHeight
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(w, h, false)
    this.renderer.setPixelRatio(this.pixelRatio())
    this.updateOrientation()
  }

  updateKillcamScreen () {}

  // __APPEND__
}

const game = new Ghostline()
window.__ghostline = game

