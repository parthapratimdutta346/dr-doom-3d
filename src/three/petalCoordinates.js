import * as THREE from 'three';

export const TOTAL_SENTENCES = 22186;

// Deterministic PRNG so the 3D flower is reproducible across reloads
function createRng(seed = 20261216) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

// Smooth S-curve stem spine at normalized height t in [0, 1]
function stemCenter(t) {
  const y = lerp(-3.35, 0.25, t);
  const x = Math.sin(t * Math.PI * 1.15) * 0.14 - t * 0.04;
  const z = Math.cos(t * Math.PI * 0.9) * 0.07 - 0.04;
  return new THREE.Vector3(x, y, z);
}

/**
 * Evaluates a curved 3D rose/peony petal at surface parameters u in [-1, 1], v in [0, 1].
 * `bloom` in [0, 1] smoothly interpolates from a tight upright bud to a lush open bloom.
 */
function evalPetalPoint(petal, u, v, bloom, target) {
  const {
    angle,
    layerNorm,
    baseRadius,
    length,
    width,
    budTilt,
    bloomTilt,
    cupAmount,
    ruffleSeed,
    yBase,
  } = petal;

  // Petal silhouette width along v: rounded, lush peony petal shape
  const profile = Math.pow(Math.sin(Math.pow(v, 0.54) * Math.PI), 0.72);
  const localWidth = width * (0.24 + 0.76 * profile);

  // Tilt angle from vertical: tight inward cup in bud, graceful outward sweep in bloom
  const tilt = lerp(budTilt, bloomTilt, bloom);

  // Longitudinal curvature: bud tips curve inward to close the dome; bloom tips curl gently back
  const budBend = Math.pow(v, 2.2) * (0.68 - 0.16 * layerNorm);
  const bloomBend = -Math.pow(Math.max(0, v - 0.42), 2.0) * (0.28 + 0.38 * layerNorm);
  const radialCurl = lerp(budBend, bloomBend, bloom);

  // Lateral cupping across u in [-1, 1]
  const cup = cupAmount * (1.0 - u * u) * (0.35 + 0.65 * Math.sin(v * Math.PI));

  // Subtle organic edge ruffle on outer petals
  const ruffle =
    Math.sin(u * 4.5 + ruffleSeed) * 0.032 * Math.pow(v, 1.4) * (0.25 + 0.75 * bloom);

  // Radial distance from flower axis before rotation
  const s = v * length;
  const r = baseRadius + Math.sin(tilt) * s - radialCurl + cup;
  const y = yBase + Math.cos(tilt) * s + ruffle;

  // Local 3D coordinates before azimuth rotation
  const xLocal = u * localWidth;
  const zLocal = r - Math.abs(u) * Math.abs(u) * (0.18 + 0.12 * (1.0 - bloom)) * localWidth;

  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);

  // Rotate around Y axis by petal azimuth
  const x = xLocal * cosA + zLocal * sinA;
  const z = -xLocal * sinA + zLocal * cosA;

  target.set(x, y, z);
  return target;
}

function computePetalFrame(petal, u, v, bloom, posOut, rightOut, upOut) {
  const eps = 0.015;
  const pU1 = new THREE.Vector3();
  const pU2 = new THREE.Vector3();
  const pV1 = new THREE.Vector3();
  const pV2 = new THREE.Vector3();

  evalPetalPoint(petal, u, v, bloom, posOut);
  evalPetalPoint(petal, clamp(u - eps, -1, 1), v, bloom, pU1);
  evalPetalPoint(petal, clamp(u + eps, -1, 1), v, bloom, pU2);
  evalPetalPoint(petal, u, clamp(v - eps, 0, 1), bloom, pV1);
  evalPetalPoint(petal, u, clamp(v + eps, 0, 1), bloom, pV2);

  rightOut.subVectors(pU2, pU1);
  if (rightOut.lengthSq() < 1e-6) rightOut.set(1, 0, 0);
  rightOut.normalize();

  upOut.subVectors(pV2, pV1);
  if (upOut.lengthSq() < 1e-6) upOut.set(0, 1, 0);
  upOut.normalize();
}

/**
 * Generates GPU instanced buffer arrays for all 22,186 multilingual phrases
 * forming the stem, sepals/leaves, and 42 multi-layered blooming petals.
 */
export function generateFlowerData(atlasMeta) {
  const rand = createRng(11722186);
  const count = TOTAL_SENTENCES;
  const langCount = atlasMeta.length;

  const startPos = new Float32Array(count * 3);
  const budPos = new Float32Array(count * 3);
  const bloomPos = new Float32Array(count * 3);
  const budRight = new Float32Array(count * 3);
  const budUp = new Float32Array(count * 3);
  const bloomRight = new Float32Array(count * 3);
  const bloomUp = new Float32Array(count * 3);
  const uvRect = new Float32Array(count * 4);
  const color = new Float32Array(count * 3);
  const meta = new Float32Array(count * 4); // [aspect, scale, delay, partType (0=bud/petal, 1=stem/leaf)]

  // Palette helpers
  const cDeepRose = new THREE.Color('#9d174d');
  const cCrimson = new THREE.Color('#db2777');
  const cBlushPink = new THREE.Color('#f472b6');
  const cSoftRose = new THREE.Color('#fda4af');
  const cCreamPink = new THREE.Color('#fce7f3');
  const cSageMint = new THREE.Color('#a7f3d0');

  const cStemDeep = new THREE.Color('#15803d');
  const cStemMid = new THREE.Color('#22c55e');
  const cStemBright = new THREE.Color('#4ade80');
  const cStemMint = new THREE.Color('#86efac');

  const tmpColor = new THREE.Color();
  const pBud = new THREE.Vector3();
  const rBud = new THREE.Vector3();
  const uBud = new THREE.Vector3();
  const pBloom = new THREE.Vector3();
  const rBloom = new THREE.Vector3();
  const uBloom = new THREE.Vector3();

  let idx = 0;

  const pushInstance = (
    langIdx,
    sPos,
    bPos,
    blPos,
    bR,
    bU,
    blR,
    blU,
    col,
    scale,
    delay,
    partType
  ) => {
    if (idx >= count) return;
    const i3 = idx * 3;
    const i4 = idx * 4;

    startPos[i3] = sPos.x;
    startPos[i3 + 1] = sPos.y;
    startPos[i3 + 2] = sPos.z;

    budPos[i3] = bPos.x;
    budPos[i3 + 1] = bPos.y;
    budPos[i3 + 2] = bPos.z;

    bloomPos[i3] = blPos.x;
    bloomPos[i3 + 1] = blPos.y;
    bloomPos[i3 + 2] = blPos.z;

    budRight[i3] = bR.x;
    budRight[i3 + 1] = bR.y;
    budRight[i3 + 2] = bR.z;

    budUp[i3] = bU.x;
    budUp[i3 + 1] = bU.y;
    budUp[i3 + 2] = bU.z;

    bloomRight[i3] = blR.x;
    bloomRight[i3 + 1] = blR.y;
    bloomRight[i3 + 2] = blR.z;

    bloomUp[i3] = blU.x;
    bloomUp[i3 + 1] = blU.y;
    bloomUp[i3 + 2] = blU.z;

    const m = atlasMeta[langIdx];
    uvRect[i4] = m.u0;
    uvRect[i4 + 1] = m.v0;
    uvRect[i4 + 2] = m.uSpan;
    uvRect[i4 + 3] = m.vSpan;

    color[i3] = col.r;
    color[i3 + 1] = col.g;
    color[i3 + 2] = col.b;

    meta[i4] = m.aspect;
    meta[i4 + 1] = scale;
    meta[i4 + 2] = delay;
    meta[i4 + 3] = partType;

    idx++;
  };

  // Helper for wide horizontal 3D scatter cloud before assembly
  const randomScatter = () => {
    const theta = rand() * Math.PI * 2;
    const radius = 5.5 + rand() * 11.5;
    const y = (rand() - 0.45) * 8.5;
    return new THREE.Vector3(Math.cos(theta) * radius, y, Math.sin(theta) * radius * 0.75);
  };

  // 1. STEM (~3,100 instances)
  const stemCount = 3100;
  for (let i = 0; i < stemCount; i++) {
    const t = rand();
    const center = stemCenter(t);
    const nextCenter = stemCenter(Math.min(1, t + 0.01));
    const tangent = nextCenter.clone().sub(center).normalize();

    const theta = rand() * Math.PI * 2;
    // Slight receptacle flare near top of stem
    const flare = t > 0.85 ? Math.pow((t - 0.85) / 0.15, 1.5) * 0.16 : 0;
    const radius = lerp(0.16, 0.25, t) + flare + (rand() - 0.5) * 0.03;

    const radial = new THREE.Vector3(Math.cos(theta), 0, Math.sin(theta));
    const pos = center.clone().addScaledVector(radial, radius);

    // Wrap text tangentially around the stem surface (right-handed: right x up = radial)
    const circTangent = new THREE.Vector3(Math.sin(theta), 0, -Math.cos(theta));
    const right = circTangent.clone().lerp(tangent, 0.18 * (rand() > 0.5 ? 1 : -1)).normalize();
    const up = new THREE.Vector3().crossVectors(radial, right).normalize();

    const gMix = rand();
    if (gMix < 0.25) tmpColor.copy(cStemDeep);
    else if (gMix < 0.65) tmpColor.copy(cStemMid);
    else if (gMix < 0.9) tmpColor.copy(cStemBright);
    else tmpColor.copy(cStemMint);

    const scale = 0.042 + Math.pow(rand(), 1.8) * 0.045;
    const delay = (1.0 - t) * 0.25 + rand() * 0.35;
    const langIdx = Math.floor(rand() * langCount);

    pushInstance(langIdx, randomScatter(), pos, pos, right, up, right, up, tmpColor, scale, delay, 1.0);
  }

  // 2. CALYX SEPALS & ARCHED STEM LEAVES (~1,286 instances)
  const leafCount = 1286;
  const sepalCount = 5;
  const sepalQuota = 720;

  for (let i = 0; i < leafCount; i++) {
    const isSepal = i < sepalQuota;
    if (isSepal) {
      const sIdx = i % sepalCount;
      const angle = (sIdx / sepalCount) * Math.PI * 2 + 0.3;
      const u = (rand() * 2 - 1);
      const v = rand();
      const width = 0.28 * Math.sin(Math.pow(v, 0.7) * Math.PI);

      const evalSepal = (bloomVal, out) => {
        const tilt = lerp(0.45, 1.48, bloomVal);
        const r = 0.26 + Math.sin(tilt) * v * 0.95;
        const y = 0.18 + Math.cos(tilt) * v * 0.95 - Math.pow(v, 2) * 0.25 * bloomVal;
        const xL = u * width;
        const zL = r;
        const cA = Math.cos(angle);
        const sA = Math.sin(angle);
        out.set(xL * cA + zL * sA, y, -xL * sA + zL * cA);
      };

      evalSepal(0.0, pBud);
      evalSepal(1.0, pBloom);

      const tang = new THREE.Vector3(Math.cos(angle), 0, -Math.sin(angle)).normalize();
      const upVec = new THREE.Vector3(Math.sin(angle) * 0.4, 0.9, Math.cos(angle) * 0.4).normalize();
      const upBloomVec = new THREE.Vector3(Math.sin(angle) * 0.85, 0.45, Math.cos(angle) * 0.85).normalize();

      tmpColor.copy(rand() > 0.35 ? cStemMid : cStemBright);
      const scale = 0.042 + rand() * 0.036;
      const delay = 0.15 + rand() * 0.45;
      pushInstance(
        Math.floor(rand() * langCount),
        randomScatter(),
        pBud,
        pBloom,
        tang,
        upVec,
        tang,
        upBloomVec,
        tmpColor,
        scale,
        delay,
        1.0
      );
    } else {
      // Two arched stem leaves left & right
      const side = i % 2 === 0 ? 1 : -1;
      const anchorT = side > 0 ? 0.56 : 0.42;
      const anchor = stemCenter(anchorT);
      const v = rand();
      const u = rand() * 2 - 1;
      const leafLen = 1.45;
      const leafWidth = 0.42 * Math.sin(Math.pow(v, 0.68) * Math.PI);

      const reach = v * leafLen;
      const archY = Math.sin(v * Math.PI * 0.72) * 0.55 - Math.pow(v, 2) * 0.18;
      const pos = new THREE.Vector3(
        anchor.x + side * (0.14 + reach * 0.86),
        anchor.y + archY,
        anchor.z + u * leafWidth * 0.85 + side * v * 0.2
      );

      const right = new THREE.Vector3(0.88, side * (0.28 - v * 0.42), 0.18).normalize();
      const up = new THREE.Vector3(0, 0.84, 0.54).normalize();

      tmpColor.copy(rand() > 0.25 ? cStemBright : cStemMint);
      const scale = 0.044 + rand() * 0.038;
      const delay = 0.1 + rand() * 0.4;
      pushInstance(
        Math.floor(rand() * langCount),
        randomScatter(),
        pos,
        pos,
        right,
        up,
        right,
        up,
        tmpColor,
        scale,
        delay,
        1.0
      );
    }
  }

  // 3. FLOWER PETALS (5 concentric phyllotaxis whorls, 42 petals, 17,800 instances)
  const layers = [
    { petals: 6, quota: 1950, baseR: 0.14, len: 1.48, wid: 0.56, budTilt: 0.16, bloomTilt: 0.42, cup: 0.24, yB: 0.26 },
    { petals: 7, quota: 2750, baseR: 0.22, len: 1.66, wid: 0.72, budTilt: 0.21, bloomTilt: 0.66, cup: 0.3, yB: 0.24 },
    { petals: 9, quota: 3750, baseR: 0.28, len: 1.84, wid: 0.88, budTilt: 0.25, bloomTilt: 0.9, cup: 0.36, yB: 0.21 },
    { petals: 10, quota: 4550, baseR: 0.34, len: 2.0, wid: 1.02, budTilt: 0.29, bloomTilt: 1.12, cup: 0.4, yB: 0.18 },
    { petals: 10, quota: 4800, baseR: 0.4, len: 2.12, wid: 1.14, budTilt: 0.33, bloomTilt: 1.32, cup: 0.44, yB: 0.15 },
  ];

  const goldenAngle = 2.39996323; // ~137.5 deg
  let globalPetalIdx = 0;

  for (let l = 0; l < layers.length; l++) {
    const cfg = layers[l];
    const layerNorm = l / (layers.length - 1);
    const perPetal = Math.floor(cfg.quota / cfg.petals);

    for (let p = 0; p < cfg.petals; p++) {
      const isLastSlot = l === layers.length - 1 && p === cfg.petals - 1;
      const nWords = isLastSlot ? count - idx : perPetal;

      const petal = {
        angle: globalPetalIdx * goldenAngle + (rand() - 0.5) * 0.12,
        layerNorm,
        baseRadius: cfg.baseR + (rand() - 0.5) * 0.04,
        length: cfg.len * (0.94 + rand() * 0.12),
        width: cfg.wid * (0.94 + rand() * 0.12),
        budTilt: cfg.budTilt + (rand() - 0.5) * 0.05,
        bloomTilt: cfg.bloomTilt + (rand() - 0.5) * 0.08,
        cupAmount: cfg.cup,
        ruffleSeed: rand() * Math.PI * 2,
        yBase: cfg.yB,
      };
      globalPetalIdx++;

      for (let w = 0; w < nWords; w++) {
        // Biased sampling so petal edges and upper cups are richly defined
        const uRaw = rand() * 2 - 1;
        const u = Math.sign(uRaw) * Math.pow(Math.abs(uRaw), 0.85);
        const v = Math.pow(rand(), 0.78);

        computePetalFrame(petal, u, v, 0.0, pBud, rBud, uBud);
        computePetalFrame(petal, u, v, 1.0, pBloom, rBloom, uBloom);

        // Rich rose/blush/cream/mint color gradient
        const edgeFactor = Math.abs(u) * 0.4 + v * 0.6;
        const roll = rand();
        if (roll < 0.09) {
          // Delicate pale sage/mint highlight words seen in close-ups
          tmpColor.copy(cSageMint);
        } else if (edgeFactor > 0.78 && roll < 0.55) {
          tmpColor.copy(cCreamPink);
        } else if (edgeFactor > 0.52) {
          tmpColor.copy(cBlushPink).lerp(cSoftRose, rand() * 0.7);
        } else if (edgeFactor > 0.25) {
          tmpColor.copy(cCrimson).lerp(cBlushPink, rand());
        } else {
          tmpColor.copy(cDeepRose).lerp(cCrimson, rand() * 0.65);
        }

        // Mix of dense fine typography + occasional larger focal words
        const heroRoll = rand();
        const scale =
          heroRoll > 0.96
            ? 0.082 + rand() * 0.042
            : 0.036 + Math.pow(rand(), 1.6) * 0.038;

        const delay = rand() * 0.55 + layerNorm * 0.12;
        const langIdx = Math.floor(rand() * langCount);

        pushInstance(
          langIdx,
          randomScatter(),
          pBud,
          pBloom,
          rBud,
          uBud,
          rBloom,
          uBloom,
          tmpColor,
          scale,
          delay,
          0.0
        );
      }
    }
  }

  return {
    count: idx,
    startPos,
    budPos,
    bloomPos,
    budRight,
    budUp,
    bloomRight,
    bloomUp,
    uvRect,
    color,
    meta,
  };
}
