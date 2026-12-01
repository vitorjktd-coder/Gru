import * as THREE from 'three';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function toTexture(c, { srgb = true, repeat = null, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  t.needsUpdate = true;
  return t;
}

function rnd(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

export function makeAsphalt() {
  const size = 512;
  const c = canvas(size, size);
  const x = c.getContext('2d');
  const R = rnd(99173);
  x.fillStyle = '#15161b';
  x.fillRect(0, 0, size, size);
  // aggregate
  for (let i = 0; i < 18000; i++) {
    const g = 18 + Math.floor(R() * 38);
    x.fillStyle = `rgba(${g},${g + 1},${g + 4},${0.25 + R() * 0.7})`;
    const s = R() < 0.92 ? 1 : 2;
    x.fillRect(R() * size, R() * size, s, s);
  }
  // damp patches
  for (let i = 0; i < 24; i++) {
    const px = R() * size, py = R() * size, r = 18 + R() * 80;
    const g = x.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, `rgba(9,11,16,${0.12 + R() * 0.22})`);
    g.addColorStop(1, 'rgba(9,11,16,0)');
    x.fillStyle = g;
    x.beginPath(); x.arc(px, py, r, 0, Math.PI * 2); x.fill();
  }
  // cracks
  x.strokeStyle = 'rgba(6,7,10,0.72)';
  for (let i = 0; i < 13; i++) {
    x.lineWidth = 0.7 + R() * 1.4;
    x.beginPath();
    let px = R() * size, py = R() * size;
    x.moveTo(px, py);
    for (let j = 0; j < 7; j++) {
      px += (R() - 0.5) * 60; py += (R() - 0.5) * 60;
      x.lineTo(px, py);
    }
    x.stroke();
  }
  // faded paint marks
  x.save();
  x.translate(size * 0.5, size * 0.82);
  x.rotate(-0.05);
  x.fillStyle = 'rgba(180,170,145,0.08)';
  for (let i = 0; i < 4; i++) x.fillRect(i * 46 - 80, 0, 26, 6);
  x.restore();

  const map = toTexture(c, { repeat: [11, 9] });

  // roughness / wetness
  const rc = canvas(256, 256);
  const rx = rc.getContext('2d');
  const R2 = rnd(5150);
  rx.fillStyle = '#d8d8d8'; rx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 30; i++) {
    const px = R2() * 256, py = R2() * 256, r = 8 + R2() * 42;
    const g = rx.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, 'rgba(40,40,40,0.7)');
    g.addColorStop(1, 'rgba(40,40,40,0)');
    rx.fillStyle = g; rx.beginPath(); rx.arc(px, py, r, 0, Math.PI * 2); rx.fill();
  }
  const roughnessMap = toTexture(rc, { srgb: false, repeat: [11, 9] });
  return { map, roughnessMap };
}

export function makeWindowTexture(seed = 1) {
  const W = 256, H = 512;
  const c = canvas(W, H);
  const x = c.getContext('2d');
  const e = canvas(W, H);
  const ex = e.getContext('2d');
  const R = rnd(seed * 7919 + 13);
  const wall = ['#14131a', '#19161d', '#111117', '#1b171c'][seed % 4];
  x.fillStyle = wall; x.fillRect(0, 0, W, H);
  ex.fillStyle = '#000'; ex.fillRect(0, 0, W, H);

  // concrete streaks
  for (let i = 0; i < 110; i++) {
    x.fillStyle = `rgba(255,255,255,${R() * 0.028})`;
    x.fillRect(R() * W, 0, R() * 3 + 0.5, H);
  }
  // windows
  const cols = 4, rows = 9;
  const padX = 18, padY = 20;
  const cw = (W - padX * 2) / cols, ch = (H - padY * 2) / rows;
  const warm = ['#ffd08a', '#ffb45e', '#f7e3ae', '#ff8c54'];
  const cool = ['#9bd8ff', '#77c7df', '#cfeaff', '#b5a6ff'];
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const wx = padX + col * cw + 7, wy = padY + r * ch + 8;
      const ww = cw - 14, wh = ch - 16;
      x.fillStyle = '#08080c';
      x.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);
      const lit = R() < 0.36;
      if (lit) {
        const pool = R() < 0.72 ? warm : cool;
        const colr = pool[Math.floor(R() * pool.length)];
        x.fillStyle = colr;
        x.globalAlpha = 0.75 + R() * 0.25;
        x.fillRect(wx, wy, ww, wh);
        x.globalAlpha = 1;
        // blinds / silhouettes
        if (R() < 0.5) {
          x.fillStyle = 'rgba(0,0,0,0.34)';
          for (let b = 0; b < 4; b++) x.fillRect(wx, wy + b * (wh / 4), ww, 2);
        }
        ex.fillStyle = colr;
        ex.globalAlpha = 0.55 + R() * 0.45;
        ex.fillRect(wx, wy, ww, wh);
        ex.globalAlpha = 1;
        ex.fillStyle = 'rgba(0,0,0,0.4)';
        for (let b = 0; b < 4; b++) ex.fillRect(wx, wy + b * (wh / 4), ww, 2);
      } else {
        x.fillStyle = '#0a0b11';
        x.fillRect(wx, wy, ww, wh);
        x.fillStyle = 'rgba(80,110,160,0.05)';
        x.fillRect(wx, wy, ww, wh * 0.4);
      }
      // frames
      x.strokeStyle = 'rgba(0,0,0,0.85)'; x.lineWidth = 2;
      x.strokeRect(wx, wy, ww, wh);
    }
  }
  // grime at bottom
  const grime = x.createLinearGradient(0, H * 0.7, 0, H);
  grime.addColorStop(0, 'rgba(0,0,0,0)');
  grime.addColorStop(1, 'rgba(0,0,0,0.5)');
  x.fillStyle = grime; x.fillRect(0, 0, W, H);

  return {
    map: toTexture(c),
    emissiveMap: toTexture(e),
  };
}

export function makeNeonSign(text, color = '#ff3158', sub = '') {
  const W = 512, H = 192;
  const c = canvas(W, H);
  const x = c.getContext('2d');
  x.clearRect(0, 0, W, H);
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.shadowColor = color;
  x.shadowBlur = 28;
  x.fillStyle = color;
  let size = 92;
  x.font = `900 ${size}px Cinzel, serif`;
  while (size > 30 && x.measureText(text).width > W * 0.86) {
    size -= 3;
    x.font = `900 ${size}px Cinzel, serif`;
  }
  // draw multiple times for stronger glow
  x.fillText(text, W / 2, H * 0.48);
  x.shadowBlur = 12;
  x.fillText(text, W / 2, H * 0.48);
  x.shadowBlur = 4;
  x.fillStyle = '#fff7ef';
  x.globalAlpha = 0.85;
  x.fillText(text, W / 2, H * 0.48);
  x.globalAlpha = 1;
  if (sub) {
    x.shadowBlur = 14;
    x.fillStyle = color;
    x.font = '600 26px Rajdhani, sans-serif';
    x.letterSpacing = '8px';
    x.fillText(sub, W / 2, H * 0.82);
  }
  return toTexture(c);
}

export function makeGlow() {
  const S = 128;
  const c = canvas(S, S);
  const x = c.getContext('2d');
  const g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.16, 'rgba(255,255,255,0.75)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.22)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, S, S);
  return toTexture(c);
}

export function makeSpark() {
  const S = 64;
  const c = canvas(S, S);
  const x = c.getContext('2d');
  x.translate(S / 2, S / 2);
  const g = x.createRadialGradient(0, 0, 0, 0, 0, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.2, 'rgba(255,235,170,0.9)');
  g.addColorStop(0.5, 'rgba(255,90,60,0.4)');
  g.addColorStop(1, 'rgba(255,40,20,0)');
  x.fillStyle = g;
  x.beginPath(); x.arc(0, 0, S / 2, 0, Math.PI * 2); x.fill();
  x.globalCompositeOperation = 'lighter';
  x.strokeStyle = 'rgba(255,255,255,0.9)'; x.lineWidth = 2;
  for (let i = 0; i < 4; i++) {
    x.rotate(Math.PI / 2);
    x.beginPath(); x.moveTo(0, 0); x.lineTo(S * 0.34, 0); x.stroke();
  }
  return toTexture(c);
}

export function makePetal() {
  const S = 64;
  const c = canvas(S, S);
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 8, 0, S - 8);
  g.addColorStop(0, '#ff8aa4');
  g.addColorStop(0.5, '#e11d48');
  g.addColorStop(1, '#6d0a20');
  x.fillStyle = g;
  x.beginPath();
  x.moveTo(S / 2, 5);
  x.bezierCurveTo(S - 8, 18, S - 6, S - 18, S / 2, S - 5);
  x.bezierCurveTo(6, S - 18, 8, 18, S / 2, 5);
  x.fill();
  x.strokeStyle = 'rgba(255,220,225,0.4)'; x.lineWidth = 1; x.stroke();
  return toTexture(c);
}

export function makeSmoke() {
  const S = 128;
  const c = canvas(S, S);
  const x = c.getContext('2d');
  const g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(210,220,240,0.42)');
  g.addColorStop(0.45, 'rgba(140,150,175,0.16)');
  g.addColorStop(1, 'rgba(100,110,130,0)');
  x.fillStyle = g; x.fillRect(0, 0, S, S);
  return toTexture(c);
}

export function makeRainDrop() {
  const c = canvas(8, 64);
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, 'rgba(180,215,255,0)');
  g.addColorStop(0.5, 'rgba(190,220,255,0.55)');
  g.addColorStop(1, 'rgba(220,240,255,0)');
  x.fillStyle = g; x.fillRect(2, 0, 2, 64);
  return toTexture(c);
}

export function makeGroundEmblem() {
  const S = 1024;
  const c = canvas(S, S);
  const x = c.getContext('2d');
  x.translate(S / 2, S / 2);
  const R = S / 2;

  x.strokeStyle = 'rgba(225,29,72,0.42)';
  x.lineWidth = 5;
  x.beginPath(); x.arc(0, 0, R * 0.88, 0, Math.PI * 2); x.stroke();
  x.lineWidth = 2;
  x.strokeStyle = 'rgba(245,192,74,0.34)';
  x.beginPath(); x.arc(0, 0, R * 0.81, 0, Math.PI * 2); x.stroke();

  // lotus petals
  for (let i = 0; i < 12; i++) {
    x.save();
    x.rotate((i / 12) * Math.PI * 2);
    x.fillStyle = i % 2 ? 'rgba(225,29,72,0.16)' : 'rgba(245,192,74,0.12)';
    x.beginPath();
    x.moveTo(0, -R * 0.22);
    x.bezierCurveTo(R * 0.14, -R * 0.5, R * 0.13, -R * 0.76, 0, -R * 0.8);
    x.bezierCurveTo(-R * 0.13, -R * 0.76, -R * 0.14, -R * 0.5, 0, -R * 0.22);
    x.fill();
    x.strokeStyle = 'rgba(245,192,74,0.2)'; x.lineWidth = 2; x.stroke();
    x.restore();
  }

  // kanji 紅蓮
  x.font = '900 236px "Cinzel", serif';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.shadowColor = 'rgba(225,29,72,0.8)'; x.shadowBlur = 40;
  x.fillStyle = 'rgba(255,120,140,0.32)';
  x.fillText('紅', -150, 20);
  x.fillText('蓮', 150, 20);
  x.shadowBlur = 0;
  x.strokeStyle = 'rgba(255,220,225,0.3)'; x.lineWidth = 2;
  x.strokeText('紅', -150, 20); x.strokeText('蓮', 150, 20);

  // inner ring / tick marks
  x.shadowBlur = 0;
  x.strokeStyle = 'rgba(225,29,72,0.3)'; x.lineWidth = 2;
  for (let i = 0; i < 48; i++) {
    x.save(); x.rotate((i / 48) * Math.PI * 2);
    x.beginPath(); x.moveTo(0, -R * 0.7); x.lineTo(0, -R * (i % 4 === 0 ? 0.66 : 0.68)); x.stroke();
    x.restore();
  }
  return toTexture(c);
}

export function makeBrick() {
  const W = 512, H = 512;
  const c = canvas(W, H);
  const x = c.getContext('2d');
  const R = rnd(777);
  x.fillStyle = '#2a1616'; x.fillRect(0, 0, W, H);
  const bh = 32, bw = 88;
  for (let row = 0; row < H / bh; row++) {
    const off = (row % 2) * (bw / 2);
    for (let col = -1; col < W / bw + 1; col++) {
      const bx = col * bw + off, by = row * bh;
      const g = 26 + Math.floor(R() * 26);
      x.fillStyle = `rgb(${g + 28},${g},${g})`;
      x.fillRect(bx + 2, by + 2, bw - 4, bh - 4);
      x.fillStyle = `rgba(255,255,255,${R() * 0.045})`;
      x.fillRect(bx + 2, by + 2, bw - 4, 2);
      x.fillStyle = `rgba(0,0,0,${0.06 + R() * 0.15})`;
      for (let k = 0; k < 3; k++) x.fillRect(bx + R() * bw, by + R() * bh, R() * 10, R() * 3);
    }
  }
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(0,0,0,0.45)');
  g.addColorStop(0.5, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.5)');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  return toTexture(c, { repeat: [3, 3] });
}

export function makeMetal() {
  const S = 256;
  const c = canvas(S, S);
  const x = c.getContext('2d');
  x.fillStyle = '#17181d'; x.fillRect(0, 0, S, S);
  const R = rnd(31);
  for (let i = 0; i < 1500; i++) {
    const g = 20 + R() * 50;
    x.fillStyle = `rgba(${g},${g + 2},${g + 6},${R() * 0.35})`;
    x.fillRect(R() * S, R() * S, 1, R() * 12);
  }
  x.strokeStyle = 'rgba(255,255,255,0.05)';
  for (let i = 1; i < 5; i++) { x.beginPath(); x.moveTo(0, i * S / 5); x.lineTo(S, i * S / 5); x.stroke(); }
  return toTexture(c, { repeat: [2, 2] });
}

export function makeFlame() {
  const S = 128;
  const c = canvas(S, S);
  const x = c.getContext('2d');
  const g = x.createRadialGradient(S / 2, S * 0.66, 4, S / 2, S * 0.6, S * 0.5);
  g.addColorStop(0, 'rgba(255,250,210,1)');
  g.addColorStop(0.22, 'rgba(255,205,90,0.95)');
  g.addColorStop(0.55, 'rgba(255,90,25,0.55)');
  g.addColorStop(1, 'rgba(180,20,5,0)');
  x.fillStyle = g;
  x.beginPath();
  x.moveTo(S / 2, 6);
  x.bezierCurveTo(S * 0.82, S * 0.38, S * 0.8, S * 0.82, S / 2, S * 0.96);
  x.bezierCurveTo(S * 0.2, S * 0.82, S * 0.18, S * 0.38, S / 2, 6);
  x.fill();
  return toTexture(c);
}
