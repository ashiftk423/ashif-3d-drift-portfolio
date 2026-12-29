import * as THREE from 'three';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

// Deterministic pseudo-random helper so puddles/windows look identical and crisp each load
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export interface PBRTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  bumpMap?: THREE.CanvasTexture;
  aoMap?: THREE.CanvasTexture;
  emissiveMap?: THREE.CanvasTexture;
}

/**
 * Generates a real tangent-space Normal Map from a grayscale height canvas using a Sobel filter.
 */
function heightCanvasToNormalMap(heightCanvas: HTMLCanvasElement, strength = 2.6): HTMLCanvasElement {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const srcCtx = heightCanvas.getContext('2d')!;
  const src = srcCtx.getImageData(0, 0, w, h).data;

  const [out, outCtx] = makeCanvas(w, h);
  const dst = outCtx.createImageData(w, h);
  const d = dst.data;

  const sample = (x: number, y: number): number => {
    const cx = (x + w) % w;
    const cy = (y + h) % h;
    return src[(cy * w + cx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);
      const dz = 1.0 / strength;
      const invLen = 1.0 / Math.hypot(dx, dy, dz);

      const idx = (y * w + x) * 4;
      d[idx] = Math.round(((-dx * invLen) * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round(((-dy * invLen) * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round(((dz * invLen) * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  outCtx.putImageData(dst, 0, 0);
  return out;
}

export interface WetConcreteMaps {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  aoMap: THREE.CanvasTexture;
  puddleMask: THREE.CanvasTexture;
}

/**
 * Generates seamless-ish wet cyberpunk rooftop concrete slabs with expansion joints,
 * weathered tire/foot grit, and glossy puddle pools (very low roughness = sharp neon reflections).
 */
export function createWetConcreteMaps(repeat = 5): WetConcreteMaps {
  const size = 1024;
  const rng = seeded(4049);

  const [albedoC, aCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const [aoC, aoCtx] = makeCanvas(size, size);
  const [puddleC, pCtx] = makeCanvas(size, size);

  // Base damp charcoal concrete
  aCtx.fillStyle = '#181c24';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#c8c8c8'; // rough damp concrete (~0.78)
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  aoCtx.fillStyle = '#ffffff';
  aoCtx.fillRect(0, 0, size, size);
  pCtx.fillStyle = '#101010'; // tiny baseline dampness
  pCtx.fillRect(0, 0, size, size);

  // Slab grid (4x4 slabs per tile)
  const slabs = 4;
  const step = size / slabs;
  for (let gx = 0; gx < slabs; gx++) {
    for (let gy = 0; gy < slabs; gy++) {
      const shade = 20 + Math.floor(rng() * 14);
      aCtx.fillStyle = `rgb(${shade}, ${shade + 4}, ${shade + 11})`;
      aCtx.fillRect(gx * step + 3, gy * step + 3, step - 6, step - 6);

      const rVal = 175 + Math.floor(rng() * 45);
      rCtx.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
      rCtx.fillRect(gx * step + 3, gy * step + 3, step - 6, step - 6);
    }
  }

  // Fine aggregate grain & grime mottling
  for (let i = 0; i < 6500; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rad = 1 + rng() * 3.5;
    const v = 12 + Math.floor(rng() * 30);
    aCtx.fillStyle = `rgba(${v},${v + 3},${v + 8},0.22)`;
    aCtx.fillRect(x, y, rad, rad);

    const bv = 90 + Math.floor(rng() * 80);
    bCtx.fillStyle = `rgba(${bv},${bv},${bv},0.25)`;
    bCtx.fillRect(x, y, rad, rad);
  }

  // Expansion joints / drainage grooves + subtle AO darkening
  aCtx.strokeStyle = '#090b10';
  aCtx.lineWidth = 6;
  rCtx.strokeStyle = '#e8e8e8';
  rCtx.lineWidth = 6;
  bCtx.strokeStyle = '#181818';
  bCtx.lineWidth = 8;
  aoCtx.strokeStyle = '#383838';
  aoCtx.lineWidth = 18;
  for (let i = 0; i <= slabs; i++) {
    const p = i * step;
    aCtx.beginPath(); aCtx.moveTo(p, 0); aCtx.lineTo(p, size); aCtx.stroke();
    aCtx.beginPath(); aCtx.moveTo(0, p); aCtx.lineTo(size, p); aCtx.stroke();
    rCtx.beginPath(); rCtx.moveTo(p, 0); rCtx.lineTo(p, size); rCtx.stroke();
    rCtx.beginPath(); rCtx.moveTo(0, p); rCtx.lineTo(size, p); rCtx.stroke();
    bCtx.beginPath(); bCtx.moveTo(p, 0); bCtx.lineTo(p, size); bCtx.stroke();
    bCtx.beginPath(); bCtx.moveTo(0, p); bCtx.lineTo(size, p); bCtx.stroke();
    aoCtx.beginPath(); aoCtx.moveTo(p, 0); aoCtx.lineTo(p, size); aoCtx.stroke();
    aoCtx.beginPath(); aoCtx.moveTo(0, p); aoCtx.lineTo(size, p); aoCtx.stroke();
  }

  // Glossy rain puddles — dark albedo + near-zero roughness + bright puddle mask for planar Reflector
  for (let i = 0; i < 16; i++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const rx = 68 + rng() * 165;
    const ry = 50 + rng() * 140;
    const rot = rng() * Math.PI;

    // Puddle reflection mask (white = mirror puddle reflecting real neon scene!)
    pCtx.save();
    pCtx.translate(cx, cy);
    pCtx.rotate(rot);
    const pg = pCtx.createRadialGradient(0, 0, rx * 0.14, 0, 0, rx);
    pg.addColorStop(0, 'rgba(255,255,255,0.96)');
    pg.addColorStop(0.62, 'rgba(225,225,225,0.88)');
    pg.addColorStop(0.86, 'rgba(95,95,95,0.42)');
    pg.addColorStop(1, 'rgba(0,0,0,0)');
    pCtx.fillStyle = pg;
    pCtx.scale(1, ry / rx);
    pCtx.beginPath();
    pCtx.arc(0, 0, rx, 0, Math.PI * 2);
    pCtx.fill();
    pCtx.restore();

    // Roughness puddle (smooth dark core = shiny!)
    rCtx.save();
    rCtx.translate(cx, cy);
    rCtx.rotate(rot);
    const rg = rCtx.createRadialGradient(0, 0, rx * 0.15, 0, 0, rx);
    rg.addColorStop(0, 'rgba(8,8,8,0.98)');
    rg.addColorStop(0.68, 'rgba(18,18,18,0.92)');
    rg.addColorStop(0.88, 'rgba(65,65,65,0.55)');
    rg.addColorStop(1, 'rgba(190,190,190,0)');
    rCtx.fillStyle = rg;
    rCtx.scale(1, ry / rx);
    rCtx.beginPath();
    rCtx.arc(0, 0, rx, 0, Math.PI * 2);
    rCtx.fill();
    rCtx.restore();

    // Darken wet albedo inside puddles
    aCtx.save();
    aCtx.translate(cx, cy);
    aCtx.rotate(rot);
    const ag = aCtx.createRadialGradient(0, 0, rx * 0.1, 0, 0, rx);
    ag.addColorStop(0, 'rgba(6,10,18,0.72)');
    ag.addColorStop(0.75, 'rgba(8,12,20,0.45)');
    ag.addColorStop(1, 'rgba(8,12,20,0)');
    aCtx.fillStyle = ag;
    aCtx.scale(1, ry / rx);
    aCtx.beginPath();
    aCtx.arc(0, 0, rx, 0, Math.PI * 2);
    aCtx.fill();
    aCtx.restore();

    // Flatten bump inside water
    bCtx.save();
    bCtx.translate(cx, cy);
    bCtx.rotate(rot);
    const bg = bCtx.createRadialGradient(0, 0, rx * 0.1, 0, 0, rx);
    bg.addColorStop(0, 'rgba(128,128,128,0.95)');
    bg.addColorStop(0.75, 'rgba(128,128,128,0.65)');
    bg.addColorStop(1, 'rgba(128,128,128,0)');
    bCtx.fillStyle = bg;
    bCtx.scale(1, ry / rx);
    bCtx.beginPath();
    bCtx.arc(0, 0, rx, 0, Math.PI * 2);
    bCtx.fill();
    bCtx.restore();
  }

  // Subtle painted safety markings / scratches
  aCtx.strokeStyle = 'rgba(0, 240, 255, 0.06)';
  aCtx.lineWidth = 2;
  for (let i = 0; i < 6; i++) {
    const y = (i + 0.5) * (size / 6);
    aCtx.beginPath();
    aCtx.moveTo(0, y);
    aCtx.lineTo(size, y);
    aCtx.stroke();
  }

  const normalC = heightCanvasToNormalMap(bumpC, 2.8);

  const configure = (c: HTMLCanvasElement, isColor: boolean): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat, repeat);
    tex.anisotropy = 16;
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };

  return {
    map: configure(albedoC, true),
    roughnessMap: configure(roughC, false),
    bumpMap: configure(bumpC, false),
    normalMap: configure(normalC, false),
    aoMap: configure(aoC, false),
    puddleMask: configure(puddleC, false),
  };
}

/**
 * Generates diamond-plate / brushed industrial steel PBR set (with real Sobel normal map).
 */
export function createBrushedMetalPBR(baseHex = '#1c2430', repeat = 2): PBRTextureSet {
  const size = 512;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [heightC, hCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const rng = seeded(7711);

  aCtx.fillStyle = baseHex;
  aCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#5c5c5c';
  rCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 1100; i++) {
    const y = rng() * size;
    const alpha = 0.02 + rng() * 0.07;
    aCtx.strokeStyle = rng() > 0.5 ? `rgba(210,235,255,${alpha})` : `rgba(0,0,0,${alpha})`;
    aCtx.beginPath();
    aCtx.moveTo(0, y);
    aCtx.lineTo(size, y);
    aCtx.stroke();

    const rv = 70 + Math.floor(rng() * 75);
    rCtx.strokeStyle = `rgba(${rv},${rv},${rv},0.22)`;
    rCtx.beginPath();
    rCtx.moveTo(0, y);
    rCtx.lineTo(size, y);
    rCtx.stroke();

    const hv = 110 + Math.floor(rng() * 35);
    hCtx.strokeStyle = `rgba(${hv},${hv},${hv},0.25)`;
    hCtx.beginPath();
    hCtx.moveTo(0, y);
    hCtx.lineTo(size, y);
    hCtx.stroke();
  }

  // Panel seam + bolts
  aCtx.strokeStyle = 'rgba(0,0,0,0.5)';
  aCtx.lineWidth = 4;
  aCtx.strokeRect(4, 4, size - 8, size - 8);
  hCtx.strokeStyle = '#202020';
  hCtx.lineWidth = 6;
  hCtx.strokeRect(4, 4, size - 8, size - 8);
  rCtx.strokeStyle = '#c8c8c8';
  rCtx.lineWidth = 6;
  rCtx.strokeRect(4, 4, size - 8, size - 8);

  for (const x of [20, size - 20]) {
    for (const y of [20, size / 2, size - 20]) {
      aCtx.fillStyle = 'rgba(200,220,245,0.28)';
      aCtx.beginPath(); aCtx.arc(x, y, 4, 0, Math.PI * 2); aCtx.fill();
      hCtx.fillStyle = '#e0e0e0';
      hCtx.beginPath(); hCtx.arc(x, y, 4, 0, Math.PI * 2); hCtx.fill();
    }
  }

  const normalC = heightCanvasToNormalMap(heightC, 2.2);
  const cfg = (c: HTMLCanvasElement, isColor: boolean): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat, repeat);
    tex.anisotropy = 8;
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };
  return {
    map: cfg(albedoC, true),
    roughnessMap: cfg(roughC, false),
    normalMap: cfg(normalC, false),
  };
}

/**
 * Generates corrugated server-rack / industrial louver texture with blinking-style emissive status LEDs.
 */
export function createServerRackPBR(): PBRTextureSet {
  const size = 512;
  const [aC, aCtx] = makeCanvas(size, size);
  const [hC, hCtx] = makeCanvas(size, size);
  const [eC, eCtx] = makeCanvas(size, size);
  const rng = seeded(5519);

  aCtx.fillStyle = '#111824';
  aCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#505050';
  hCtx.fillRect(0, 0, size, size);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  const slots = 16;
  const sh = size / slots;
  for (let i = 0; i < slots; i++) {
    const y = i * sh;
    aCtx.fillStyle = i % 2 === 0 ? '#1b2434' : '#141c29';
    aCtx.fillRect(18, y + 4, size - 36, sh - 8);
    hCtx.fillStyle = '#b0b0b0';
    hCtx.fillRect(18, y + 4, size - 36, sh - 8);

    // Louver ventilation slots
    for (let x = 36; x < size - 130; x += 22) {
      aCtx.fillStyle = '#05080f';
      aCtx.fillRect(x, y + 10, 12, sh - 20);
      hCtx.fillStyle = '#141414';
      hCtx.fillRect(x, y + 10, 12, sh - 20);
    }

    // Status LED indicators on right side
    for (let l = 0; l < 4; l++) {
      if (rng() > 0.25) {
        const col = rng() > 0.72 ? '#ff2e93' : rng() > 0.4 ? '#00f0ff' : '#00ff9d';
        const lx = size - 110 + l * 18;
        const ly = y + sh / 2 - 3;
        eCtx.fillStyle = col;
        eCtx.fillRect(lx, ly, 8, 6);
        aCtx.fillStyle = col;
        aCtx.fillRect(lx, ly, 8, 6);
      }
    }
  }

  const nC = heightCanvasToNormalMap(hC, 3.0);
  const cfg = (c: HTMLCanvasElement, isColor: boolean): THREE.CanvasTexture => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    if (isColor) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };
  return {
    map: cfg(aC, true),
    roughnessMap: cfg(hC, false),
    normalMap: cfg(nC, false),
    emissiveMap: cfg(eC, true),
  };
}

/**
 * Generates soft radial smoke/mist sprite texture for volumetric ground steam & dust motes.
 */
export function createSoftParticleTexture(): THREE.CanvasTexture {
  const size = 128;
  const [c, ctx] = makeCanvas(size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,0.65)');
  g.addColorStop(0.35, 'rgba(200,230,255,0.28)');
  g.addColorStop(0.75, 'rgba(130,180,255,0.06)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Brushed dark metal texture for racks, canopies, railings, and equipment.
 */
export function createBrushedMetalTexture(baseHex = '#1c2430'): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  const rng = seeded(7711);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 900; i++) {
    const y = rng() * 512;
    const alpha = 0.02 + rng() * 0.06;
    ctx.strokeStyle = rng() > 0.5 ? `rgba(210,235,255,${alpha})` : `rgba(0,0,0,${alpha})`;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }
  // Panel rivets & seam
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 3;
  ctx.strokeRect(4, 4, 504, 504);
  ctx.fillStyle = 'rgba(200,220,245,0.22)';
  for (const x of [16, 496]) {
    for (const y of [16, 256, 496]) {
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Procedural night-city skyscraper façade with warm, cool, cyan, and magenta lit office bands.
 */
export function createBuildingWindowTexture(seedNum: number): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  const rng = seeded(seedNum);
  const w = 256;
  const h = 512;
  const [albedoC, aCtx] = makeCanvas(w, h);
  const [emC, eCtx] = makeCanvas(w, h);

  aCtx.fillStyle = '#090d16';
  aCtx.fillRect(0, 0, w, h);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);

  const cols = 8 + Math.floor(rng() * 6);
  const rows = 26 + Math.floor(rng() * 14);
  const cw = w / cols;
  const rh = h / rows;

  const palette = ['#8ee8ff', '#ffd59a', '#ff70c0', '#60a5fa', '#e0f2fe', '#c084fc'];
  const primaryAccent = palette[Math.floor(rng() * palette.length)];

  for (let r = 0; r < rows; r++) {
    const floorLitChance = rng() > 0.35 ? 0.38 : 0.08;
    const isMechFloor = r % 11 === 0;
    if (isMechFloor) {
      aCtx.fillStyle = '#06080d';
      aCtx.fillRect(0, r * rh, w, rh);
      continue;
    }
    for (let col = 0; col < cols; col++) {
      if (rng() < floorLitChance) {
        const useAccent = rng() < 0.25;
        const color = useAccent ? primaryAccent : rng() < 0.55 ? '#ffe1b5' : '#9fe3ff';
        const alpha = 0.45 + rng() * 0.55;
        aCtx.fillStyle = color;
        aCtx.globalAlpha = alpha;
        aCtx.fillRect(col * cw + 2, r * rh + 2, cw - 4, rh - 5);

        eCtx.fillStyle = color;
        eCtx.globalAlpha = alpha;
        eCtx.fillRect(col * cw + 2, r * rh + 2, cw - 4, rh - 5);
      } else {
        aCtx.globalAlpha = 1;
        aCtx.fillStyle = '#111827';
        aCtx.fillRect(col * cw + 2, r * rh + 2, cw - 4, rh - 5);
      }
    }
  }
  aCtx.globalAlpha = 1;
  eCtx.globalAlpha = 1;

  // Occasional glowing horizontal neon trim band near top
  if (rng() > 0.35) {
    const bandY = 18 + Math.floor(rng() * 50);
    eCtx.fillStyle = primaryAccent;
    eCtx.fillRect(0, bandY, w, 5);
    aCtx.fillStyle = primaryAccent;
    aCtx.fillRect(0, bandY, w, 5);
  }

  const map = new THREE.CanvasTexture(albedoC);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;

  const emissiveMap = new THREE.CanvasTexture(emC);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;

  return { map, emissiveMap };
}

export function createNeonSignTexture(
  text: string,
  subtext: string,
  color: string
): THREE.CanvasTexture {
  const w = 1024;
  const h = 256;
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#060912';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = color;
  ctx.lineWidth = 10;
  ctx.shadowColor = color;
  ctx.shadowBlur = 24;
  ctx.strokeRect(16, 16, w - 32, h - 32);

  ctx.textAlign = 'center';
  ctx.font = '900 84px Orbitron, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = color;
  ctx.shadowBlur = 32;
  ctx.fillText(text, w / 2, 134);

  ctx.shadowBlur = 12;
  ctx.font = '600 28px JetBrains Mono, monospace';
  ctx.fillStyle = color;
  ctx.fillText(subtext, w / 2, 204);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Soft oval ground contact shadow texture anchored right beneath the car/drone
 * so vehicles look heavy, grounded, and physically lit.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const [c, ctx] = makeCanvas(w, h);
  ctx.clearRect(0, 0, w, h);
  const g = ctx.createRadialGradient(w / 2, h / 2, 18, w / 2, h / 2, h * 0.48);
  g.addColorStop(0, 'rgba(0,0,0,0.88)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.52)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.scale(0.56, 1);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, h * 0.48, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates crisp corner billboard texture with Ashif's real section headline,
 * bullet highlights, and glowing [E] READ badge right inside the 3D scene!
 */
export function createCornerBillboardTexture(
  code: string,
  title: string,
  subtitle: string,
  items: string[],
  accent: string
): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const [c, ctx] = makeCanvas(w, h);

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#040914');
  grad.addColorStop(1, '#0d1328');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle scanlines
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  for (let y = 0; y < h; y += 6) ctx.fillRect(0, y, w, 2);

  // Glowing frame
  ctx.strokeStyle = accent;
  ctx.lineWidth = 10;
  ctx.shadowColor = accent;
  ctx.shadowBlur = 18;
  ctx.strokeRect(16, 16, w - 32, h - 32);
  ctx.shadowBlur = 0;

  // Header strip
  ctx.fillStyle = accent;
  ctx.font = '700 26px JetBrains Mono, monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`${code}  //  ${subtitle.toUpperCase()}`, 48, 72);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffb800';
  ctx.fillText('[E] READ', w - 48, 72);

  ctx.textAlign = 'left';
  ctx.font = '900 72px Orbitron, sans-serif';
  ctx.fillStyle = '#f2f9ff';
  ctx.fillText(title.toUpperCase(), 48, 164);

  // Accent bar
  ctx.fillStyle = accent;
  ctx.fillRect(48, 186, 220, 7);

  // Bullet highlights
  ctx.font = '600 32px Rajdhani, sans-serif';
  ctx.fillStyle = '#d4e8fc';
  items.slice(0, 4).forEach((line, i) => {
    const trimmed = line.length > 56 ? `${line.slice(0, 53)}...` : line;
    ctx.fillStyle = accent;
    ctx.fillText('▸', 48, 256 + i * 54);
    ctx.fillStyle = '#e5f3ff';
    ctx.fillText(trimmed, 82, 256 + i * 54);
  });

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Generates a realistic dark neon sky dome gradient + distant cloud tint
 * used both visually and for PMREM metallic/wet-puddle reflections.
 */
export function createNightSkyTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const [c, ctx] = makeCanvas(w, h);

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#02040a');
  grad.addColorStop(0.32, '#071124');
  grad.addColorStop(0.50, '#101b36');
  grad.addColorStop(0.56, '#1f1840');
  grad.addColorStop(0.62, '#0d1a33');
  grad.addColorStop(1.0, '#03050a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle magenta & cyan city light pollution glow along the horizon
  const cyanGlow = ctx.createRadialGradient(w * 0.25, h * 0.54, 10, w * 0.25, h * 0.54, 290);
  cyanGlow.addColorStop(0, 'rgba(0, 220, 255, 0.28)');
  cyanGlow.addColorStop(1, 'rgba(0, 220, 255, 0)');
  ctx.fillStyle = cyanGlow;
  ctx.fillRect(0, 0, w, h);

  const magGlow = ctx.createRadialGradient(w * 0.72, h * 0.52, 10, w * 0.72, h * 0.52, 310);
  magGlow.addColorStop(0, 'rgba(255, 46, 147, 0.26)');
  magGlow.addColorStop(1, 'rgba(255, 46, 147, 0)');
  ctx.fillStyle = magGlow;
  ctx.fillRect(0, 0, w, h);

  const amberGlow = ctx.createRadialGradient(w * 0.5, h * 0.57, 10, w * 0.5, h * 0.57, 220);
  amberGlow.addColorStop(0, 'rgba(255, 170, 40, 0.16)');
  amberGlow.addColorStop(1, 'rgba(255, 170, 40, 0)');
  ctx.fillStyle = amberGlow;
  ctx.fillRect(0, 0, w, h);

  // Sparse faint stars high above the smog
  const rng = seeded(9911);
  for (let i = 0; i < 160; i++) {
    const x = rng() * w;
    const y = rng() * h * 0.34;
    const alpha = 0.18 + rng() * 0.55;
    ctx.fillStyle = `rgba(215, 238, 255, ${alpha})`;
    ctx.fillRect(x, y, rng() > 0.85 ? 2 : 1.2, rng() > 0.85 ? 2 : 1.2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
