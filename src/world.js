import * as THREE from 'three';
import {
  makeAsphalt, makeWindowTexture, makeNeonSign, makeGlow, makeSpark,
  makePetal, makeSmoke, makeGroundEmblem, makeBrick, makeMetal, makeFlame,
} from './textures.js';

const tmpV = new THREE.Vector3();

export function buildWorld(scene, renderer) {
  const world = {
    updaters: [],
    lights: {},
    rain: null,
    petals: null,
    steam: [],
    lanterns: [],
    crowd: [],
    flame: null,
    flameLight: null,
    neonFlicker: [],
    env: null,
  };

  scene.background = new THREE.Color(0x05060c);
  scene.fog = new THREE.FogExp2(0x070811, 0.019);

  // ---------------------------------------------------------------- environment map
  {
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x070811);
    const geo = new THREE.PlaneGeometry(24, 24);
    const colors = [0xff3158, 0x59e0e6, 0xf5c04a, 0x8e6cff, 0xff8a54];
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: colors[i % colors.length] }));
      const a = (i / 10) * Math.PI * 2;
      m.position.set(Math.cos(a) * 12, 2.5 + (i % 3) * 2.4, Math.sin(a) * 12);
      m.lookAt(0, 2, 0);
      envScene.add(m);
    }
    const top = new THREE.Mesh(new THREE.SphereGeometry(30, 16, 8), new THREE.MeshBasicMaterial({ color: 0x1a2444, side: THREE.BackSide }));
    envScene.add(top);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const rt = pmrem.fromScene(envScene, 0.04);
    scene.environment = rt.texture;
    scene.environmentIntensity = 0.6;
    world.env = rt;
    pmrem.dispose();
  }

  // ---------------------------------------------------------------- sky
  {
    const skyGeo = new THREE.SphereGeometry(72, 32, 20);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        top: { value: new THREE.Color(0x03040a) },
        mid: { value: new THREE.Color(0x131528) },
        horizon: { value: new THREE.Color(0x351123) },
      },
      vertexShader: `
        varying vec3 vPos;
        void main() {
          vPos = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vPos;
        uniform vec3 top;
        uniform vec3 mid;
        uniform vec3 horizon;
        float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898,78.233,45.164))) * 43758.5453); }
        void main() {
          vec3 d = normalize(vPos);
          float h = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
          vec3 col = mix(horizon, mid, smoothstep(0.48, 0.62, h));
          col = mix(col, top, smoothstep(0.6, 0.98, h));
          // sparse city stars
          vec3 q = floor(d * 260.0);
          float s = step(0.9975, hash(q));
          col += s * vec3(0.55, 0.65, 0.9) * smoothstep(0.5, 0.85, h) * 0.55;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    scene.add(new THREE.Mesh(skyGeo, skyMat));
  }

  // moon
  {
    const glowTex = makeGlow();
    const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xbdd4ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.85, fog: false }));
    moon.position.set(-26, 32, -48);
    moon.scale.set(13, 13, 1);
    scene.add(moon);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(2.2, 40), new THREE.MeshBasicMaterial({ color: 0xd8e6ff, fog: false, toneMapped: false }));
    disc.position.copy(moon.position);
    disc.lookAt(0, 2, 0);
    scene.add(disc);
    world.lights.moon = moon;
  }

  // ---------------------------------------------------------------- lighting
  {
    const hemi = new THREE.HemisphereLight(0x4a5c8a, 0x1a0910, 1.05);
    scene.add(hemi);
    world.lights.hemi = hemi;

    const dir = new THREE.DirectionalLight(0xaac4ff, 2.35);
    dir.position.set(-14, 20, -12);
    dir.target.position.set(0, 0, 0);
    dir.castShadow = true;
    dir.shadow.mapSize.set(2048, 2048);
    dir.shadow.camera.left = -18;
    dir.shadow.camera.right = 18;
    dir.shadow.camera.top = 22;
    dir.shadow.camera.bottom = -16;
    dir.shadow.camera.near = 1;
    dir.shadow.camera.far = 60;
    dir.shadow.bias = -0.0008;
    dir.shadow.normalBias = 0.035;
    dir.shadow.radius = 3;
    scene.add(dir, dir.target);
    world.lights.dir = dir;

    const key = new THREE.SpotLight(0xffe2cc, 250, 42, 0.62, 0.8, 2);
    key.position.set(7, 12, 12);
    key.target.position.set(0, 1.1, 0);
    scene.add(key, key.target);
    world.lights.key = key;

    const rim = new THREE.PointLight(0xff2e58, 55, 19, 2);
    rim.position.set(-2, 3.4, -10);
    scene.add(rim);
    world.lights.rim = rim;

    const cyan = new THREE.PointLight(0x59e0e6, 42, 18, 2);
    cyan.position.set(11.5, 5.5, 5);
    scene.add(cyan);
    world.lights.cyan = cyan;

    const gold = new THREE.PointLight(0xffb347, 46, 20, 2);
    gold.position.set(-11, 5.5, 1);
    scene.add(gold);
    world.lights.gold = gold;
  }

  // ---------------------------------------------------------------- ground
  const asphalt = makeAsphalt();
  {
    const mat = new THREE.MeshStandardMaterial({
      map: asphalt.map,
      roughnessMap: asphalt.roughnessMap,
      roughness: 1,
      metalness: 0.18,
      color: 0x9aa0b0,
      envMapIntensity: 0.9,
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(120, 100), mat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, 0, 4);
    ground.receiveShadow = true;
    scene.add(ground);

    // subtle wet gloss overlay
    const wet = new THREE.Mesh(
      new THREE.PlaneGeometry(120, 100),
      new THREE.MeshPhysicalMaterial({
        color: 0x0a0b12, transparent: true, opacity: 0.34, roughness: 0.12, metalness: 0.0,
        clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.25, depthWrite: false,
      })
    );
    wet.rotation.x = -Math.PI / 2;
    wet.position.set(0, 0.006, 4);
    scene.add(wet);
  }

  // sidewalks
  {
    const concrete = new THREE.MeshStandardMaterial({ color: 0x24252c, roughness: 0.82, metalness: 0.1, envMapIntensity: 0.6 });
    const curbMat = new THREE.MeshStandardMaterial({ color: 0x3a3b44, roughness: 0.7, metalness: 0.12 });
    for (const s of [-1, 1]) {
      const walk = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.16, 62), concrete);
      walk.position.set(s * 12.4, 0.08, 3);
      walk.receiveShadow = true;
      scene.add(walk);
      const curb = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, 62), curbMat);
      curb.position.set(s * 10.62, 0.11, 3);
      curb.receiveShadow = true;
      scene.add(curb);
      // tactile paint strip
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.012, 62),
        new THREE.MeshStandardMaterial({ color: 0x3d3322, roughness: 0.8, emissive: 0x2e2412, emissiveIntensity: 0.4 })
      );
      strip.position.set(s * 10.48, 0.245, 3);
      scene.add(strip);
    }
  }

  // arena emblem
  {
    const tex = makeGroundEmblem();
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.42, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 8.6), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(0, 0.014, -1);
    scene.add(m);
    world.emblem = m;
  }

  // puddles
  {
    const pud = new THREE.MeshPhysicalMaterial({
      color: 0x04060b, roughness: 0.22, metalness: 0.12, transparent: true, opacity: 0.2,
      envMapIntensity: 0.35, clearcoat: 0.5, clearcoatRoughness: 0.18, depthWrite: false,
    });
    const spots = [[-4.4, 5.2, 1.5, 0.7], [3.2, -5.4, 2.0, 0.9], [7.4, 8.6, 1.1, 0.5], [-7.8, -8, 1.4, 0.7], [1.2, 11.8, 1.0, 0.5]];
    for (const [x, z, sx, sz] of spots) {
      const m = new THREE.Mesh(new THREE.CircleGeometry(1, 28), pud);
      m.rotation.x = -Math.PI / 2;
      m.scale.set(sx, sz, 1);
      m.rotation.z = Math.random() * Math.PI;
      m.position.set(x, 0.018, z);
      scene.add(m);
    }
  }

  // ---------------------------------------------------------------- buildings
  const windowVariants = [];
  for (let i = 0; i < 5; i++) windowVariants.push(makeWindowTexture(i + 3));
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x090a10, roughness: 0.94, metalness: 0.05 });

  function addBuilding(side, z, len, height, variant) {
    const depth = 7 + Math.random() * 4;
    const x = side * (16.4 + depth / 2);
    const body = new THREE.Mesh(new THREE.BoxGeometry(depth, height, len), wallMat);
    body.position.set(x, height / 2, z);
    body.castShadow = false;
    body.receiveShadow = true;
    scene.add(body);

    const v = windowVariants[variant % windowVariants.length];
    const map = v.map.clone(); map.needsUpdate = true;
    const em = v.emissiveMap.clone(); em.needsUpdate = true;
    map.repeat.set(len / 7.5, height / 17);
    em.repeat.copy(map.repeat);
    const facadeMat = new THREE.MeshStandardMaterial({
      map, emissiveMap: em, emissive: 0xffffff, emissiveIntensity: 1.45,
      roughness: 0.85, metalness: 0.1, color: 0xb8b8c4,
    });
    const facade = new THREE.Mesh(new THREE.PlaneGeometry(len, height), facadeMat);
    facade.position.set(side * 16.38, height / 2, z);
    facade.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
    scene.add(facade);

    // roof lip
    const lip = new THREE.Mesh(new THREE.BoxGeometry(depth + 0.5, 0.45, len + 0.5), new THREE.MeshStandardMaterial({ color: 0x17171e, roughness: 0.8 }));
    lip.position.set(x, height + 0.18, z);
    scene.add(lip);

    // assorted roof junk
    if (Math.random() < 0.8) {
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 1.5, 10), new THREE.MeshStandardMaterial({ color: 0x1a1b20, roughness: 0.75 }));
      tank.position.set(x + (Math.random() - 0.5) * 3, height + 0.9, z + (Math.random() - 0.5) * (len * 0.5));
      scene.add(tank);
    }
    if (Math.random() < 0.7) {
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.05, 3 + Math.random() * 3, 4), new THREE.MeshStandardMaterial({ color: 0x22232a, roughness: 0.6, metalness: 0.6 }));
      ant.position.set(x + (Math.random() - 0.5) * 2, height + 2, z);
      scene.add(ant);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2b40, toneMapped: false }));
      tip.position.set(ant.position.x, height + 3.7, z);
      scene.add(tip);
      world.updaters.push((dt, t) => { tip.visible = Math.sin(t * 2.2 + z) > 0.2; });
    }
  }

  let zc = -18;
  let vi = 0;
  while (zc < 26) {
    const len = 6.5 + Math.random() * 5.5;
    const h = 9 + Math.random() * 14;
    addBuilding(-1, zc + len / 2, len, h, vi++);
    const len2 = 6.5 + Math.random() * 5.5;
    const h2 = 8 + Math.random() * 16;
    addBuilding(1, zc + len2 / 2, len2, h2, vi++);
    zc += Math.max(len, len2) + 0.6;
  }

  // far end building with big sign
  {
    const h = 20, w = 30, d = 8;
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
    body.position.set(0, h / 2, -23.5);
    scene.add(body);
    const v = windowVariants[1];
    const map = v.map.clone(); const em = v.emissiveMap.clone();
    map.repeat.set(4, 1.2); em.repeat.copy(map.repeat);
    const facade = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map, emissiveMap: em, emissive: 0xffffff, emissiveIntensity: 1.1, roughness: 0.9 }));
    facade.position.set(0, h / 2, -19.49);
    scene.add(facade);

    const signTex = makeNeonSign('NIGHT MARKET', '#ff3158', '紅蓮の夜');
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(8.2, 2.9), new THREE.MeshBasicMaterial({ map: signTex, transparent: true, depthWrite: false, toneMapped: false }));
    sign.position.set(0, 4.1, -19.3);
    scene.add(sign);
    // fonts may still be loading when the world is first built; redraw once ready
    document.fonts.ready.then(() => {
      if (!sign.material) return;
      const fresh = makeNeonSign('NIGHT MARKET', '#ff3158', '紅蓮の夜');
      sign.material.map.dispose();
      sign.material.map = fresh;
      sign.material.needsUpdate = true;
    }).catch(() => {});
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeGlow(), color: 0xff3158, transparent: true, opacity: 0.26, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.position.set(0, 4.1, -19.5); glow.scale.set(12, 4.6, 1);
    scene.add(glow);
  }

  // ---------------------------------------------------------------- neon signs
  const signSpecs = [
    { side: -1, z: 10.5, y: 5.1, text: 'LOTUS', color: '#ff3158', sub: '紅蓮', w: 3.4, h: 1.2 },
    { side: 1, z: 7, y: 7.4, text: 'RAMEN', color: '#ffb347', sub: '拉麺', w: 3.1, h: 1.1 },
    { side: 1, z: -1, y: 4.8, text: 'OPEN', color: '#59e0e6', sub: '24 HOURS', w: 2.5, h: 1.0 },
    { side: -1, z: -5, y: 8.2, text: 'KOF', color: '#ff5fa2', sub: 'FIGHT CLUB', w: 2.4, h: 1.0 },
    { side: -1, z: 17, y: 6.6, text: 'HOTEL', color: '#8e6cff', sub: '空室', w: 3.0, h: 1.1 },
    { side: 1, z: 16.5, y: 8.8, text: 'BAR', color: '#59e0e6', sub: '酒', w: 2.1, h: 0.9 },
    { side: 1, z: -11.5, y: 6.2, text: 'SHIRANUI', color: '#ff3158', sub: '不知火', w: 3.8, h: 1.2 },
  ];
  for (const s of signSpecs) {
    const tex = makeNeonSign(s.text, s.color, s.sub);
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(s.w, s.h),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending, opacity: 0.95 })
    );
    mesh.position.set(s.side * 16.28, s.y, s.z);
    mesh.rotation.y = s.side > 0 ? -Math.PI / 2 : Math.PI / 2;
    scene.add(mesh);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeGlow(), color: new THREE.Color(s.color), transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.position.set(s.side * 16.15, s.y, s.z);
    glow.scale.set(s.w * 2.1, s.h * 2.8, 1);
    scene.add(glow);
    world.neonFlicker.push({ mesh, glow, base: 0.92 + Math.random() * 0.08, phase: Math.random() * 10 });
  }

  // ---------------------------------------------------------------- street lamps
  {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x17181d, roughness: 0.55, metalness: 0.75 });
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffd7a0, toneMapped: false });
    const bulbGlowTex = makeGlow();
    for (const [i, z] of [-12, -2.5, 7, 16.5].entries()) {
      for (const side of [-1, 1]) {
        const g = new THREE.Group();
        const x = side * 10.9;
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 5.2, 8), poleMat);
        pole.position.set(x, 2.6, z); g.add(pole);
        const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.3, 6), poleMat);
        arm.rotation.z = Math.PI / 2; arm.position.set(x - side * 0.6, 5.15, z); g.add(arm);
        const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.3), poleMat);
        head.position.set(x - side * 1.15, 5.08, z); g.add(head);
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), bulbMat);
        bulb.position.set(x - side * 1.15, 4.97, z); g.add(bulb);
        const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: bulbGlowTex, color: 0xffc98a, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
        halo.position.copy(bulb.position);
        halo.scale.set(1.5, 1.5, 1);
        g.add(halo);
        scene.add(g);
      }
    }
  }

  // hanging lanterns / cables
  {
    const cableMat = new THREE.LineBasicMaterial({ color: 0x282832, transparent: true, opacity: 0.8 });
    const lampGeo = new THREE.SphereGeometry(0.17, 10, 8);
    const lampMat = new THREE.MeshStandardMaterial({ color: 0x4a0b14, emissive: 0xff3b4f, emissiveIntensity: 2.6, roughness: 0.6 });
    for (const z of [-9, 0, 9, 18]) {
      const pts = [];
      for (let i = 0; i <= 12; i++) {
        const x = -15.5 + (i / 12) * 31;
        const sag = Math.sin((i / 12) * Math.PI) * -1.25;
        pts.push(new THREE.Vector3(x, 7.6 + sag, z));
      }
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), cableMat);
      scene.add(line);
      for (let i = 1; i < 12; i += 2) {
        const p = pts[i];
        const lantern = new THREE.Mesh(lampGeo, lampMat);
        lantern.position.set(p.x, p.y - 0.19, p.z);
        lantern.scale.set(1, 1.25, 1);
        scene.add(lantern);
        const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeGlow(), color: 0xff3b4f, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }));
        glow.position.copy(lantern.position);
        glow.scale.set(1.3, 1.3, 1);
        scene.add(glow);
        world.lanterns.push({ mesh: lantern, glow, phase: Math.random() * 6.28, base: lantern.position.y });
      }
    }
  }

  // ---------------------------------------------------------------- props: crates, barrels, vending machine
  {
    const wood = new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 0.85, metalness: 0.02 });
    const metal = new THREE.MeshStandardMaterial({ color: 0x22232a, roughness: 0.55, metalness: 0.6 });
    const cratePos = [[-9.4, -9.5, 0.9], [-8.6, -9.3, 0.7], [9.2, 6.6, 0.85], [8.4, 6.9, 0.6], [-9.3, 12.5, 0.8], [9.4, -13, 1.0]];
    for (const [x, z, s] of cratePos) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(s, s * 0.82, s), wood);
      c.position.set(x, s * 0.41, z); c.rotation.y = Math.random() * 0.5;
      c.castShadow = true; c.receiveShadow = true;
      scene.add(c);
      const band = new THREE.Mesh(new THREE.BoxGeometry(s * 1.01, 0.055, s * 1.01), metal);
      band.position.set(x, s * 0.55, z); band.rotation.y = c.rotation.y;
      scene.add(band);
    }
    const barrelMat = new THREE.MeshStandardMaterial({ color: 0x1c3550, roughness: 0.5, metalness: 0.5 });
    for (const [x, z] of [[-9.9, 4.5], [10, 12.8], [-10, -14.5]]) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 1.05, 14), barrelMat);
      b.position.set(x, 0.53, z); b.castShadow = true; scene.add(b);
      for (const y of [0.25, 0.8]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.028, 6, 18), metal);
        ring.rotation.x = Math.PI / 2; ring.position.set(x, y, z); scene.add(ring);
      }
    }

    // vending machine
    const vm = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.15, 0.72), new THREE.MeshStandardMaterial({ color: 0x262a36, roughness: 0.4, metalness: 0.4 }));
    body.position.y = 1.08; vm.add(body);
    const faceCanvas = document.createElement('canvas'); faceCanvas.width = 256; faceCanvas.height = 512;
    const fx = faceCanvas.getContext('2d');
    fx.fillStyle = '#071019'; fx.fillRect(0, 0, 256, 512);
    fx.fillStyle = '#59e0e6'; fx.fillRect(10, 12, 236, 8);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
      const colors = ['#ff3158', '#59e0e6', '#f5c04a', '#8e6cff', '#ff8a54', '#f5f0e6'];
      fx.fillStyle = colors[(r * 4 + c) % colors.length];
      fx.fillRect(20 + c * 56, 40 + r * 94, 40, 70);
      fx.fillStyle = 'rgba(255,255,255,0.35)'; fx.fillRect(24 + c * 56, 44 + r * 94, 8, 62);
    }
    const ftex = new THREE.CanvasTexture(faceCanvas); ftex.colorSpace = THREE.SRGBColorSpace;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(1.02, 1.95), new THREE.MeshBasicMaterial({ map: ftex, toneMapped: false }));
    face.position.set(0, 1.12, 0.365); vm.add(face);
    vm.position.set(10.2, 0.16, 2.4); vm.rotation.y = -Math.PI / 2.6; scene.add(vm);
    const vlight = new THREE.PointLight(0x59e0e6, 10, 6, 2);
    vlight.position.set(9.4, 1.8, 2.4); scene.add(vlight);
  }

  // burning barrel + fire
  {
    const x = 8.6, z = -13.2;
    const bmat = new THREE.MeshStandardMaterial({ color: 0x241a18, roughness: 0.75, metalness: 0.4 });
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.42, 1.1, 14), bmat);
    b.position.set(x, 0.55, z); scene.add(b);
    const inner = new THREE.Mesh(new THREE.CircleGeometry(0.38, 20), new THREE.MeshBasicMaterial({ color: 0xff5a1e, toneMapped: false }));
    inner.rotation.x = -Math.PI / 2; inner.position.set(x, 1.11, z); scene.add(inner);
    const light = new THREE.PointLight(0xff7a2e, 38, 12, 2);
    light.position.set(x, 1.8, z); scene.add(light);
    world.flameLight = light;
    const flames = [];
    const flameTex = makeFlame();
    for (let i = 0; i < 5; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTex, color: i % 2 ? 0xffb347 : 0xff4a1e, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
      sp.position.set(x + (Math.random() - 0.5) * 0.4, 1.2 + Math.random() * 0.4, z + (Math.random() - 0.5) * 0.4);
      sp.scale.set(0.9 + Math.random() * 0.5, 1.5 + Math.random(), 1);
      scene.add(sp);
      flames.push({ sp, phase: Math.random() * 7, baseY: sp.position.y });
    }
    world.flame = flames;

    // embers
    const emberGeo = new THREE.BufferGeometry();
    const N = 60;
    const pos = new Float32Array(N * 3);
    const speed = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = x + (Math.random() - 0.5) * 0.5;
      pos[i * 3 + 1] = 1 + Math.random() * 3;
      pos[i * 3 + 2] = z + (Math.random() - 0.5) * 0.5;
      speed[i] = 0.4 + Math.random() * 1.1;
    }
    emberGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const emberMat = new THREE.PointsMaterial({ size: 0.055, map: makeSpark(), color: 0xff9a3c, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true });
    const embers = new THREE.Points(emberGeo, emberMat);
    scene.add(embers);
    world.updaters.push((dt) => {
      const p = emberGeo.attributes.position.array;
      for (let i = 0; i < N; i++) {
        p[i * 3 + 1] += speed[i] * dt;
        p[i * 3] += Math.sin(performance.now() * 0.001 + i) * dt * 0.18;
        if (p[i * 3 + 1] > 4.8) { p[i * 3 + 1] = 1.05; p[i * 3] = x + (Math.random() - 0.5) * 0.5; }
      }
      emberGeo.attributes.position.needsUpdate = true;
    });
  }

  // ---------------------------------------------------------------- steam vents
  {
    const smokeTex = makeSmoke();
    const grateMat = new THREE.MeshStandardMaterial({ color: 0x191a20, roughness: 0.55, metalness: 0.6 });
    for (const [x, z] of [[-3.4, -9.6], [6.2, 9.8]]) {
      const grate = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.04, 18), grateMat);
      grate.position.set(x, 0.022, z); scene.add(grate);
      for (let i = 0; i < 8; i++) {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, transparent: true, opacity: 0.0, depthWrite: false, color: 0xcbd6f2 }));
        sp.position.set(x + (Math.random() - 0.5) * 0.5, 0.2 + Math.random() * 1.2, z + (Math.random() - 0.5) * 0.5);
        const sc = 0.7 + Math.random() * 0.8;
        sp.scale.set(sc, sc, 1);
        scene.add(sp);
        world.steam.push({ sp, phase: Math.random() * 4, speed: 0.22 + Math.random() * 0.24, x, z, life: Math.random() });
      }
    }
  }

  // ---------------------------------------------------------------- far crowd silhouettes
  {
    const dark = new THREE.MeshStandardMaterial({ color: 0x0a0a10, roughness: 0.9, metalness: 0.02 });
    const phoneMat = new THREE.MeshBasicMaterial({ color: 0xbfefff, toneMapped: false });
    // barricade
    for (let i = 0; i < 9; i++) {
      const x = -12 + i * 3;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.9, 0.12), new THREE.MeshStandardMaterial({ color: 0x25262e, roughness: 0.7, metalness: 0.4 }));
      bar.position.set(x, 0.62, -17.4); scene.add(bar);
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 2.8, 6), new THREE.MeshStandardMaterial({ color: 0x3a3b44, metalness: 0.7, roughness: 0.5 }));
      rail.rotation.z = Math.PI / 2; rail.position.set(x, 1.1, -17.4); scene.add(rail);
    }
    for (let i = 0; i < 16; i++) {
      const x = -12 + Math.random() * 24;
      const z = -19.4 - Math.random() * 3.5;
      const h = 0.9 + Math.random() * 0.35;
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.21, h * 0.55, 4, 8), dark);
      body.position.y = h * 0.55; g.add(body);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), dark);
      head.position.y = h * 1.15; g.add(head);
      if (Math.random() < 0.45) {
        const ph = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.17), phoneMat);
        ph.position.set(0.26, h * 1.02, 0.1); ph.rotation.y = -0.4; g.add(ph);
        const pg = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeGlow(), color: 0x9ee6ff, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false }));
        pg.position.copy(ph.position); pg.scale.set(0.6, 0.6, 1); g.add(pg);
      }
      g.position.set(x, 0, z);
      g.rotation.y = Math.random() * 0.6 - 0.3;
      scene.add(g);
      world.crowd.push({ g, phase: Math.random() * 9, base: h, x });
    }
  }

  // ---------------------------------------------------------------- rain
  {
    const N = 900;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(N * 6);
    const vel = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const x = (Math.random() - 0.5) * 42;
      const y = Math.random() * 20;
      const z = (Math.random() - 0.5) * 52 + 4;
      const len = 0.32 + Math.random() * 0.4;
      pos[i * 6] = x; pos[i * 6 + 1] = y; pos[i * 6 + 2] = z;
      pos[i * 6 + 3] = x - 0.04; pos[i * 6 + 4] = y + len; pos[i * 6 + 5] = z;
      vel[i] = 13 + Math.random() * 9;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.LineBasicMaterial({ color: 0xa7c8ff, transparent: true, opacity: 0.14, blending: THREE.AdditiveBlending, depthWrite: false });
    const rain = new THREE.LineSegments(geo, mat);
    scene.add(rain);
    world.rain = { mesh: rain, pos, vel, N, geo };
  }

  // ---------------------------------------------------------------- petals
  {
    const N = 80;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(N * 3);
    const phase = new Float32Array(N);
    const fall = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 30;
      pos[i * 3 + 1] = Math.random() * 9;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 30 + 2;
      phase[i] = Math.random() * 10;
      fall[i] = 0.22 + Math.random() * 0.35;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const tex = makePetal();
    const mat = new THREE.PointsMaterial({ size: 0.19, map: tex, transparent: true, opacity: 0.9, depthWrite: false, color: 0xff6b8b, sizeAttenuation: true, alphaTest: 0.08 });
    const pts = new THREE.Points(geo, mat);
    scene.add(pts);
    world.petals = { mesh: pts, pos, phase, fall, N, geo };
  }

  // ---------------------------------------------------------------- update
  world.update = (dt, elapsed) => {
    for (const u of world.updaters) u(dt, elapsed);

    if (world.rain) {
      const { pos, vel, N, geo } = world.rain;
      for (let i = 0; i < N; i++) {
        const d = vel[i] * dt;
        pos[i * 6 + 1] -= d;
        pos[i * 6 + 4] -= d;
        pos[i * 6] += dt * 1.3;
        pos[i * 6 + 3] += dt * 1.3;
        if (pos[i * 6 + 1] < 0) {
          const x = (Math.random() - 0.5) * 42;
          const y = 18 + Math.random() * 4;
          const z = (Math.random() - 0.5) * 52 + 4;
          const len = 0.32 + Math.random() * 0.4;
          pos[i * 6] = x; pos[i * 6 + 1] = y; pos[i * 6 + 2] = z;
          pos[i * 6 + 3] = x - 0.04; pos[i * 6 + 4] = y + len; pos[i * 6 + 5] = z;
          vel[i] = 13 + Math.random() * 9;
        }
      }
      geo.attributes.position.needsUpdate = true;
    }

    if (world.petals) {
      const { pos, phase, fall, N, geo } = world.petals;
      for (let i = 0; i < N; i++) {
        pos[i * 3 + 1] -= fall[i] * dt;
        pos[i * 3] += Math.sin(elapsed * 0.7 + phase[i]) * dt * 0.45;
        pos[i * 3 + 2] += Math.cos(elapsed * 0.45 + phase[i]) * dt * 0.3;
        if (pos[i * 3 + 1] < 0.1) {
          pos[i * 3] = (Math.random() - 0.5) * 30;
          pos[i * 3 + 1] = 7 + Math.random() * 4;
          pos[i * 3 + 2] = (Math.random() - 0.5) * 30 + 2;
        }
      }
      geo.attributes.position.needsUpdate = true;
    }

    for (const s of world.steam) {
      s.life += s.speed * dt;
      s.sp.position.y += s.speed * dt;
      s.sp.position.x += Math.sin(elapsed * 0.6 + s.phase) * dt * 0.12;
      const l = s.life % 1;
      s.sp.material.opacity = Math.sin(l * Math.PI) * 0.16;
      const sc = 0.7 + l * 2.0;
      s.sp.scale.set(sc, sc, 1);
      if (s.life > 1) { s.life = 0; s.sp.position.set(s.x + (Math.random() - 0.5) * 0.5, 0.2, s.z + (Math.random() - 0.5) * 0.5); }
    }

    for (const l of world.lanterns) {
      l.phase += dt;
      const sway = Math.sin(l.phase * 0.8) * 0.035;
      l.mesh.position.y = l.base + Math.sin(l.phase * 1.2) * 0.02;
      l.glow.position.copy(l.mesh.position);
      l.glow.material.opacity = 0.19 + Math.sin(l.phase * 3.1) * 0.04;
    }

    for (const n of world.neonFlicker) {
      const f = Math.sin(elapsed * 7.3 + n.phase) > 0.96 ? 0.55 : 1;
      n.mesh.material.opacity = n.base * f;
      n.glow.material.opacity = 0.2 * f;
    }

    if (world.flame) {
      for (const f of world.flame) {
        f.phase += dt * 7;
        const s = 0.9 + Math.sin(f.phase) * 0.18 + Math.sin(f.phase * 2.3) * 0.08;
        f.sp.scale.set(0.85 * s, 1.7 * s, 1);
        f.sp.position.y = f.baseY + Math.sin(f.phase * 0.7) * 0.08;
        f.sp.material.opacity = 0.7 + Math.sin(f.phase * 1.7) * 0.16;
      }
      world.flameLight.intensity = 34 + Math.sin(elapsed * 11) * 5 + Math.sin(elapsed * 23.7) * 3;
    }

    for (const c of world.crowd) {
      c.g.position.y = Math.sin(elapsed * 1.1 + c.phase) * 0.035;
      c.g.rotation.y += Math.sin(elapsed * 0.25 + c.phase) * 0.0006;
    }

    if (world.emblem) {
      world.emblem.material.opacity = 0.34 + Math.sin(elapsed * 0.9) * 0.06;
      world.emblem.rotation.z = Math.sin(elapsed * 0.08) * 0.02;
    }
    if (world.lights.rim) world.lights.rim.intensity = 50 + Math.sin(elapsed * 2.1) * 7;
    if (world.lights.moon) world.lights.moon.material.opacity = 0.8 + Math.sin(elapsed * 0.35) * 0.06;
  };

  // shadow-friendly helper
  world.enableShadows = (obj) => {
    obj.traverse((o) => {
      if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
    });
  };

  return world;
}
