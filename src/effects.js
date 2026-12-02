import * as THREE from 'three';
import { makeSpark, makeGlow, makeSmoke, makePetal } from './textures.js';

const MAX_PARTICLES = 620;

export class Effects {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.particles = [];
    this.time = 0;
    this.sparkTex = makeSpark();
    this.glowTex = makeGlow();
    this.smokeTex = makeSmoke();
    this.petalTex = makePetal();

    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(MAX_PARTICLES * 3);
    const size = new Float32Array(MAX_PARTICLES);
    const color = new Float32Array(MAX_PARTICLES * 3);
    const alpha = new Float32Array(MAX_PARTICLES);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.BufferAttribute(color, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: this.sparkTex } },
      vertexShader: `
        attribute float aSize;
        attribute vec3 aColor;
        attribute float aAlpha;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * (420.0 / max(0.1, -mv.z));
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec4 tex = texture2D(uMap, gl_PointCoord);
          gl_FragColor = vec4(vColor, tex.a * vAlpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.visible = false;
    scene.add(this.points);
    this.geo = geo;
    this.attrs = { pos, size, color, alpha };
    for (let i = 0; i < MAX_PARTICLES; i++) this.particles.push({ life: 0 });
    this.next = 0;
    this.lightBudget = 4;
    this.effectScale = 1;

    // slash arc pool
    this.arcs = [];
    const arcGeo = new THREE.RingGeometry(0.7, 1.03, 32, 1, -0.75, 1.5);
    for (let i = 0; i < 10; i++) {
      const m = new THREE.MeshBasicMaterial({ color: 0xff3158, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
      const mesh = new THREE.Mesh(arcGeo, m);
      mesh.visible = false;
      scene.add(mesh);
      this.arcs.push({ mesh, t: 0, dur: 0.2, active: false });
    }
    this.arcNext = 0;

    // shockwaves
    this.waves = [];
    const ringGeo = new THREE.RingGeometry(0.8, 1.0, 48);
    for (let i = 0; i < 8; i++) {
      const m = new THREE.MeshBasicMaterial({ color: 0xff3158, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
      const mesh = new THREE.Mesh(ringGeo, m);
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      scene.add(mesh);
      this.waves.push({ mesh, t: 0, dur: 0.5, active: false });
    }
    this.waveNext = 0;

    // impact flashes (billboard sprites)
    this.flashes = [];
    for (let i = 0; i < 12; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffd9a0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      sp.visible = false;
      scene.add(sp);
      this.flashes.push({ sp, t: 0, dur: 0.16, active: false });
    }
    this.flashNext = 0;

    // rising smoke puffs
    this.puffs = [];
    for (let i = 0; i < 26; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smokeTex, color: 0xaab6cf, transparent: true, opacity: 0, depthWrite: false }));
      sp.visible = false;
      scene.add(sp);
      this.puffs.push({ sp, t: 0, dur: 1.2, active: false, vx: 0, vy: 0, vz: 0, spin: 0 });
    }
    this.puffNext = 0;

    this.lights = [];
    for (let i = 0; i < 4; i++) {
      const l = new THREE.PointLight(0xff3158, 0, 9, 2);
      l.visible = false;
      scene.add(l);
      this.lights.push({ l, t: 0, dur: 0.25, active: false });
    }
    this.lightNext = 0;
  }

  setQuality(tier, cfg) {
    this.lightBudget = cfg.fxLights ?? 4;
    this.effectScale = cfg.fxScale ?? 1;
    for (let i = 0; i < this.lights.length; i++) {
      if (i >= this.lightBudget) {
        this.lights[i].active = false;
        this.lights[i].l.visible = false;
      }
    }
  }

  _spawnParticle(x, y, z, vx, vy, vz, life, size, color, gravity = 8, drag = 0.98) {
    this.points.visible = true;
    const p = this.particles[this.next];
    this.next = (this.next + 1) % MAX_PARTICLES;
    p.x = x; p.y = y; p.z = z;
    p.vx = vx; p.vy = vy; p.vz = vz;
    p.life = life; p.maxLife = life;
    p.size = size;
    p.color = color;
    p.gravity = gravity;
    p.drag = drag;
    p.active = true;
    return p;
  }

  sparkBurst(pos, { count = 18, color = 0xffcf7a, power = 1, spread = 5, gravity = 9, size = 0.3 } = {}) {
    count = Math.max(1, Math.round(count * this.effectScale));
    const c = new THREE.Color(color);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const el = Math.random() * Math.PI - Math.PI / 2;
      const sp = (0.7 + Math.random() * 1.5) * spread * power;
      this._spawnParticle(
        pos.x + (Math.random() - 0.5) * 0.2,
        pos.y + (Math.random() - 0.5) * 0.2,
        pos.z + (Math.random() - 0.5) * 0.2,
        Math.cos(a) * Math.cos(el) * sp,
        Math.sin(el) * sp + 1.4,
        Math.sin(a) * Math.cos(el) * sp,
        0.24 + Math.random() * 0.42,
        (0.11 + Math.random() * 0.26) * size,
        c.clone().offsetHSL(0, 0, Math.random() * 0.22),
        gravity,
        0.965
      );
    }
    // hot core
    for (let i = 0; i < Math.max(3, count * 0.3); i++) {
      this._spawnParticle(pos.x, pos.y, pos.z, (Math.random() - 0.5) * 2.5, Math.random() * 2, (Math.random() - 0.5) * 2.5, 0.16, 0.2 * size, new THREE.Color(0xfff2c8), 0, 0.9);
    }
  }

  petalBurst(pos, count = 30, color = 0xff5a7a) {
    count = Math.max(1, Math.round(count * this.effectScale));
    const c = new THREE.Color(color);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1.4 + Math.random() * 4.5;
      this._spawnParticle(pos.x, pos.y + 0.4, pos.z, Math.cos(a) * sp, 2 + Math.random() * 4, Math.sin(a) * sp, 0.7 + Math.random() * 0.7, 0.14 + Math.random() * 0.11, c.clone().offsetHSL(0.02 * Math.random(), 0, 0.12 * Math.random()), 2.6, 0.985);
    }
  }

  slash(pos, yaw, { color = 0xffe0a0, size = 1.1, spin = 1, dur = 0.2 } = {}) {
    const a = this.arcs[this.arcNext];
    this.arcNext = (this.arcNext + 1) % this.arcs.length;
    a.active = true; a.t = 0; a.dur = dur;
    a.mesh.visible = true;
    a.mesh.position.copy(pos);
    a.mesh.rotation.set(0, yaw, (Math.random() - 0.5) * 1.2);
    a.mesh.scale.setScalar(size);
    a.mesh.material.color.set(color);
    a.mesh.material.opacity = 0.36;
    a.spin = spin * (Math.random() < 0.5 ? -1 : 1);
  }

  ring(pos, { color = 0xff3158, scale = 4.5, dur = 0.5, y = 0.03 } = {}) {
    const w = this.waves[this.waveNext];
    this.waveNext = (this.waveNext + 1) % this.waves.length;
    w.active = true; w.t = 0; w.dur = dur; w.scale = scale;
    w.mesh.visible = true;
    w.mesh.position.set(pos.x, y, pos.z);
    w.mesh.scale.setScalar(0.6);
    w.mesh.material.color.set(color);
    w.mesh.material.opacity = 0.65;
  }

  flash(pos, { color = 0xffe0b0, size = 1.4, dur = 0.16 } = {}) {
    const f = this.flashes[this.flashNext];
    this.flashNext = (this.flashNext + 1) % this.flashes.length;
    f.active = true; f.t = 0; f.dur = dur;
    f.sp.visible = true;
    f.sp.position.copy(pos);
    f.sp.scale.setScalar(size);
    f.sp.material.color.set(color);
    f.sp.material.opacity = 0.5;
  }

  light(pos, { color = 0xff3158, intensity = 45, dur = 0.22 } = {}) {
    if (this.lightBudget <= 0) return;
    const count = Math.min(this.lightBudget, this.lights.length);
    const l = this.lights[this.lightNext % count];
    this.lightNext = (this.lightNext + 1) % count;
    l.active = true; l.t = 0; l.dur = dur;
    l.l.visible = true;
    l.l.position.copy(pos);
    l.l.color.set(color);
    l.l.intensity = intensity;
  }

  smoke(pos, { color = 0x9aa6bf, count = 6, spread = 1.1, dur = 1.2 } = {}) {
    count = Math.max(1, Math.round(count * this.effectScale));
    for (let i = 0; i < count; i++) {
      const f = this.puffs[this.puffNext];
      this.puffNext = (this.puffNext + 1) % this.puffs.length;
      f.active = true; f.t = 0; f.dur = dur * (0.7 + Math.random() * 0.6);
      f.sp.visible = true;
      f.sp.position.set(pos.x + (Math.random() - 0.5) * spread, pos.y + Math.random() * 0.7, pos.z + (Math.random() - 0.5) * spread);
      f.sp.material.color.set(color);
      f.sp.material.opacity = 0.22;
      const sc = 0.9 + Math.random() * 1.1;
      f.sp.scale.set(sc, sc, 1);
      f.vx = (Math.random() - 0.5) * 0.5;
      f.vy = 0.4 + Math.random() * 0.8;
      f.vz = (Math.random() - 0.5) * 0.5;
      f.baseScale = sc;
    }
  }

  special(pos, theme = {}) {
    const t = {
      primary: 0xff7040, accent: 0xffd36a, spark: 0xffaa4d, petal: 0xff3d60,
      flash: 0xffcf8a, light: 0xff5a3a, smoke: 0x7b4a52, ...theme,
    };
    this.ring(pos, { color: t.primary, scale: 9, dur: 0.65 });
    this.ring(pos, { color: t.accent, scale: 6.5, dur: 0.5 });
    this.sparkBurst(pos.clone().setY(1.2), { count: 70, color: t.spark, power: 1.7, spread: 8, size: 0.55 });
    this.petalBurst(pos.clone().setY(1), 46, t.petal);
    this.flash(pos.clone().setY(1.3), { color: t.flash, size: 6, dur: 0.4 });
    this.light(pos.clone().setY(1.2), { color: t.light, intensity: 220, dur: 0.6 });
    for (let i = 0; i < 3; i++) this.smoke(pos.clone().setY(0.4), { color: t.smoke, count: 4, spread: 3, dur: 1.4 });
  }

  update(dt) {
    this.time += dt;
    const { pos, size, color, alpha } = this.attrs;
    let anyActive = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) { alpha[i] = 0; continue; }
      anyActive = true;
      p.life -= dt;
      if (p.life <= 0) { p.active = false; alpha[i] = 0; continue; }
      p.vy -= p.gravity * dt;
      const d = Math.pow(p.drag, dt * 60);
      p.vx *= d; p.vy *= d; p.vz *= d;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.02) { p.y = 0.02; p.vy *= -0.24; p.vx *= 0.7; p.vz *= 0.7; }
      const lf = p.life / p.maxLife;
      pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z;
      size[i] = p.size * (0.45 + 0.55 * lf);
      color[i * 3] = p.color.r; color[i * 3 + 1] = p.color.g; color[i * 3 + 2] = p.color.b;
      alpha[i] = Math.min(1, lf * 1.5);
    }
    this.points.visible = anyActive;
    if (anyActive) {
      this.geo.attributes.position.needsUpdate = true;
      this.geo.attributes.aSize.needsUpdate = true;
      this.geo.attributes.aColor.needsUpdate = true;
      this.geo.attributes.aAlpha.needsUpdate = true;
    }

    for (const a of this.arcs) {
      if (!a.active) continue;
      a.t += dt;
      const k = a.t / a.dur;
      if (k >= 1) { a.active = false; a.mesh.visible = false; continue; }
      a.mesh.material.opacity = (1 - k) * 0.36;
      a.mesh.scale.multiplyScalar(1 + dt * 5.5);
      a.mesh.rotation.z += a.spin * dt * 8;
    }
    for (const w of this.waves) {
      if (!w.active) continue;
      w.t += dt;
      const k = w.t / w.dur;
      if (k >= 1) { w.active = false; w.mesh.visible = false; continue; }
      w.mesh.scale.setScalar(0.6 + (w.scale - 0.6) * Math.pow(k, 0.55));
      w.mesh.material.opacity = (1 - k) * 0.65;
    }
    for (const f of this.flashes) {
      if (!f.active) continue;
      f.t += dt;
      const k = f.t / f.dur;
      if (k >= 1) { f.active = false; f.sp.visible = false; continue; }
      f.sp.material.opacity = (1 - k) * 0.5;
      f.sp.scale.multiplyScalar(1 + dt * 5);
    }
    for (const p of this.puffs) {
      if (!p.active) continue;
      p.t += dt;
      const k = p.t / p.dur;
      if (k >= 1) { p.active = false; p.sp.visible = false; continue; }
      p.sp.position.x += p.vx * dt; p.sp.position.y += p.vy * dt; p.sp.position.z += p.vz * dt;
      p.sp.material.opacity = Math.sin(k * Math.PI) * 0.2;
      const sc = p.baseScale * (1 + k * 2.2);
      p.sp.scale.set(sc, sc, 1);
    }
    for (const l of this.lights) {
      if (!l.active) continue;
      l.t += dt;
      const k = l.t / l.dur;
      if (k >= 1) { l.active = false; l.l.visible = false; continue; }
      l.l.intensity *= (1 - 0.85 * k);
    }
  }
}
