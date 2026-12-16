import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { createLanguageAtlas } from './textAtlas';
import { generateDoomData } from './doomDepth';
import { doomVertexShader, doomFragmentShader } from './doomShaders';

export const DOOM_DURATION = 27.5;

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function lerpVec3(out, a, b, t) {
  out.set(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
}

function getDoomCamera(t, camPosOut, targetOut) {
  if (t < 8.2) {
    // Swirling vortex assembly framing the full 16:9 widescreen composition
    const k = t / 8.2;
    lerpVec3(camPosOut, [0.0, 0.12, 8.1], [0.18, 0.10, 7.25], k);
    targetOut.set(0.0, 0.0, 0.0);
  } else if (t < 12.6) {
    // 3D parallax sweep showing foreground foe, floating Doom, billowing cloak & golden sky
    const k = smoothstep(8.2, 12.6, t);
    lerpVec3(camPosOut, [0.18, 0.10, 7.25], [-1.35, 0.25, 6.75], k);
    targetOut.set(0.0, 0.05, 0.12);
  } else if (t < 19.0) {
    // Close-up glide across the iron mask, hood, silver shoulder pauldrons & chest chain
    const entry = smoothstep(12.6, 14.5, t);
    const pA = [-1.35, 0.25, 6.75];
    const pB = [0.20, 1.62, 3.35];
    const pC = [-0.24, 1.15, 3.45];
    if (t < 14.5) {
      lerpVec3(camPosOut, pA, pB, entry);
      targetOut.set(0.0, 0.05 + entry * 1.55, 0.12 + entry * 0.45);
    } else {
      const drift = smoothstep(14.5, 19.0, t);
      lerpVec3(camPosOut, pB, pC, drift);
      targetOut.set(0.02 - drift * 0.06, 1.60 - drift * 0.50, 0.57);
    }
  } else if (t < 23.2) {
    // Sweep across armored tunic, gauntlets & billowing emerald cloak wings
    const k = smoothstep(19.0, 23.2, t);
    lerpVec3(camPosOut, [-0.24, 1.15, 3.45], [0.75, 0.20, 4.75], k);
    targetOut.set(-0.04 + k * 0.18, 1.10 - k * 0.90, 0.57 - k * 0.45);
  } else {
    // Pullback to full majestic widescreen frame matching the reference image
    const k = smoothstep(23.2, 27.5, t);
    lerpVec3(camPosOut, [0.75, 0.20, 4.75], [0.0, 0.02, 7.15], k);
    targetOut.set(0.14 * (1 - k), 0.20 * (1 - k), 0.12 * (1 - k));
  }
}

export default function DoomScene({
  phrases,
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

    let disposed = false;
    const width = container.clientWidth || 800;
    const height = container.clientHeight || 600;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#020805');

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.08, 60);
    camera.position.set(0, 0.12, 8.1);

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
    controls.minDistance = 0.85;
    controls.maxDistance = 16.0;
    controls.target.set(0, 0.0, 0.0);

    const handleControlStart = () => {
      if (stateRef.current.autoCamera) {
        onUserInteract?.();
      }
    };
    controls.addEventListener('start', handleControlStart);

    // Subtle emerald & gold particles
    const moteCount = 450;
    const motePos = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      motePos[i * 3] = (Math.random() - 0.5) * 15;
      motePos[i * 3 + 1] = (Math.random() - 0.5) * 10;
      motePos[i * 3 + 2] = (Math.random() - 0.5) * 9 - 1.5;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
    const moteMat = new THREE.PointsMaterial({
      color: 0x4ade80,
      size: 0.025,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    });
    const motes = new THREE.Points(moteGeo, moteMat);
    scene.add(motes);

    let rafId = 0;
    let basePlane = null;
    let instGeo = null;
    let wordMat = null;
    let atlasTexture = null;
    let refTexture = null;

    const uniforms = {
      uTime: { value: 0 },
      uAssemble: { value: 0 },
      uBreath: { value: 0 },
      uActivePart: { value: -1 },
      uAtlas: { value: null },
      uRefMap: { value: null },
    };

    (async () => {
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }
      if (disposed) return;

      const { texture, meta } = createLanguageAtlas(phrases, renderer, {
        cols: 6,
        rows: 6,
        baseFontPx: 124,
        fontWeight: '700',
        boxHeightMult: 1.14,
        padYScale: 6,
      });
      atlasTexture = texture;
      uniforms.uAtlas.value = atlasTexture;

      const doomRefUrl = `${import.meta.env.BASE_URL}doom-ref.jpg`;
      refTexture = await new Promise((resolve, reject) => {
        new THREE.TextureLoader().load(doomRefUrl, resolve, undefined, reject);
      });
      if (disposed) {
        refTexture.dispose();
        return;
      }
      refTexture.colorSpace = THREE.SRGBColorSpace;
      refTexture.minFilter = THREE.LinearFilter;
      refTexture.magFilter = THREE.LinearFilter;
      uniforms.uRefMap.value = refTexture;

      const data = await generateDoomData(meta, doomRefUrl);
      if (disposed) return;

      basePlane = new THREE.PlaneGeometry(1, 1);
      instGeo = new THREE.InstancedBufferGeometry();
      instGeo.index = basePlane.index;
      instGeo.attributes.position = basePlane.attributes.position;
      instGeo.attributes.uv = basePlane.attributes.uv;
      instGeo.instanceCount = data.count;

      instGeo.setAttribute('aStartPos', new THREE.InstancedBufferAttribute(data.startPos, 3));
      instGeo.setAttribute('aTargetPos', new THREE.InstancedBufferAttribute(data.targetPos, 3));
      instGeo.setAttribute('aRightVec', new THREE.InstancedBufferAttribute(data.rightVec, 3));
      instGeo.setAttribute('aUpVec', new THREE.InstancedBufferAttribute(data.upVec, 3));
      instGeo.setAttribute('aUvRect', new THREE.InstancedBufferAttribute(data.uvRect, 4));
      instGeo.setAttribute('aImgBounds', new THREE.InstancedBufferAttribute(data.imgBounds, 4));
      instGeo.setAttribute('aMeta', new THREE.InstancedBufferAttribute(data.meta, 4));
      instGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 25);

      wordMat = new THREE.ShaderMaterial({
        vertexShader: doomVertexShader,
        fragmentShader: doomFragmentShader,
        uniforms,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });

      const mesh = new THREE.Mesh(instGeo, wordMat);
      mesh.frustumCulled = false;
      scene.add(mesh);
    })();

    const desiredCamPos = new THREE.Vector3();
    const desiredTarget = new THREE.Vector3();
    let lastTime = performance.now();
    let totalTime = 0;
    let frameCount = 0;

    const animate = (now) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      totalTime += dt;
      frameCount++;

      if (stateRef.current.isPlaying) {
        stateRef.current.elapsed += dt;
        if (stateRef.current.elapsed > DOOM_DURATION) {
          stateRef.current.elapsed = 0;
        }
      }

      const t = stateRef.current.elapsed;
      const assemble = smoothstep(0.15, 8.2, t);
      const breath = smoothstep(6.0, 10.5, t);

      uniforms.uTime.value = totalTime;
      uniforms.uAssemble.value = assemble;
      uniforms.uBreath.value = breath;
      uniforms.uActivePart.value = stateRef.current.activePart;

      motes.rotation.y = totalTime * 0.02;
      motes.position.y = Math.sin(totalTime * 0.35) * 0.15;

      if (stateRef.current.autoCamera) {
        getDoomCamera(t, desiredCamPos, desiredTarget);
        camera.position.lerp(desiredCamPos, Math.min(1, dt * 3.6));
        controls.target.lerp(desiredTarget, Math.min(1, dt * 4.0));
      }

      controls.update();
      renderer.render(scene, camera);

      if (frameCount % 3 === 0) {
        onProgress?.({ elapsed: t, assemble, bloom: breath });
      }
      if (frameCount % 12 === 0) {
        onHeartbeat?.(10800 + ((frameCount * 19 + Math.floor(t * 360)) % 88000));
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
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.removeEventListener('start', handleControlStart);
      controls.dispose();
      basePlane?.dispose();
      instGeo?.dispose();
      wordMat?.dispose();
      atlasTexture?.dispose();
      refTexture?.dispose();
      moteGeo.dispose();
      moteMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [phrases]);

  return <div ref={mountRef} className="scene-canvas-host" />;
}
