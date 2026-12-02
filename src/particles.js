import * as THREE from '../vendor/three/three.module.min.js'

function makeTexture (kind = 'soft') {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const ctx = c.getContext('2d')
  if (kind === 'smoke') {
    for (let i = 0; i < 34; i++) {
      const x = 64 + (Math.random() - 0.5) * 62
      const y = 64 + (Math.random() - 0.5) * 62
      const r = 12 + Math.random() * 28
      const g = ctx.createRadialGradient(x, y, 0, x, y, r)
      g.addColorStop(0, 'rgba(255,255,255,0.11)')
      g.addColorStop(1, 'rgba(255,255,255,0)')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, 128, 128)
    }
  } else {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
    g.addColorStop(0, 'rgba(255,255,255,1)')
    g.addColorStop(0.16, 'rgba(255,255,255,0.92)')
    g.addColorStop(0.46, 'rgba(255,255,255,0.34)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 128, 128)
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

export const PARTICLE_TEXTURES = {
  soft: makeTexture('soft'),
  smoke: makeTexture('smoke')
}

class ParticlePool {
  constructor (scene, max = 520, additive = false, texture = PARTICLE_TEXTURES.soft) {
    this.max = max
    this.cursor = 0
    this.positions = new Float32Array(max * 3)
    this.colors = new Float32Array(max * 3)
    this.sizes = new Float32Array(max)
    this.alphas = new Float32Array(max)
    this.vel = new Float32Array(max * 3)
    this.life = new Float32Array(max)
    this.maxLife = new Float32Array(max)
    this.gravity = new Float32Array(max)
    this.drag = new Float32Array(max)
    this.grow = new Float32Array(max)

    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3))
    geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3))
    geo.setAttribute('size', new THREE.BufferAttribute(this.sizes, 1))
    geo.setAttribute('alpha', new THREE.BufferAttribute(this.alphas, 1))
    this.geo = geo

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        map: { value: texture },
        uPixelRatio: { value: Math.min(2, window.devicePixelRatio || 1) }
      },
      vertexShader: `
        uniform float uPixelRatio;
        attribute float size;
        attribute float alpha;
        varying float vAlpha;
        varying vec3 vColor;
        void main() {
          vAlpha = alpha;
          vColor = color;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * uPixelRatio * (520.0 / max(1.0, -mv.z));
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform sampler2D map;
        varying float vAlpha;
        varying vec3 vColor;
        void main() {
          vec4 t = texture2D(map, gl_PointCoord);
          gl_FragColor = vec4(vColor, t.a * vAlpha);
          if (gl_FragColor.a < 0.006) discard;
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      vertexColors: true,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending
    })
    this.points = new THREE.Points(geo, mat)
    this.points.frustumCulled = false
    this.points.renderOrder = additive ? 8 : 7
    scene.add(this.points)
  }

  spawn (pos, vel, color, size, life, gravity = 0, drag = 0.6, grow = 0) {
    const i = this.cursor
    this.cursor = (this.cursor + 1) % this.max
    const i3 = i * 3
    this.positions[i3] = pos.x
    this.positions[i3 + 1] = pos.y
    this.positions[i3 + 2] = pos.z
    this.vel[i3] = vel.x
    this.vel[i3 + 1] = vel.y
    this.vel[i3 + 2] = vel.z
    this.colors[i3] = color.r
    this.colors[i3 + 1] = color.g
    this.colors[i3 + 2] = color.b
    this.sizes[i] = size
    this.alphas[i] = 1
    this.life[i] = life
    this.maxLife[i] = life
    this.gravity[i] = gravity
    this.drag[i] = drag
    this.grow[i] = grow
    this.dirty = true
  }

  update (dt) {
    let any = false
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue
      any = true
      this.life[i] -= dt
      const i3 = i * 3
      if (this.life[i] <= 0) {
        this.alphas[i] = 0
        this.sizes[i] = 0
        continue
      }
      const d = Math.exp(-this.drag[i] * dt)
      this.vel[i3] *= d
      this.vel[i3 + 1] = this.vel[i3 + 1] * d - this.gravity[i] * dt
      this.vel[i3 + 2] *= d
      this.positions[i3] += this.vel[i3] * dt
      this.positions[i3 + 1] += this.vel[i3 + 1] * dt
      this.positions[i3 + 2] += this.vel[i3 + 2] * dt
      this.sizes[i] = Math.max(0.001, this.sizes[i] + this.grow[i] * dt)
      const lifeRatio = this.life[i] / this.maxLife[i]
      this.alphas[i] = Math.min(1, lifeRatio * 1.7)
    }
    if (any) {
      this.geo.attributes.position.needsUpdate = true
      this.geo.attributes.color.needsUpdate = true
      this.geo.attributes.size.needsUpdate = true
      this.geo.attributes.alpha.needsUpdate = true
    }
  }
}

export class Effects {
  constructor (scene, quality = 1) {
    this.scene = scene
    this.quality = quality
    this.smoke = new ParticlePool(scene, Math.floor(520 * quality), false, PARTICLE_TEXTURES.smoke)
    this.sparks = new ParticlePool(scene, Math.floor(260 * quality), true, PARTICLE_TEXTURES.soft)
    this.tracers = []
    this.flashes = []
    this.decals = []
    this.lights = []
    this.tmp = new THREE.Vector3()
    this.flashTexture = PARTICLE_TEXTURES.soft
  }

  dust (point, normal = new THREE.Vector3(0, 1, 0), scale = 1) {
    const c = new THREE.Color(0x93876d)
    const n = Math.floor(9 * this.quality)
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3(
        (Math.random() - 0.5) * 3 + normal.x * 1.4,
        Math.random() * 2 + normal.y * 1.1,
        (Math.random() - 0.5) * 3 + normal.z * 1.4
      )
      const p = point.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.2, 0, (Math.random() - 0.5) * 0.2))
      this.smoke.spawn(p, v, c, (0.15 + Math.random() * 0.35) * scale, 1.2 + Math.random() * 1.4, -0.2, 1.4, 0.5 * scale)
    }
    this.sparks.burst(point, 3, 0xd9c59b, 0.05, 0.35)
  }

  blood (point, direction = new THREE.Vector3()) {
    const c1 = new THREE.Color(0x5d0e0b)
    const c2 = new THREE.Color(0x8d1a12)
    const n = Math.floor(16 * this.quality)
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3(
        (Math.random() - 0.5) * 3.0,
        Math.random() * 2.3,
        (Math.random() - 0.5) * 3.0
      ).addScaledVector(direction, 1.2)
      this.smoke.spawn(point, v, Math.random() > 0.5 ? c1 : c2, 0.08 + Math.random() * 0.18, 0.5 + Math.random() * 0.55, 7, 0.4, 0.08)
    }
    this.sparks.burst(point, 5, 0x5f0d08, 0.045, 0.3)
  }

  explosion (point) {
    const smoke = new THREE.Color(0x3c3a35)
    const fire = new THREE.Color(0xff8b32)
    for (let i = 0; i < Math.floor(36 * this.quality); i++) {
      const v = new THREE.Vector3((Math.random() - 0.5) * 13, Math.random() * 10 + 2, (Math.random() - 0.5) * 13)
      this.smoke.spawn(point, v, smoke, 0.6 + Math.random() * 1.6, 2.5 + Math.random() * 3.5, -0.8, 0.8, 1.8)
    }
    for (let i = 0; i < Math.floor(38 * this.quality); i++) {
      const v = new THREE.Vector3((Math.random() - 0.5) * 20, Math.random() * 13 + 2, (Math.random() - 0.5) * 20)
      this.sparks.spawn(point, v, Math.random() > 0.35 ? fire : new THREE.Color(0xffe6a0), 0.11 + Math.random() * 0.25, 0.35 + Math.random() * 1.1, 5, 0.5, -0.02)
    }
    const light = new THREE.PointLight(0xff7a29, 65, 75, 1.7)
    light.position.copy(point).add(new THREE.Vector3(0, 3, 0))
    this.scene.add(light)
    this.lights.push({ light, life: 0.48, max: 0.48 })
    this.flash(point, 15, 0.35)
  }

  sparksBurst (point, color = 0xffcf82) {
    this.sparks.burst(point, 8, color, 0.08, 0.42)
  }

  flash (point, scale = 3, life = 0.075) {
    const mat = new THREE.SpriteMaterial({ map: this.flashTexture, color: 0xffd27a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true })
    const spr = new THREE.Sprite(mat)
    spr.position.copy(point)
    spr.scale.setScalar(scale)
    this.scene.add(spr)
    this.flashes.push({ spr, life, max: life })
  }

  tracer (from, to, color = 0xffc46b, life = 0.22, width = 0.035) {
    const geo = new THREE.BufferGeometry().setFromPoints([from, to])
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending, depthWrite: false })
    const line = new THREE.Line(geo, mat)
    line.renderOrder = 9
    this.scene.add(line)
    this.tracers.push({ line, life, max: life })
  }

  impactDecal (point, normal) {
    if (!normal) return
    const geo = new THREE.CircleGeometry(0.12 + Math.random() * 0.09, 8)
    const mat = new THREE.MeshBasicMaterial({ color: 0x1b1712, transparent: true, opacity: 0.78, depthWrite: false, side: THREE.DoubleSide })
    const mesh = new THREE.Mesh(geo, mat)
    mesh.position.copy(point).addScaledVector(normal, 0.012)
    mesh.lookAt(point.clone().add(normal))
    this.scene.add(mesh)
    this.decals.push({ mesh, life: 20 })
    if (this.decals.length > 42) {
      const old = this.decals.shift()
      this.scene.remove(old.mesh)
      old.mesh.geometry.dispose()
      old.mesh.material.dispose()
    }
  }

  update (dt) {
    this.smoke.update(dt)
    this.sparks.update(dt)
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i]
      t.life -= dt
      t.line.material.opacity = Math.max(0, t.life / t.max) * 0.88
      if (t.life <= 0) {
        this.scene.remove(t.line)
        t.line.geometry.dispose()
        t.line.material.dispose()
        this.tracers.splice(i, 1)
      }
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i]
      f.life -= dt
      f.spr.material.opacity = Math.max(0, f.life / f.max)
      f.spr.scale.multiplyScalar(1 + dt * 1.5)
      if (f.life <= 0) {
        this.scene.remove(f.spr)
        f.spr.material.dispose()
        this.flashes.splice(i, 1)
      }
    }
    for (let i = this.lights.length - 1; i >= 0; i--) {
      const l = this.lights[i]
      l.life -= dt
      l.light.intensity = Math.max(0, l.life / l.max) * 65
      if (l.life <= 0) {
        this.scene.remove(l.light)
        this.lights.splice(i, 1)
      }
    }
    for (let i = this.decals.length - 1; i >= 0; i--) {
      const d = this.decals[i]
      d.life -= dt
      if (d.life < 3) d.mesh.material.opacity = Math.max(0, d.life / 3) * 0.78
      if (d.life <= 0) {
        this.scene.remove(d.mesh)
        d.mesh.geometry.dispose()
        d.mesh.material.dispose()
        this.decals.splice(i, 1)
      }
    }
  }
}

ParticlePool.prototype.burst = function (point, count, colorHex, size = 0.06, life = 0.4) {
  const c = new THREE.Color(colorHex)
  for (let i = 0; i < count; i++) {
    const v = new THREE.Vector3((Math.random() - 0.5) * 5, Math.random() * 4, (Math.random() - 0.5) * 5)
    this.spawn(point, v, c, size * (0.6 + Math.random()), life * (0.6 + Math.random()), 8, 0.2)
  }
}
