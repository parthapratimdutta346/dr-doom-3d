export const auraVertexShader = /* glsl */ `
  attribute vec3 aStartPos;
  attribute vec3 aTargetPos;
  attribute vec3 aRightVec;
  attribute vec3 aUpVec;
  attribute vec4 aUvRect;
  attribute vec3 aColor;
  attribute vec4 aMeta; // x: aspect, y: scale, z: delay, w: partType (0=aura, 1=dhyana, 2=ram, 3=tail)

  uniform float uTime;
  uniform float uAssemble;
  uniform float uBreath;
  uniform float uActivePart; // -1=all, 0=aura, 1=dhyana, 2=ram, 3=tail

  varying vec2 vUv;
  varying vec3 vColor;
  varying float vOpacity;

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

    // Gentle living meditation breath & wind ripple on tail/aura/ribbons
    float breathAmp = partType < 0.5 ? 0.06 : (partType > 2.5 ? 0.045 : 0.015);
    float wave = sin(uTime * 1.15 + pos.y * 1.4 + pos.x * 0.9) * breathAmp * arrive * uBreath;
    pos.x += wave * (partType > 2.5 ? 1.4 : 0.6);
    pos.z += cos(uTime * 0.85 + pos.y * 1.2) * breathAmp * 0.8 * arrive * uBreath;
    pos.y += sin(uTime * 0.95) * 0.018 * arrive * (partType > 0.5 ? 1.0 : 0.4);

    vec3 rightDir = normalize(mix(vec3(1.0, 0.0, 0.0), aRightVec, arrive));
    vec3 upDir = normalize(mix(vec3(0.0, 1.0, 0.0), aUpVec, arrive));

    float flightScale = mix(1.6, 1.0, arrive);
    vec2 quadOffset = position.xy * vec2(baseScale * aspect, baseScale) * flightScale;
    vec3 worldPos = pos + rightDir * quadOffset.x + upDir * quadOffset.y;

    gl_Position = projectionMatrix * modelViewMatrix * vec4(worldPos, 1.0);
    vUv = aUvRect.xy + uv * aUvRect.zw;

    // Optional interactive phase highlighting (gentle dim keeps full figure visible)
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

    float auraPulse = 0.88 + 0.12 * sin(uTime * 1.8 + delay * 18.0);
    float baseAlpha = partType < 0.5 ? 0.62 : 0.96;

    vColor = aColor * highlight;
    vOpacity = smoothstep(0.02, 0.24, localProg) * baseAlpha * auraPulse * dim;
  }
`;

export const auraFragmentShader = /* glsl */ `
  uniform sampler2D uAtlas;

  varying vec2 vUv;
  varying vec3 vColor;
  varying float vOpacity;

  void main() {
    vec4 tex = texture2D(uAtlas, vUv);
    float alpha = tex.a * vOpacity;

    if (alpha < 0.18) discard;

    float edge = smoothstep(0.18, 0.55, tex.a);
    vec3 litColor = vColor * (1.05 + 0.22 * edge);
    gl_FragColor = vec4(litColor, alpha);
  }
`;
