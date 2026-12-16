import React, { useEffect, useMemo, useRef, useState } from 'react';

const PETAL_CODE_SNIPPET = [
  'function evalPetalPoint(petal, u, v, bloom, target) {',
  '  const profile = Math.pow(Math.sin(Math.pow(v, 0.54) * Math.PI), 0.72);',
  '  const localWidth = petal.width * (0.24 + 0.76 * profile);',
  '  const tilt = lerp(petal.budTilt, petal.bloomTilt, bloom);',
  '  const budBend = Math.pow(v, 2.2) * (0.68 - 0.16 * petal.layerNorm);',
  '  const bloomBend = -Math.pow(Math.max(0, v - 0.42), 2.0) * (0.28 + 0.38 * petal.layerNorm);',
  '  const radialCurl = lerp(budBend, bloomBend, bloom);',
  '  const cup = petal.cupAmount * (1.0 - u * u) * (0.35 + 0.65 * Math.sin(v * Math.PI));',
  '  const r = petal.baseRadius + Math.sin(tilt) * (v * petal.length) - radialCurl + cup;',
  '  const y = petal.yBase + Math.cos(tilt) * (v * petal.length);',
  '  return target.set(xLocal * cosA + zLocal * sinA, y, -xLocal * sinA + zLocal * cosA);',
  '}',
];

const SHADER_CODE_SNIPPET = [
  'uniform float uTime;',
  'uniform float uAssemble;',
  'uniform float uBloom;',
  'varying vec2 vUv;',
  'varying vec3 vColor;',
  '',
  'void main() {',
  '  float arrive = easeOutCubic(clamp((uAssemble - aMeta.z * 0.55) / 0.45, 0.0, 1.0));',
  '  float bloomT = easeInOutCubic(clamp(uBloom, 0.0, 1.0));',
  '  vec3 targetPos = mix(aBudPos, aBloomPos, bloomT);',
  '  vec3 centerPos = mix(swirl(aStartPos, arrive), targetPos, arrive);',
  '  vec3 worldPos = centerPos + rightVec * (position.x * aMeta.y * aMeta.x) + upVec * (position.y * aMeta.y);',
  '  gl_Position = projectionMatrix * modelViewMatrix * vec4(worldPos, 1.0);',
  '  vUv = aUvRect.xy + uv * aUvRect.zw;',
  '}',
];

const HANUMAN_DEPTH_SNIPPET = [
  'function estimateDepthAndRegion(nx, ny, r, g, b, lum) {',
  '  if (ny > 0.34 && (lum > 0.14 || r > 0.25)) {',
  '    const arcT = clamp((nx + 0.55) / 1.35, 0, 1);',
  '    return { z: -0.45 + arcT * 0.72 + (lum - 0.3) * 0.22, partType: 3 };',
  '  }',
  '  const distHead = Math.hypot(nx / 0.24, (ny - 0.18) / 0.22);',
  '  if (distHead < 1.08 && lum > 0.11) {',
  '    const sphereZ = Math.sqrt(Math.max(0, 1 - distHead * distHead)) * 0.62;',
  '    const tilakBoost = Math.abs(nx) < 0.08 && ny > 0.16 && ny < 0.32 ? 0.18 : 0;',
  '    return { z: 0.22 + sphereZ + tilakBoost + lum * 0.15, partType: 2 };',
  '  }',
  '  // Dhyana mudra hands & folded knees project forward in 3D space',
  '  return { z: 0.08 + torsoCurve + mudraFocus * 0.48 + kneeFocus * 0.36, partType: 1 };',
  '}',
];

const AURA_SHADER_SNIPPET = [
  'uniform float uTime;',
  'uniform float uAssemble;',
  'uniform float uBreath;',
  'varying vec2 vUv;',
  'varying vec3 vColor;',
  '',
  'void main() {',
  '  float arrive = easeOutCubic(clamp((uAssemble - aMeta.z * 0.55) / 0.45, 0.0, 1.0));',
  '  vec3 pos = mix(swirlVortex(aStartPos, arrive), aTargetPos, arrive);',
  '  float wave = sin(uTime * 1.15 + pos.y * 1.4 + pos.x * 0.9) * breathAmp * arrive * uBreath;',
  '  pos.x += wave * (partType > 2.5 ? 1.4 : 0.6);',
  '  vec3 worldPos = pos + rightDir * quadOffset.x + upDir * quadOffset.y;',
  '  gl_Position = projectionMatrix * modelViewMatrix * vec4(worldPos, 1.0);',
  '  vUv = aUvRect.xy + uv * aUvRect.zw;',
  '}',
];

const DOOM_DEPTH_SNIPPET = [
  'function classifyDoomPixel(nx, ny, r, g, b, lum) {',
  '  const distMask = Math.hypot(nx / 0.13, (ny - 0.80) / 0.22);',
  '  if (distMask < 1.05 && ny > 0.56) {',
  '    const sphereZ = Math.sqrt(Math.max(0, 1 - distMask * distMask)) * 0.55;',
  '    return { zone: "mask", z: 0.34 + sphereZ + lum * 0.12, partType: 2 };',
  '  }',
  '  if (Math.abs(nx - 0.01) < 0.23 && ny >= -0.58 && ny <= 0.62) {',
  '    return { zone: "armor", z: 0.20 + bodyCurve + gauntletBoost, partType: 1 };',
  '  }',
  '  // Sweeping emerald cloak & radiant golden rays',
  '  return { zone: isCloak ? "cloak" : "aura", z, partType: isCloak ? 3 : 0 };',
  '}',
];

const DOOM_SHADER_SNIPPET = [
  'uniform sampler2D uAtlas;',
  'uniform sampler2D uRefMap;',
  'varying vec2 vUv;',
  'varying vec2 vRefUv;',
  '',
  'void main() {',
  '  vec4 tex = texture2D(uAtlas, vUv);',
  '  if (tex.a * vOpacity < 0.08) discard;',
  '  vec3 refCol = texture2D(uRefMap, clamp(vRefUv, 0.001, 0.999)).rgb;',
  '  vec3 lifted = pow(max(refCol, vec3(0.022)), vec3(0.68)) * 1.58;',
  '  gl_FragColor = vec4(clamp(lifted * vHighlight, 0.0, 1.0), glyph * vOpacity);',
  '}',
];

export default function CodePanel({ mode = 'doom', items, progress }) {
  const tabs = useMemo(() => {
    if (mode === 'doom') return ['doomData.json', 'doomDepth.js', 'doomShaders.js'];
    if (mode === 'hanuman') return ['mantraData.json', 'hanumanDepth.js', 'auraShaders.js'];
    return ['languageData.json', 'petalCoordinates.js', 'wordShaders.js'];
  }, [mode]);

  const [activeTab, setActiveTab] = useState(tabs[0]);
  const scrollRef = useRef(null);

  useEffect(() => {
    setActiveTab(tabs[0]);
  }, [tabs]);

  const activeLineIdx = useMemo(() => {
    const idx = Math.floor(progress * (items.length - 1));
    return Math.max(0, Math.min(items.length - 1, idx));
  }, [progress, items.length]);

  useEffect(() => {
    const isJson = activeTab.endsWith('.json');
    if (!isJson || !scrollRef.current) return;
    const lineHeight = 20;
    const containerH = scrollRef.current.clientHeight || 160;
    const targetTop = Math.max(0, (activeLineIdx + 1) * lineHeight - containerH * 0.72);
    scrollRef.current.scrollTop = targetTop;
  }, [activeLineIdx, activeTab]);

  const isJsonTab = activeTab.endsWith('.json');
  const keyLabel = mode === 'flower' ? 'lang' : 'title';

  return (
    <div className="code-panel">
      <div className="code-tabs">
        {tabs.map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setActiveTab(tab)}
            className={`code-tab ${activeTab === tab ? 'is-active' : ''}`}
          >
            {tab}
          </button>
        ))}
      </div>

      <div className="code-body" ref={scrollRef}>
        {isJsonTab && (
          <div className="code-lines">
            <div className="code-line">
              <span className="ln">1</span>
              <span className="tok-punct">[</span>
            </div>
            {items.map((entry, idx) => {
              const lineNum = idx + 2;
              const isCurrent = idx === activeLineIdx;
              const labelVal = entry[keyLabel];
              return (
                <div
                  key={`${labelVal}-${idx}`}
                  className={`code-line ${isCurrent ? 'is-current' : ''}`}
                >
                  <span className="ln">{lineNum}</span>
                  <span className="code-content">
                    {'  '}
                    <span className="tok-punct">{'{ '}</span>
                    <span className="tok-key">"{keyLabel}"</span>
                    <span className="tok-punct">: </span>
                    <span className="tok-str">"{labelVal}"</span>
                    <span className="tok-punct">, </span>
                    <span className="tok-key">"text"</span>
                    <span className="tok-punct">: </span>
                    <span className="tok-val">"{entry.text}"</span>
                    <span className="tok-punct">
                      {idx < items.length - 1 ? ' },' : ' }'}
                    </span>
                    {isCurrent && <span className="cursor-bar" />}
                  </span>
                </div>
              );
            })}
            <div className="code-line">
              <span className="ln">{items.length + 2}</span>
              <span className="tok-punct">]</span>
            </div>
          </div>
        )}

        {activeTab === 'petalCoordinates.js' && (
          <div className="code-lines">
            {PETAL_CODE_SNIPPET.map((line, i) => (
              <div key={i} className="code-line">
                <span className="ln">{i + 1}</span>
                <span className="code-content tok-js">{line}</span>
              </div>
            ))}
          </div>
        )}

        {activeTab === 'wordShaders.js' && (
          <div className="code-lines">
            {SHADER_CODE_SNIPPET.map((line, i) => (
              <div key={i} className="code-line">
                <span className="ln">{i + 1}</span>
                <span className="code-content tok-glsl">{line}</span>
              </div>
            ))}
          </div>
        )}

        {activeTab === 'doomDepth.js' && (
          <div className="code-lines">
            {DOOM_DEPTH_SNIPPET.map((line, i) => (
              <div key={i} className="code-line">
                <span className="ln">{i + 1}</span>
                <span className="code-content tok-js">{line}</span>
              </div>
            ))}
          </div>
        )}

        {activeTab === 'hanumanDepth.js' && (
          <div className="code-lines">
            {HANUMAN_DEPTH_SNIPPET.map((line, i) => (
              <div key={i} className="code-line">
                <span className="ln">{i + 1}</span>
                <span className="code-content tok-js">{line}</span>
              </div>
            ))}
          </div>
        )}

        {activeTab === 'doomShaders.js' && (
          <div className="code-lines">
            {DOOM_SHADER_SNIPPET.map((line, i) => (
              <div key={i} className="code-line">
                <span className="ln">{i + 1}</span>
                <span className="code-content tok-glsl">{line}</span>
              </div>
            ))}
          </div>
        )}

        {activeTab === 'auraShaders.js' && (
          <div className="code-lines">
            {AURA_SHADER_SNIPPET.map((line, i) => (
              <div key={i} className="code-line">
                <span className="ln">{i + 1}</span>
                <span className="code-content tok-glsl">{line}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="code-statusbar">
        <div className="status-left">
          <span className="live-dot" />
          <span>Live</span>
          <span className="muted">
            {isJsonTab ? 'JSON' : activeTab.includes('Shader') ? 'GLSL' : 'JavaScript'}
          </span>
          <span className="muted">UTF-8</span>
          <span className="muted">
            Ln {isJsonTab ? activeLineIdx + 2 : 1}, Col 1
          </span>
        </div>
        <div className="status-right muted">
          {mode === 'doom'
            ? '27,000 instances · Dr Doom'
            : mode === 'hanuman'
            ? `32,000 instances · ${items.length} Chalisa lines`
            : '22,186 instances · 117 languages'}
        </div>
      </div>
    </div>
  );
}
