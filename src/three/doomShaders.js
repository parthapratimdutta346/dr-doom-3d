export const doomVertexShader = /* glsl */ `
  attribute vec3 aStartPos;
  attribute vec3 aTargetPos;
  attribute vec3 aRightVec;
  attribute vec3 aUpVec;
  attribute vec4 aUvRect;
  attribute vec4 aImgBounds; // xy: center UV on doom-ref.jpg, zw: UV width/height of quad
  attribute vec4 aMeta;      // x: aspect, y: scale, z: delay, w: partType (0=aura, 1=armor, 2=mask, 3=cloak)

  uniform float uTime;
  uniform float uAssemble;
  uniform float uBreath;
  uniform float uActivePart;

  varying vec2 vUv;
  varying vec2 vRefUv;
  varying float vOpacity;
  varying float vHighlight;

  float easeOutCubic(float t) {
    float inv = 1.0 - t;
    return 1.0 - inv * inv * inv;
  }

  void main() {
    float aspect = aMeta.x;
    float baseScale = aMeta.y;
    float delay = aMeta.z;
    float partType = aMeta.w;

    float localProg = clamp((uAssemble - delay * 0.55) / 0.45, 0.0, 1.0);
    float arrive = easeOutCubic(localProg);

    // Spiraling inward vortex motion during assembly
    float swirlAngle = (1.0 - arrive) * (2.6 + delay * 2.2);
    float sSin = sin(swirlAngle);
    float sCos = cos(swirlAngle);
    vec3 swirledStart = vec3(
      aStartPos.x * sCos - aStartPos.z * sSin,
      aStartPos.y + sin(uTime * 0.9 + delay * 10.0) * 0.35 * (1.0 - arrive),
      aStartPos.x * sSin + aStartPos.z * sCos
    );

    vec3 pos = mix(swirledStart, aTargetPos, arrive);

    // Subtle living wind ripple on flowing cloak & ambient storm aura; mask stays crisp
    float breathAmp = partType < 0.5 ? 0.032 : (partType > 2.5 ? 0.038 : (partType > 1.5 ? 0.006 : 0.012));
    float wave = sin(uTime * 1.15 + pos.y * 1.4 + pos.x * 0.9) * breathAmp * arrive * uBreath;
    pos.x += wave * (partType > 2.5 ? 1.2 : 0.5);
    pos.z += cos(uTime * 0.85 + pos.y * 1.2) * breathAmp * 0.7 * arrive * uBreath;

    vec3 rightDir = normalize(mix(vec3(1.0, 0.0, 0.0), aRightVec, arrive));
    vec3 upDir = normalize(mix(vec3(0.0, 1.0, 0.0), aUpVec, arrive));

    float flightScale = mix(1.55, 1.0, arrive);
    vec2 quadOffset = position.xy * vec2(baseScale * aspect, baseScale) * flightScale;
    vec3 worldPos = pos + rightDir * quadOffset.x + upDir * quadOffset.y;

    gl_Position = projectionMatrix * modelViewMatrix * vec4(worldPos, 1.0);
    vUv = aUvRect.xy + uv * aUvRect.zw;
    vRefUv = aImgBounds.xy + (uv - 0.5) * aImgBounds.zw;

    float highlight = 1.0;
    float dim = 1.0;
    if (uActivePart >= -0.5) {
      float diff = abs(partType - uActivePart);
      if (diff < 0.25) {
        highlight = 1.24;
      } else {
        dim = 0.65;
      }
    }

    float pulse = 0.94 + 0.06 * sin(uTime * 1.6 + delay * 16.0);
    vHighlight = highlight;
    vOpacity = smoothstep(0.02, 0.24, localProg) * pulse * dim;
  }
`;

export const doomFragmentShader = /* glsl */ `
  uniform sampler2D uAtlas;
  uniform sampler2D uRefMap;

  varying vec2 vUv;
  varying vec2 vRefUv;
  varying float vOpacity;
  varying float vHighlight;

  void main() {
    vec4 tex = texture2D(uAtlas, vUv);
    float glyph = smoothstep(0.08, 0.52, tex.a);
    float alpha = glyph * vOpacity;
    if (alpha < 0.06) discard;

    vec3 refCol = texture2D(uRefMap, clamp(vRefUv, 0.001, 0.999)).rgb;

    // Vivid tone-mapped lift so bold "Dr Doom" glyphs match the reference brightness & contrast
    vec3 lifted = pow(max(refCol, vec3(0.022)), vec3(0.68)) * 1.58;
    float lum = dot(lifted, vec3(0.299, 0.587, 0.114));
    vec3 saturated = mix(vec3(lum), lifted, 1.16);
    vec3 litColor = clamp(saturated * vHighlight, 0.0, 1.0);

    gl_FragColor = vec4(litColor, alpha);
  }
`;
