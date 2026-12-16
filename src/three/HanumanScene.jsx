import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { createLanguageAtlas } from './textAtlas';
import { generateHanumanData } from './hanumanDepth';
import { auraVertexShader, auraFragmentShader } from './auraShaders';

export const HANUMAN_DURATION = 27.5;

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function lerpVec3(out, a, b, t) {
  out.set(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
}

function getHanumanCamera(t, camPosOut, targetOut) {
  if (t < 8.2) {
    // Swirling assembly framing the full seated body from lotus base up to the tail arch
    const k = t / 8.2;
    lerpVec3(camPosOut, [0.0, -0.35, 7.65], [0.35, -0.25, 7.15], k);
    targetOut.set(0, -0.45, 0.2);
  } else if (t < 12.6) {
    // Gentle 3D parallax sweep showing full body volumetric relief (lotus knees, mudra hands, arms, tail)
    const k = smoothstep(8.2, 12.6, t);
    lerpVec3(camPosOut, [0.35, -0.25, 7.15], [-1.25, -0.15, 6.85], k);
    targetOut.set(0, -0.42, 0.22);
  } else if (t < 19.0) {
    // Close-up across tilak, meditating face, silver beard, and "Shri Ram" shawl
    const entry = smoothstep(12.6, 14.4, t);
    const pA = [-1.25, -0.15, 6.85];
    const pB = [0.22, 0.68, 2.35];
    const pC = [-0.26, 0.25, 2.55];
    if (t < 14.4) {
      lerpVec3(camPosOut, pA, pB, entry);
      targetOut.set(0, -0.42 + entry * 0.9, 0.22 + entry * 0.42);
    } else {
      const drift = smoothstep(14.4, 19.0, t);
      lerpVec3(camPosOut, pB, pC, drift);
      targetOut.set(0.05 - drift * 0.12, 0.48 - drift * 0.35, 0.64);
    }
  } else if (t < 23.2) {
    // Sweep across mudra hands, crossed legs & up along the curved tail & bell
    const k = smoothstep(19.0, 23.2, t);
    lerpVec3(camPosOut, [-0.26, 0.25, 2.55], [0.5, 1.05, 4.35], k);
    targetOut.set(0.0 + k * 0.15, 0.13 + k * 0.72, 0.64 - k * 0.55);
  } else {
    // Pullback to full majestic frame (tail tip to lotus rock base centered)
    const k = smoothstep(23.2, 27.5, t);
    lerpVec3(camPosOut, [0.5, 1.05, 4.35], [0.0, -0.22, 7.25], k);
    targetOut.set(0.15 * (1 - k), 0.85 * (1 - k) - 0.45, 0.09 + k * 0.12);
  }
}

export default function HanumanScene({
  mantras,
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
    scene.background = new THREE.Color('#030907');

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.08, 60);
    camera.position.set(0, -0.35, 7.65);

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
    controls.maxDistance = 15.0;
    controls.target.set(0, -0.45, 0.2);

    const handleControlStart = () => {
      if (stateRef.current.autoCamera) {
        onUserInteract?.();
      }
    };
    controls.addEventListener('start', handleControlStart);

    // Floating golden & emerald meditation motes
    const moteCount = 550;
    const motePos = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      motePos[i * 3] = (Math.random() - 0.5) * 14;
      motePos[i * 3 + 1] = (Math.random() - 0.5) * 12;
      motePos[i * 3 + 2] = (Math.random() - 0.5) * 10 - 1.5;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
    const moteMat = new THREE.PointsMaterial({
      color: 0xd9a441,
      size: 0.028,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    const motes = new THREE.Points(moteGeo, moteMat);
    scene.add(motes);

    let rafId = 0;
    let basePlane = null;
    let instGeo = null;
    let wordMat = null;
    let atlasTexture = null;

    const uniforms = {
      uTime: { value: 0 },
      uAssemble: { value: 0 },
      uBreath: { value: 0 },
      uActivePart: { value: -1 },
      uAtlas: { value: null },
    };

    (async () => {
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }
      if (disposed) return;

      const { texture, meta } = createLanguageAtlas(mantras, renderer, {
        cols: 8,
        rows: 12,
        baseFontPx: 84,
      });
      atlasTexture = texture;
      uniforms.uAtlas.value = atlasTexture;

      const base = import.meta.env.BASE_URL;
      const hanumanRefUrl =
        base === './' && window.location.pathname.includes('sankat-mochan')
          ? '../hanuman-ref.jpg'
          : `${base}hanuman-ref.jpg`;
      const data = await generateHanumanData(meta, hanumanRefUrl);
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
      instGeo.setAttribute('aColor', new THREE.InstancedBufferAttribute(data.color, 3));
      instGeo.setAttribute('aMeta', new THREE.InstancedBufferAttribute(data.meta, 4));
      instGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 25);

      wordMat = new THREE.ShaderMaterial({
        vertexShader: auraVertexShader,
        fragmentShader: auraFragmentShader,
        uniforms,
        transparent: true,
        depthWrite: true,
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
        if (stateRef.current.elapsed > HANUMAN_DURATION) {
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
        getHanumanCamera(t, desiredCamPos, desiredTarget);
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
      moteGeo.dispose();
      moteMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [mantras]);

  return <div ref={mountRef} className="scene-canvas-host" />;
}
