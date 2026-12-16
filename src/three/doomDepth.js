import * as THREE from 'three';

const GRID_ROWS = 180;
const GRID_COLS = 150;
export const TOTAL_DOOM_WORDS = GRID_ROWS * GRID_COLS; // 27,000

function createRng(seed = 36000888) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/**
 * Classifies each normalized point (nx, ny) of `/doom-ref.jpg` into 3D volumetric layers:
 *   0 = aura  (radiant golden sunbeams, emerald storm clouds, ruined skyline)
 *   1 = armor (metallic pauldrons, chest plates, gauntlets, chain, greaves, fallen foe)
 *   2 = mask  (hood & iron mask)
 *   3 = cloak (flowing emerald green cape wings)
 */
function classifyDoomPixel(nx, ny, r, g, b, lum) {
  // 1. Hood & Iron Mask (top-center peak)
  const distMask = Math.hypot(nx / 0.13, (ny - 0.80) / 0.22);
  if (distMask < 1.05 && ny > 0.56) {
    const sphereZ = Math.sqrt(Math.max(0, 1 - distMask * distMask)) * 0.52;
    const faceFocus = Math.exp(-((nx * nx) / 0.004 + ((ny - 0.78) * (ny - 0.78)) / 0.009));
    const z = 0.36 + sphereZ + faceFocus * 0.24 + lum * 0.10;
    return { zone: 'mask', z, partType: 2 };
  }

  // 2. Shoulder Pauldrons, Chain, Armored Torso, Gauntlets & Greaves
  const torsoEll = Math.hypot((nx - 0.01) / 0.22, (ny - 0.26) / 0.36);
  const legEll = Math.hypot((nx - 0.01) / 0.14, (ny + 0.24) / 0.34);
  if ((torsoEll < 1.0 && (lum < 0.62 || g >= r * 0.92)) || (legEll < 1.0 && lum < 0.55)) {
    const bodyDist = Math.min(torsoEll, legEll);
    const bodyCurve = Math.sqrt(Math.max(0, 1 - bodyDist * bodyDist)) * 0.40;
    const chainHighlight = ny > 0.46 && ny < 0.60 && lum > 0.25 ? 0.16 : 0;
    const gauntletBoost =
      Math.exp(-(((nx + 0.17) ** 2) / 0.005 + ((ny - 0.03) ** 2) / 0.02)) * 0.22 +
      Math.exp(-(((nx - 0.17) ** 2) / 0.006 + ((ny - 0.12) ** 2) / 0.02)) * 0.22;
    const z = 0.20 + bodyCurve + chainHighlight + gauntletBoost + lum * 0.10;
    return { zone: 'armor', z, partType: 1 };
  }

  // 3. Fallen Foreground Sentinel (bottom center-left)
  const fgEll = Math.hypot((nx + 0.03) / 0.62, (ny + 0.86) / 0.32);
  if (fgEll < 1.0 && lum < 0.40) {
    const fgDepth = 0.34 + Math.sqrt(Math.max(0, 1 - fgEll * fgEll)) * 0.22 + lum * 0.08;
    return { zone: 'armor', z: fgDepth, partType: 1 };
  }

  // 4. Sweeping Emerald Green Cloak (tapered wings)
  const capeMaxRight = 0.20 + clamp((0.64 - ny) / 1.12, 0.0, 1.0) * 0.50;
  const capeMaxLeft = -0.18 - clamp((0.62 - ny) / 1.10, 0.0, 1.0) * 0.32;
  const inCapeShape = ny >= -0.48 && ny <= 0.64 && nx >= capeMaxLeft && nx <= capeMaxRight;
  const isEmeraldOrShadow = (g > r * 0.95 && g > b * 1.02 && lum < 0.56) || lum < 0.22;
  if (inCapeShape && isEmeraldOrShadow) {
    const wingDist = Math.abs(nx);
    const waveZ = Math.sin(nx * 9.0 + ny * 3.5) * 0.10;
    const z = 0.02 - wingDist * 0.36 + waveZ + (1.0 - lum) * 0.06;
    return { zone: 'cloak', z, partType: 3 };
  }

  // 5. Radiant Golden Sunbeams, Emerald Storm Sky & Ruined Skyline
  const z = -0.68 + lum * 0.28;
  return { zone: 'aura', z, partType: 0 };
}

/**
 * Loads `/doom-ref.jpg` and lays out 36,000 staggered "Dr Doom" instances across
 * the full 16:9 scene, sorted back-to-front by 3D depth for crisp per-pixel image fidelity.
 */
export async function generateDoomData(atlasMeta, imageUrl = `${import.meta.env.BASE_URL}doom-ref.jpg`) {
  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = reject;
    el.src = imageUrl;
  });

  const sampleW = 512;
  const sampleH = Math.round((img.height / img.width) * sampleW);
  const canvas = document.createElement('canvas');
  canvas.width = sampleW;
  canvas.height = sampleH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, sampleW, sampleH);
  const { data } = ctx.getImageData(0, 0, sampleW, sampleH);

  const worldH = 5.0;
  const worldW = worldH * (img.width / img.height);
  const cellW = worldW / GRID_COLS;
  const cellH = worldH / GRID_ROWS;

  const rand = createRng(36000888);
  const metaCount = atlasMeta.length;
  const items = new Array(TOTAL_DOOM_WORDS);

  let idx = 0;
  for (let row = 0; row < GRID_ROWS; row++) {
    // Bottom-to-top vCenter in [0, 1] and ny in [-1, 1]
    const vCenter = (row + 0.5) / GRID_ROWS;
    const ny = vCenter * 2.0 - 1.0;
    const stagger = (row * 0.382) % 1.0;

    for (let col = 0; col < GRID_COLS; col++) {
      const uCenter = ((col + stagger) % GRID_COLS) / GRID_COLS;
      const nx = uCenter * 2.0 - 1.0;

      // Sample classification pixel (canvas top-to-bottom py corresponds to 1 - vCenter)
      const px = clamp(Math.floor(uCenter * (sampleW - 1)), 0, sampleW - 1);
      const py = clamp(Math.floor((1.0 - vCenter) * (sampleH - 1)), 0, sampleH - 1);
      const off = (py * sampleW + px) * 4;
      const r = data[off] / 255;
      const g = data[off + 1] / 255;
      const b = data[off + 2] / 255;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;

      const { zone, z, partType } = classifyDoomPixel(nx, ny, r, g, b, lum);
      const m = atlasMeta[idx % metaCount];
      const baseScale = Math.min(cellH * 1.04, (cellW * 0.97) / m.aspect);

      const tx = (uCenter - 0.5) * worldW;
      const ty = (vCenter - 0.5) * worldH;
      const tz = z + (rand() - 0.5) * 0.015;

      const theta = rand() * Math.PI * 2;
      const radius = 4.5 + rand() * 11.0;

      const delay =
        zone === 'aura'
          ? rand() * 0.28
          : zone === 'cloak'
          ? 0.08 + rand() * 0.40
          : zone === 'armor'
          ? 0.16 + rand() * 0.42
          : 0.24 + rand() * 0.40;

      items[idx] = {
        sx: Math.cos(theta) * radius,
        sy: (rand() - 0.45) * 8.5,
        sz: Math.sin(theta) * radius * 0.85 - 1.2,
        tx,
        ty,
        tz,
        uCenter,
        vCenter,
        uWidth: (baseScale * m.aspect) / worldW,
        vHeight: baseScale / worldH,
        nx,
        zone,
        partType,
        aspect: m.aspect,
        baseScale,
        delay,
        m,
      };
      idx++;
    }
  }

  // Sort back-to-front by target Z so alpha-blended anti-aliased text never Z-fights
  items.sort((a, b) => a.tz - b.tz);

  const count = items.length;
  const startPos = new Float32Array(count * 3);
  const targetPos = new Float32Array(count * 3);
  const rightVec = new Float32Array(count * 3);
  const upVec = new Float32Array(count * 3);
  const uvRect = new Float32Array(count * 4);
  const imgBounds = new Float32Array(count * 4);
  const meta = new Float32Array(count * 4);

  for (let i = 0; i < count; i++) {
    const it = items[i];
    const i3 = i * 3;
    const i4 = i * 4;

    startPos[i3] = it.sx;
    startPos[i3 + 1] = it.sy;
    startPos[i3 + 2] = it.sz;

    targetPos[i3] = it.tx;
    targetPos[i3 + 1] = it.ty;
    targetPos[i3 + 2] = it.tz;

    let rx = 1.0;
    let ry = 0.0;
    let rz = -it.nx * 0.10;
    if (it.zone === 'cloak') {
      ry = it.nx * 0.08;
      rz = -it.nx * 0.18;
    }
    const rLen = Math.hypot(rx, ry, rz) || 1;
    rightVec[i3] = rx / rLen;
    rightVec[i3 + 1] = ry / rLen;
    rightVec[i3 + 2] = rz / rLen;

    upVec[i3] = 0.0;
    upVec[i3 + 1] = 1.0;
    upVec[i3 + 2] = 0.0;

    uvRect[i4] = it.m.u0;
    uvRect[i4 + 1] = it.m.v0;
    uvRect[i4 + 2] = it.m.uSpan;
    uvRect[i4 + 3] = it.m.vSpan;

    imgBounds[i4] = it.uCenter;
    imgBounds[i4 + 1] = it.vCenter;
    imgBounds[i4 + 2] = it.uWidth;
    imgBounds[i4 + 3] = it.vHeight;

    meta[i4] = it.aspect;
    meta[i4 + 1] = it.baseScale;
    meta[i4 + 2] = it.delay;
    meta[i4 + 3] = it.partType;
  }

  return {
    count,
    startPos,
    targetPos,
    rightVec,
    upVec,
    uvRect,
    imgBounds,
    meta,
  };
}
