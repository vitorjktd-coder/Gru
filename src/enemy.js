import * as THREE from '../vendor/three/three.module.min.js'

const lerp = (a, b, t) => a + (b - a) * t
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const angleLerp = (a, b, t) => {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI
  if (d < -Math.PI) d += Math.PI * 2
  return a + d * t
}

const ENEMY_SKINS = [
  { uniform: 0x4b5138, vest: 0x353b2c, helmet: 0x2d3128, skin: 0x9b7356 },
  { uniform: 0x505443, vest: 0x383a2e, helmet: 0x30342c, skin: 0x8b634b },
  { uniform: 0x454b3c, vest: 0x313527, helmet: 0x292d26, skin: 0xa47c5d },
  { uniform: 0x565641, vest: 0x3b3c2c, helmet: 0x32342a, skin: 0x7f5b44 }
]

export class Enemy {
  constructor (scene, world, spawn) {
    this.scene = scene
    this.world = world
    this.spawn = spawn
    this.tag = spawn.tag
    this.name = spawn.name || 'HOSTILE'
    this.role = spawn.role || 'grunt'
    this.weaponType = spawn.weapon || 'rifle'
    this.health = spawn.health || 100
    this.maxHealth = this.health
    this.accuracy = spawn.accuracy ?? 0.3
    this.route = spawn.route || null
    this.speed = spawn.speed || 1.2
    this.stationary = !!spawn.station
    this.elevated = !!spawn.tower
    this.x = spawn.x
    this.z = spawn.z
    this.y = spawn.y ?? world.height(spawn.x, spawn.z)
    this.yaw = Math.random() * Math.PI * 2
    this.routeIndex = Math.max(0, Math.floor(Math.random() * (this.route?.length || 1)))
    this.routeDir = 1
    this.state = 'patrol'
    this.alive = true
    this.suspicion = 0
    this.aimTime = 0
    this.fireCooldown = 1.5 + Math.random() * 2.5
    this.searchTimer = 0
    this.alertCooldown = 0
    this.stagger = 0
    this.walkPhase = Math.random() * Math.PI * 2
    this.lastSeen = new THREE.Vector3()
    this.lastKnown = new THREE.Vector3()
    this.deathTime = 0
    this.deathDir = Math.random() > 0.5 ? 1 : -1
    this.muzzle = new THREE.Vector3()
    this.visibleToPlayer = false
    this.build()
  }

  build () {
    const palette = ENEMY_SKINS[Math.floor(Math.random() * ENEMY_SKINS.length)]
    const uniformMat = new THREE.MeshStandardMaterial({ color: palette.uniform, roughness: 0.94 })
    const vestMat = new THREE.MeshStandardMaterial({ color: palette.vest, roughness: 0.9 })
    const skinMat = new THREE.MeshStandardMaterial({ color: palette.skin, roughness: 0.88 })
    const bootMat = new THREE.MeshStandardMaterial({ color: 0x26241f, roughness: 0.95 })
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x1c1f1d, roughness: 0.55, metalness: 0.45 })
    const helmetMat = new THREE.MeshStandardMaterial({ color: palette.helmet, roughness: 0.8 })

    this.root = new THREE.Group()
    this.root.position.set(this.x, this.y, this.z)
    this.body = new THREE.Group()
    this.root.add(this.body)

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.67, 0.28), uniformMat)
    torso.position.y = 1.24
    torso.castShadow = true
    torso.receiveShadow = true
    this.body.add(torso)
    const vest = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.46, 0.34), vestMat)
    vest.position.y = 1.28
    vest.castShadow = true
    this.body.add(vest)
    const belt = new THREE.Mesh(new THREE.BoxGeometry(0.43, 0.1, 0.3), bootMat)
    belt.position.y = 0.93
    this.body.add(belt)

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.12, 7), skinMat)
    neck.position.y = 1.635
    this.body.add(neck)
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.145, 10, 8), skinMat)
    head.position.y = 1.79
    head.scale.set(0.9, 1.08, 1)
    head.castShadow = true
    this.head = head
    this.body.add(head)
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.175, 10, 7, 0, Math.PI * 2, 0, Math.PI / 2), helmetMat)
    helmet.position.y = 1.84
    helmet.scale.set(1, 0.72, 1.02)
    this.body.add(helmet)
    if (this.role === 'officer') {
      const beret = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.08, 10), new THREE.MeshStandardMaterial({ color: 0x6e2722, roughness: 0.85 }))
      beret.position.set(0.02, 1.93, 0)
      beret.rotation.z = -0.18
      this.body.add(beret)
    }

    this.legs = []
    for (const side of [-1, 1]) {
      const hip = new THREE.Group()
      hip.position.set(side * 0.14, 0.92, 0)
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.88, 0.19), uniformMat)
      leg.position.y = -0.4
      leg.castShadow = true
      hip.add(leg)
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.15, 0.3), bootMat)
      boot.position.set(0, -0.87, -0.06)
      hip.add(boot)
      this.body.add(hip)
      this.legs.push(hip)
    }

    this.arms = []
    for (const side of [-1, 1]) {
      const shoulder = new THREE.Group()
      shoulder.position.set(side * 0.31, 1.48, 0)
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.62, 0.15), uniformMat)
      arm.position.y = -0.28
      arm.castShadow = true
      shoulder.add(arm)
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.075, 6, 5), skinMat)
      hand.position.y = -0.62
      shoulder.add(hand)
      this.body.add(shoulder)
      this.arms.push(shoulder)
    }

    const backpack = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.42, 0.19), vestMat)
    backpack.position.set(0, 1.28, 0.23)
    this.body.add(backpack)

    this.rifle = new THREE.Group()
    const rifleBody = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.075, 0.9), metalMat)
    rifleBody.position.z = -0.2
    this.rifle.add(rifleBody)
    const rifleStock = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.16, 0.28), new THREE.MeshStandardMaterial({ color: 0x4a3a28, roughness: 0.9 }))
    rifleStock.position.set(0, -0.02, 0.28)
    this.rifle.add(rifleStock)
    const rifleScope = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.25, 7), metalMat)
    rifleScope.rotation.x = Math.PI / 2
    rifleScope.position.set(0, 0.095, -0.15)
    this.rifle.add(rifleScope)
    this.rifle.position.set(0.1, 1.28, -0.22)
    this.rifle.rotation.x = 0.02
    this.rifle.rotation.z = 0
    this.body.add(this.rifle)

    this.root.rotation.y = this.yaw
    this.scene.add(this.root)
  }

  get eyePosition () {
    return new THREE.Vector3(this.root.position.x, this.root.position.y + 1.72, this.root.position.z)
  }

  get chestPosition () {
    return new THREE.Vector3(this.root.position.x, this.root.position.y + 1.22, this.root.position.z)
  }

  get hitSpheres () {
    const p = this.root.position
    const forward = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw))
    return [
      { center: new THREE.Vector3(p.x, p.y + 1.78, p.z), radius: 0.16, part: 'head', mult: 1 },
      { center: new THREE.Vector3(p.x, p.y + 1.3, p.z), radius: 0.27, part: 'torso', mult: 1 },
      { center: new THREE.Vector3(p.x, p.y + 0.98, p.z), radius: 0.23, part: 'pelvis', mult: 0.8 },
      { center: new THREE.Vector3(p.x + forward.x * 0.05, p.y + 0.48, p.z + forward.z * 0.05), radius: 0.2, part: 'legs', mult: 0.62 }
    ]
  }

  update (dt, player, world, callbacks = {}) {
    if (!this.alive) {
      this.deathTime += dt
      const t = clamp(this.deathTime / 0.75, 0, 1)
      const ease = 1 - Math.pow(1 - t, 3)
      this.body.rotation.x = ease * -1.45 * this.deathDir
      this.body.position.y = -ease * 0.06
      this.root.position.y = this.y + Math.sin(ease * Math.PI) * 0.05 - ease * 0.05
      return
    }
    const p = this.root.position
    const dist = Math.hypot(player.position.x - p.x, player.position.z - p.z)
    const playerHead = player.head
    const crouchFactor = player.crouched ? 0.66 : 1
    const movingFactor = player.moving ? 1.1 : 1
    const weatherFactor = this.world.weather.snow ? 0.68 : this.world.weather.rain ? 0.78 : 1
    let viewRange = (this.role === 'sniper' ? 215 : 145) * crouchFactor * weatherFactor * (player.sprinting ? 1.1 : 1)
    if (this.state === 'alert') viewRange *= 1.12
    let sees = false
    if (dist < viewRange) {
      const toPlayer = new THREE.Vector3(player.position.x - p.x, 0, player.position.z - p.z).normalize()
      const forward = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw))
      const dot = toPlayer.dot(forward)
      if (dot > (dist < 18 ? -0.2 : 0.08) || this.state === 'alert') {
        const eye = this.eyePosition
        const target = playerHead.clone()
        target.y -= 0.18
        if (world.hasLineOfSight(eye, target)) {
          sees = true
          this.lastSeen.copy(player.position)
          this.lastKnown.copy(player.position)
        }
      }
    }
    this.visibleToPlayer = sees
    const spotRate = (this.role === 'sniper' ? 1.2 : 0.72) * (dist < 35 ? 2.2 : dist < 80 ? 1.3 : 0.72) * (player.crouched ? 0.55 : 1) * (player.moving ? 1.15 : 1)
    if (sees) this.suspicion = clamp(this.suspicion + dt * spotRate, 0, 1.4)
    else this.suspicion = clamp(this.suspicion - dt * 0.25, 0, 1.4)

    if (this.suspicion >= 0.72 && this.state !== 'alert') {
      this.state = 'alert'
      this.aimTime = 0
      this.fireCooldown = 0.9 + Math.random() * 1.0
      callbacks.onAlert?.(this)
      if (!this.alertCooldown) {
        this.alertCooldown = 5
      }
    }
    if (this.state === 'alert' && !sees) {
      this.searchTimer += dt
      if (this.searchTimer > 14) {
        this.state = 'patrol'
        this.suspicion = 0.45
        this.searchTimer = 0
      }
    } else if (this.state === 'alert') {
      this.searchTimer = 0
    }

    if (this.state === 'alert') {
      const targetYaw = Math.atan2(player.position.x - p.x, player.position.z - p.z)
      this.yaw = angleLerp(this.yaw, targetYaw, Math.min(1, dt * 5.5))
      this.aimTime += dt
      this.fireCooldown -= dt
      if (sees && this.aimTime > (this.role === 'sniper' ? 1.4 : 0.65) && this.fireCooldown <= 0 && dist < 260) {
        this.fireCooldown = this.role === 'sniper' ? 2.6 + Math.random() * 2.1 : 1.45 + Math.random() * 1.55
        this.aimTime = 0.5
        const muzzleWorld = new THREE.Vector3(p.x, p.y + 1.38, p.z).add(new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)).multiplyScalar(0.65))
        this.muzzle.copy(muzzleWorld)
        const shotTarget = playerHead.clone()
        const accuracy = this.accuracy * (dist > 150 ? 0.65 : dist > 80 ? 0.85 : 1) * (player.moving ? 0.72 : 1) * (player.crouched ? 0.78 : 1)
        callbacks.onShoot?.(this, muzzleWorld, shotTarget, this.role === 'sniper' ? 24 : 11, accuracy, dist)
        this.flash = 0.1
      }
    } else if (!this.stationary) {
      this.patrol(dt, world)
    }

    if (this.alertCooldown > 0) this.alertCooldown -= dt
    this.animate(dt, sees, dist)
  }

  patrol (dt, world) {
    if (!this.route || this.route.length < 2) {
      this.animate(dt, false, 0)
      return
    }
    const target = this.route[this.routeIndex]
    const dx = target[0] - this.x
    const dz = target[1] - this.z
    const d = Math.hypot(dx, dz)
    if (d < 0.7) {
      this.routeIndex += this.routeDir
      if (this.routeIndex >= this.route.length) {
        this.routeIndex = this.route.length - 2
        this.routeDir = -1
      } else if (this.routeIndex < 0) {
        this.routeIndex = 1
        this.routeDir = 1
      }
      return
    }
    const nx = dx / d
    const nz = dz / d
    this.x += nx * this.speed * dt
    this.z += nz * this.speed * dt
    if (!this.elevated) this.y = world.height(this.x, this.z)
    this.root.position.set(this.x, this.y, this.z)
    const targetYaw = Math.atan2(nx, nz)
    this.yaw = angleLerp(this.yaw, targetYaw, Math.min(1, dt * 3.6))
    this.walkPhase += dt * this.speed * 5.2
    this.root.rotation.y = this.yaw
  }

  animate (dt, aiming, dist) {
    this.root.rotation.y = this.yaw
    const speedFactor = aiming ? 1.5 : this.state === 'patrol' ? this.speed : 1
    if (!this.stationary && !aiming && this.state !== 'alert') {
      const swing = Math.sin(this.walkPhase) * 0.55
      this.legs[0].rotation.x = swing
      this.legs[1].rotation.x = -swing
      this.arms[0].rotation.x = -swing * 0.65
      this.arms[1].rotation.x = swing * 0.65
      this.body.position.y = Math.abs(Math.sin(this.walkPhase)) * 0.035
      this.body.rotation.z = Math.sin(this.walkPhase) * 0.025
      this.rifle.rotation.x = 0.25
    } else {
      this.legs[0].rotation.x *= 0.88
      this.legs[1].rotation.x *= 0.88
      this.arms[0].rotation.x = lerp(this.arms[0].rotation.x, -1.38, dt * 6)
      this.arms[1].rotation.x = lerp(this.arms[1].rotation.x, -1.2, dt * 6)
      this.body.position.y = lerp(this.body.position.y, 0, dt * 4)
      this.body.rotation.z *= 0.9
      this.rifle.rotation.x = lerp(this.rifle.rotation.x, -0.04, dt * 5)
      this.rifle.rotation.y = lerp(this.rifle.rotation.y, 0.04, dt * 5)
      this.rifle.position.y = lerp(this.rifle.position.y, 1.39, dt * 5)
    }
    if (this.flash > 0) this.flash -= dt
  }

  alertTo (position, force = false) {
    if (!this.alive) return
    if (this.state !== 'alert' || force) {
      this.state = 'alert'
      this.lastKnown.copy(position)
      this.suspicion = Math.max(this.suspicion, force ? 1.1 : 0.85)
      this.aimTime = 0.25
      this.fireCooldown = Math.min(this.fireCooldown, 1.2)
    }
  }

  damage (amount, part = 'torso') {
    if (!this.alive) return { killed: false, damage: 0 }
    const dealt = Math.min(this.health, amount)
    this.health -= amount
    this.stagger = 0.16
    if (this.health <= 0) {
      this.alive = false
      this.state = 'dead'
      this.deathTime = 0
      this.root.rotation.y = this.yaw
      return { killed: true, damage: dealt }
    }
    if (part !== 'head') this.suspicion = 1
    return { killed: false, damage: dealt }
  }

  dispose () {
    this.scene.remove(this.root)
    this.root.traverse(o => {
      if (o.geometry) o.geometry.dispose()
      if (o.material) {
        if (Array.isArray(o.material)) o.material.forEach(m => m.dispose())
        else o.material.dispose()
      }
    })
  }
}
