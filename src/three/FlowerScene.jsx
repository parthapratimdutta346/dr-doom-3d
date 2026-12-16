import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { createLanguageAtlas } from './textAtlas';
import { generateFlowerData } from './petalCoordinates';
import { wordVertexShader, wordFragmentShader } from './wordShaders';

export const DURATION_SECONDS = 27.5;

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function lerpVec3(out, a, b, t) {
  out.set(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
}

// Cinematic camera keyframes synced to the 27.5s reel timeline
function getCinematicCamera(t, camPosOut, targetOut) {
  if (t < 8.5) {
    // Assembly into upright bud + stem
    const k = t / 8.5;
    const angle = (k - 0.5) * 0.32;
    const dist = 6.2 - k * 0.45;
    camPosOut.set(Math.sin(angle) * dist, 0.25 + k * 0.35, Math.cos(angle) * dist);
    targetOut.set(0, -0.15 + k * 0.25, 0);
  } else if (t < 12.2) {
    // Bud unfurls into blooming flower — elevated camera looks into the lush layered spiral
    const k = smoothstep(8.5, 12.2, t);
    const a0 = 0.16;
    const a1 = 0.42;
    const angle = a0 + (a1 - a0) * k;
    const dist = 5.75 - k * 1.15;
    camPosOut.set(
      Math.sin(angle) * dist,
      0.6 + k * 2.35,
      Math.cos(angle) * dist
    );
    targetOut.set(0, 0.1 + k * 0.42, 0);
  } else if (t < 18.8) {
    // Close-up swoop across the curved petal surface
    const k = smoothstep(12.2, 18.8, t);
    const entry = smoothstep(12.2, 14.0, t);
    const pA = [1.87, 2.95, 4.2];
    const pB = [0.68, 1.48, 1.92];
    const pC = [-0.52, 1.18, 1.88];
    if (t < 14.0) {
      lerpVec3(camPosOut, pA, pB, entry);
      targetOut.set(0.05 * entry, 0.55 + 0.55 * entry, 0.25 * entry);
    } else {
      const drift = smoothstep(14.0, 18.8, t);
      lerpVec3(camPosOut, pB, pC, drift);
      targetOut.set(0.05 - drift * 0.25, 1.1 - drift * 0.18, 0.25);
    }
    void k;
  } else if (t < 23.2) {
    // Glide down along the emerald green stem & leaves
    const k = smoothstep(18.8, 23.2, t);
    const pStart = [-0.52, 1.18, 1.88];
    const pStem = [0.78, -1.1, 1.62];
    const pStemLow = [0.45, -1.65, 2.25];
    if (k < 0.55) {
      const s = smoothstep(0, 0.55, k);
      lerpVec3(camPosOut, pStart, pStem, s);
      targetOut.set(-0.2 + s * 0.22, 0.92 - s * 2.15, 0.25 - s * 0.25);
    } else {
      const s = smoothstep(0.55, 1.0, k);
      lerpVec3(camPosOut, pStem, pStemLow, s);
      targetOut.set(0.02, -1.23 - s * 0.15, 0);
    }
  } else {
    // Grand pullback framing full blooming flower from an elevated perspective
    const k = smoothstep(23.2, 27.5, t);
    const pFrom = [0.45, -1.65, 2.25];
    const pEnd = [0.15, 2.75, 4.95];
    lerpVec3(camPosOut, pFrom, pEnd, k);
    targetOut.set(0.02 * (1 - k), -1.38 + k * 1.85, 0);
  }
}

export default function FlowerScene({
  languages,
  isPlaying,
  autoCamera,
  activePart,
  seekSignal,
  onProgress,
  onUserInteract,
  onHeartbeat,
}) {
  const mountRef = useRef(null);
  const stateRef = useRef({
    isPlaying,
    autoCamera,
    activePart,
    elapsed: 0,
  });

  useEffect(() => {
    stateRef.current.isPlaying = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    stateRef.current.autoCamera = autoCamera;
  }, [autoCamera]);

  useEffect(() => {
    stateRef.current.activePart = activePart;
  }, [activePart]);

  useEffect(() => {
    if (seekSignal && typeof seekSignal.time === 'number') {
      stateRef.current.elapsed = seekSignal.time;
    }
  }, [seekSignal]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 800;
    const height = container.clientHeight || 600;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#040406');

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.08, 60);
    camera.position.set(0, 0.25, 6.2);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.minDistance = 0.65;
    controls.maxDistance = 14.5;
    controls.target.set(0, -0.1, 0);

    const handleControlStart = () => {
      if (stateRef.current.autoCamera) {
        onUserInteract?.();
      }
    };
    controls.addEventListener('start', handleControlStart);

    // 1. Subtle floating star / dust particles in background
    const dustCount = 600;
    const dustPos = new Float32Array(dustCount * 3);
    const dustAlpha = new Float32Array(dustCount);
    for (let i = 0; i < dustCount; i++) {
      dustPos[i * 3] = (Math.random() - 0.5) * 18;
      dustPos[i * 3 + 1] = (Math.random() - 0.5) * 14;
      dustPos[i * 3 + 2] = (Math.random() - 0.5) * 14 - 2;
      dustAlpha[i] = 0.2 + Math.random() * 0.6;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    const dustMat = new THREE.PointsMaterial({
      color: 0xd4d4d8,
      size: 0.026,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const dustPoints = new THREE.Points(dustGeo, dustMat);
    scene.add(dustPoints);

    // 2. Build 117-language serif Texture Atlas + 22,186 instanced flower words
    const { texture: atlasTexture, meta: atlasMeta } = createLanguageAtlas(languages, renderer);
    const flowerData = generateFlowerData(atlasMeta);

    const basePlane = new THREE.PlaneGeometry(1, 1);
    const instGeo = new THREE.InstancedBufferGeometry();
    instGeo.index = basePlane.index;
    instGeo.attributes.position = basePlane.attributes.position;
    instGeo.attributes.uv = basePlane.attributes.uv;
    instGeo.instanceCount = flowerData.count;

    instGeo.setAttribute('aStartPos', new THREE.InstancedBufferAttribute(flowerData.startPos, 3));
    instGeo.setAttribute('aBudPos', new THREE.InstancedBufferAttribute(flowerData.budPos, 3));
    instGeo.setAttribute('aBloomPos', new THREE.InstancedBufferAttribute(flowerData.bloomPos, 3));
    instGeo.setAttribute('aBudRight', new THREE.InstancedBufferAttribute(flowerData.budRight, 3));
    instGeo.setAttribute('aBudUp', new THREE.InstancedBufferAttribute(flowerData.budUp, 3));
    instGeo.setAttribute('aBloomRight', new THREE.InstancedBufferAttribute(flowerData.bloomRight, 3));
    instGeo.setAttribute('aBloomUp', new THREE.InstancedBufferAttribute(flowerData.bloomUp, 3));
    instGeo.setAttribute('aUvRect', new THREE.InstancedBufferAttribute(flowerData.uvRect, 4));
    instGeo.setAttribute('aColor', new THREE.InstancedBufferAttribute(flowerData.color, 3));
    instGeo.setAttribute('aMeta', new THREE.InstancedBufferAttribute(flowerData.meta, 4));
    // Generous bounding sphere so frustum culling never clips close-ups
    instGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 25);

    const uniforms = {
      uTime: { value: 0 },
      uAssemble: { value: 0 },
      uBloom: { value: 0 },
      uActivePart: { value: -1 },
      uAtlas: { value: atlasTexture },
    };

    const wordMat = new THREE.ShaderMaterial({
      vertexShader: wordVertexShader,
      fragmentShader: wordFragmentShader,
      uniforms,
      transparent: true,
      depthWrite: true,
      side: THREE.DoubleSide,
    });

    const flowerMesh = new THREE.Mesh(instGeo, wordMat);
    flowerMesh.frustumCulled = false;
    scene.add(flowerMesh);

    const desiredCamPos = new THREE.Vector3();
    const desiredTarget = new THREE.Vector3();

    let lastTime = performance.now();
    let totalTime = 0;
    let frameCount = 0;
    let rafId = 0;

    const animate = (now) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      totalTime += dt;
      frameCount++;

      if (stateRef.current.isPlaying) {
        stateRef.current.elapsed += dt;
        if (stateRef.current.elapsed > DURATION_SECONDS) {
          stateRef.current.elapsed = 0;
        }
      }

      const t = stateRef.current.elapsed;

      // Timeline phases:
      // 0..8.5s: assemble swirl -> bud & stem
      // 8.5..12.2s: bloom unfurls
      // 12.2..27.5s: close-up & full showcase
      const assemble = smoothstep(0.15, 8.2, t);
      const bloom = smoothstep(8.3, 12.2, t);

      uniforms.uTime.value = totalTime;
      uniforms.uAssemble.value = assemble;
      uniforms.uBloom.value = bloom;
      uniforms.uActivePart.value = stateRef.current.activePart;

      dustPoints.rotation.y = totalTime * 0.015;

      if (stateRef.current.autoCamera) {
        getCinematicCamera(t, desiredCamPos, desiredTarget);
        camera.position.lerp(desiredCamPos, Math.min(1, dt * 3.8));
        controls.target.lerp(desiredTarget, Math.min(1, dt * 4.2));
      }

      controls.update();
      renderer.render(scene, camera);

      if (frameCount % 3 === 0) {
        onProgress?.({
          elapsed: t,
          assemble,
          bloom,
        });
      }
      if (frameCount % 12 === 0) {
        onHeartbeat?.(10000 + ((frameCount * 17 + Math.floor(t * 360)) % 89999));
      }
    };

    rafId = requestAnimationFrame(animate);

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = entry.contentRect.width;
        const h = entry.contentRect.height;
        if (w > 0 && h > 0) {
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h);
        }
      }
    });
    ro.observe(container);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.removeEventListener('start', handleControlStart);
      controls.dispose();
      basePlane.dispose();
      instGeo.dispose();
      wordMat.dispose();
      atlasTexture.dispose();
      dustGeo.dispose();
      dustMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [languages]);

  return <div ref={mountRef} className="scene-canvas-host" />;
}
