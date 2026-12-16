import * as THREE from 'three';

export const TOTAL_MANTRAS = 32000;

function createRng(seed = 32000108) {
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
 * Classifies each pixel of hanuman-ref.jpg into full-body anatomical zones
 * and estimates true 3D volumetric depth (z):
 *   0 = ambient dark-emerald sky aura
 *   1 = full seated body (torso, muscular arms, mudra hands, crossed lotus legs, base)
 *   2 = head, tilak, silver beard & golden "Shri Ram" shawl/ribbons
 *   3 = complete continuous curved tail (from back arch -> overhead -> golden bell -> white tuft)
 */
function classifyPixel(nx, ny, r, g, b, lum) {
  // 1. Complete continuous curved tail (left lower curve behind shoulder -> overhead arch -> bell & tuft)
  const inUpperTail = ny > 0.34 && ny < 0.68 && (r >= g * 0.85 || lum > 0.13);
  const inLeftTailStem =
    nx < -0.32 && nx > -0.66 && ny >= -0.05 && ny <= 0.36 && (r >= g * 0.88 || lum > 0.14);
  if ((inUpperTail || inLeftTailStem) && lum > 0.08) {
    const arcT = clamp((nx + 0.62) / 1.45, 0, 1);
    const z = -0.48 + arcT * 0.76 + (lum - 0.25) * 0.18;
    return { zone: 'tail', z, partType: 3 };
  }

  // 2. Head, topknot, tilak, face & silver beard
  const distHead = Math.hypot(nx / 0.22, (ny - 0.17) / 0.21);
  if (distHead < 1.05 && lum > 0.075) {
    const sphereZ = Math.sqrt(Math.max(0, 1 - distHead * distHead)) * 0.62;
    const tilakBoost = Math.abs(nx) < 0.08 && ny > 0.16 && ny < 0.32 ? 0.18 : 0;
    const beardBoost = Math.abs(nx) < 0.16 && ny > -0.02 && ny < 0.16 ? 0.16 : 0;
    const z = 0.25 + sphereZ + tilakBoost + beardBoost + lum * 0.14;
    return { zone: 'head', z, partType: 2 };
  }

  // Flowing golden ribbons (top right behind head + lower right waist)
  const inTopRibbon = nx > 0.1 && nx < 0.56 && ny > 0.16 && ny < 0.36 && r > 0.25 && g > 0.2 && lum > 0.12;
  const inWaistRibbon = nx > 0.54 && nx < 0.96 && ny > -0.64 && ny < -0.32 && (r > 0.16 || lum > 0.11);
  if (inTopRibbon || inWaistRibbon) {
    const z = -0.15 + Math.sin(nx * 6.0) * 0.14 + lum * 0.12;
    return { zone: 'torso', z, partType: 2 };
  }

  // 3. Broad shoulders, muscular arms, forearms, chest, golden shawl, rudraksha mala & mudra hands
  const torsoDist = Math.hypot(nx / 0.64, (ny + 0.19) / 0.41);
  if (ny <= 0.16 && ny >= -0.58 && torsoDist < 1.06 && (lum > 0.038 || r > 0.055)) {
    const torsoCurve = Math.sqrt(Math.max(0, 1 - torsoDist * torsoDist)) * 0.52;
    const mudraFocus = Math.exp(-((nx * nx) / 0.07 + ((ny + 0.48) * (ny + 0.48)) / 0.035));
    const armFocus = Math.exp(-(((Math.abs(nx) - 0.44) ** 2) / 0.04 + ((ny + 0.25) * (ny + 0.25)) / 0.07));
    const z = 0.12 + torsoCurve + mudraFocus * 0.52 + armFocus * 0.22 + lum * 0.14;

    const isGoldenShawl = r > 0.38 && g > 0.26 && b < 0.24 && ny > -0.28 && ny < 0.14;
    return { zone: 'torso', z, partType: isGoldenShawl ? 2 : 1 };
  }

  // 4. Crimson waistband, crossed lotus legs, knees & seated rock base
  const legDist = Math.hypot(nx / 0.96, (ny + 0.71) / 0.27);
  if (ny < -0.44 && ny >= -0.98 && legDist < 1.06 && (lum > 0.032 || b > 0.045 || r > 0.045)) {
    const kneeFocus = Math.exp(-(((Math.abs(nx) - 0.48) ** 2) / 0.11 + ((ny + 0.68) * (ny + 0.68)) / 0.04));
    const lapFocus = Math.exp(-((nx * nx) / 0.14 + ((ny + 0.64) * (ny + 0.64)) / 0.035));
    const legArc = Math.sqrt(Math.max(0, 1 - legDist * legDist)) * 0.48;
    const z = 0.15 + legArc + kneeFocus * 0.46 + lapFocus * 0.55 + lum * 0.12;
    return { zone: 'legs', z, partType: 1 };
  }

  // 5. Subtle emerald storm aura in background
  return { zone: 'aura', z: -0.75 + (lum - 0.1) * 0.35, partType: 0 };
}

function buildWeightedSampler(bucket) {
  let total = 0;
  for (let i = 0; i < bucket.length; i++) {
    total += bucket[i].w;
    bucket[i].cum = total;
  }
  return { bucket, total };
}

function pickWeighted(sampler, rand) {
  const { bucket, total } = sampler;
  const target = rand() * total;
  let lo = 0;
  let hi = bucket.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bucket[mid].cum < target) lo = mid + 1;
    else hi = mid;
  }
  return bucket[lo];
}

/**
 * Loads `/hanuman-ref.jpg`, performs stratified importance sampling across every
 * anatomical region (head, torso/arms/mudra, lotus legs, full tail, aura) so
 * the complete seated body renders in rich, balanced 3D Devanagari typography.
 */
export async function generateHanumanData(atlasMeta, imageUrl = `${import.meta.env.BASE_URL}hanuman-ref.jpg`) {
  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = reject;
    el.src = imageUrl;
  });

  const sampleW = 440;
  const sampleH = Math.round((img.height / img.width) * sampleW);
  const canvas = document.createElement('canvas');
  canvas.width = sampleW;
  canvas.height = sampleH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, sampleW, sampleH);
  const { data } = ctx.getImageData(0, 0, sampleW, sampleH);

  const buckets = {
    head: [],
    torso: [],
    legs: [],
    tail: [],
    aura: [],
  };

  for (let py = 0; py < sampleH; py++) {
    const ny = 1.0 - (py / (sampleH - 1)) * 2.0;
    for (let px = 0; px < sampleW; px++) {
      const nx = (px / (sampleW - 1)) * 2.0 - 1.0;
      const off = (py * sampleW + px) * 4;
      const r = data[off] / 255;
      const g = data[off + 1] / 255;
      const b = data[off + 2] / 255;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;

      const offR = (py * sampleW + Math.min(sampleW - 1, px + 1)) * 4;
      const offD = (Math.min(sampleH - 1, py + 1) * sampleW + px) * 4;
      const lumR = (0.299 * data[offR] + 0.587 * data[offR + 1] + 0.114 * data[offR + 2]) / 255;
      const lumD = (0.299 * data[offD] + 0.587 * data[offD + 1] + 0.114 * data[offD + 2]) / 255;
      const edge = Math.abs(lum - lumR) + Math.abs(lum - lumD);

      const { zone, z, partType } = classifyPixel(nx, ny, r, g, b, lum);

      if (zone === 'aura') {
        if (lum > 0.09) {
          buckets.aura.push({ nx, ny, r, g, b, lum, z, partType, w: Math.pow(lum, 1.4) });
        }
      } else {
        // Structural base weight guarantees dark arms, knees, lotus legs & tail stem fill evenly
        const w = 0.55 + Math.pow(lum, 0.75) * 2.2 + edge * 3.2;
        buckets[zone].push({ nx, ny, r, g, b, lum, z, partType, w });
      }
    }
  }

  const samplers = {
    head: buildWeightedSampler(buckets.head),
    torso: buildWeightedSampler(buckets.torso),
    legs: buildWeightedSampler(buckets.legs),
    tail: buildWeightedSampler(buckets.tail),
    aura: buildWeightedSampler(buckets.aura),
  };

  // Explicit anatomical allocation totaling 32,000 instances
  const allocations = [
    { key: 'head', quota: 5200 },
    { key: 'torso', quota: 11800 },
    { key: 'legs', quota: 9200 },
    { key: 'tail', quota: 4600 },
    { key: 'aura', quota: 1200 },
  ];

  const rand = createRng(32000108);
  const count = TOTAL_MANTRAS;
  const langCount = atlasMeta.length;

  const startPos = new Float32Array(count * 3);
  const targetPos = new Float32Array(count * 3);
  const rightVec = new Float32Array(count * 3);
  const upVec = new Float32Array(count * 3);
  const uvRect = new Float32Array(count * 4);
  const color = new Float32Array(count * 3);
  const meta = new Float32Array(count * 4);

  const worldH = 6.2;
  const worldW = worldH * (img.width / img.height);
  let idx = 0;

  for (let a = 0; a < allocations.length; a++) {
    const { key, quota } = allocations[a];
    const sampler = samplers[key];
    const limit = a === allocations.length - 1 ? count - idx : quota;

    for (let k = 0; k < limit && idx < count; k++) {
      const c = pickWeighted(sampler, rand);
      const i3 = idx * 3;
      const i4 = idx * 4;

      const jx = (rand() - 0.5) * (2.2 / sampleW);
      const jy = (rand() - 0.5) * (2.2 / sampleH);
      const tx = (c.nx + jx) * (worldW * 0.5);
      const ty = (c.ny + jy) * (worldH * 0.5);
      const tz = c.z + (rand() - 0.5) * (c.partType === 0 ? 0.5 : 0.11);

      const theta = rand() * Math.PI * 2;
      const radius = 4.5 + rand() * 10.5;
      startPos[i3] = Math.cos(theta) * radius;
      startPos[i3 + 1] = (rand() - 0.45) * 9.0;
      startPos[i3 + 2] = Math.sin(theta) * radius * 0.8 - 1.0;

      targetPos[i3] = tx;
      targetPos[i3 + 1] = ty;
      targetPos[i3 + 2] = tz;

      let rx = 1.0;
      let ry = 0.0;
      let rz = -c.nx * 0.16;
      if (key === 'tail') {
        const slope = c.ny > 0.34 ? -c.nx * 0.65 : 0.45;
        rx = 1.0;
        ry = slope;
        rz = 0.14;
      }
      const rLen = Math.hypot(rx, ry, rz) || 1;
      rightVec[i3] = rx / rLen;
      rightVec[i3 + 1] = ry / rLen;
      rightVec[i3 + 2] = rz / rLen;

      upVec[i3] = 0.0;
      upVec[i3 + 1] = 1.0;
      upVec[i3 + 2] = 0.0;

      // Favor "जय श्री राम" (0) & "श्री राम" (1) on the golden shawl/face, while weaving all Hanuman Chalisa verses
      let phraseIdx;
      if (c.partType === 2 && rand() < 0.45) {
        phraseIdx = rand() < 0.65 ? 0 : 1;
      } else if (rand() < 0.18) {
        phraseIdx = rand() < 0.6 ? 0 : 6; // "जय श्री राम" & "जय हनुमान ज्ञान गुन सागर"
      } else {
        phraseIdx = Math.floor(rand() * langCount);
      }

      const m = atlasMeta[phraseIdx];
      uvRect[i4] = m.u0;
      uvRect[i4 + 1] = m.v0;
      uvRect[i4 + 2] = m.uSpan;
      uvRect[i4 + 3] = m.vSpan;

      // Balanced tone-mapped lift so dark arms, dhoti folds & crossed legs stay clearly visible
      const lumSafe = Math.max(0.015, c.lum);
      const targetLum =
        key === 'aura'
          ? Math.pow(lumSafe, 0.9) * 0.65
          : Math.pow(lumSafe, 0.42) * 0.98 + 0.12;
      const gain = clamp(targetLum / lumSafe, 1.0, 4.2);

      color[i3] = clamp(c.r * gain, 0.1, 1.0);
      color[i3 + 1] = clamp(c.g * gain, 0.11, 1.0);
      color[i3 + 2] = clamp(c.b * gain, 0.1, 1.0);

      // Fine dense calligraphy for crisp anatomical definition across full body
      const baseScale =
        key === 'aura'
          ? 0.055 + rand() * 0.045
          : key === 'head'
          ? 0.02 + Math.pow(rand(), 1.6) * 0.022
          : 0.024 + Math.pow(rand(), 1.6) * 0.028;

      const delay =
        key === 'aura'
          ? rand() * 0.3
          : key === 'legs'
          ? 0.08 + rand() * 0.42
          : key === 'torso' || key === 'tail'
          ? 0.16 + rand() * 0.44
          : 0.24 + rand() * 0.42;

      meta[i4] = m.aspect;
      meta[i4 + 1] = baseScale;
      meta[i4 + 2] = delay;
      meta[i4 + 3] = c.partType;

      idx++;
    }
  }

  return {
    count: idx,
    startPos,
    targetPos,
    rightVec,
    upVec,
    uvRect,
    color,
    meta,
  };
}
