export const wordVertexShader = /* glsl */ `
  attribute vec3 aStartPos;
  attribute vec3 aBudPos;
  attribute vec3 aBloomPos;
  attribute vec3 aBudRight;
  attribute vec3 aBudUp;
  attribute vec3 aBloomRight;
  attribute vec3 aBloomUp;
  attribute vec4 aUvRect;
  attribute vec3 aColor;
  attribute vec4 aMeta; // x: aspect, y: scale, z: delay, w: partType (0=petal, 1=stem)

  uniform float uTime;
  uniform float uAssemble;
  uniform float uBloom;
  uniform float uActivePart; // -1=all, 0=bud, 1=stem, 2=bloom, 3=petals

  varying vec2 vUv;
  varying vec3 vColor;
  varying float vOpacity;

  float easeOutCubic(float t) {
    float inv = 1.0 - t;
    return 1.0 - inv * inv * inv;
  }

  float easeInOutCubic(float t) {
    return t < 0.5 ? 4.0 * t * t * t : 1.0 - pow(-2.0 * t + 2.0, 3.0) * 0.5;
  }

  void main() {
    float aspect = aMeta.x;
    float baseScale = aMeta.y;
    float delay = aMeta.z;
    float partType = aMeta.w;

    // Staggered arrival into the bud + stem
    float localProg = clamp((uAssemble - delay * 0.55) / 0.45, 0.0, 1.0);
    float arrive = easeOutCubic(localProg);

    // Smooth morph from bud -> open bloom
    float bloomT = easeInOutCubic(clamp(uBloom, 0.0, 1.0));
    vec3 targetPos = mix(aBudPos, aBloomPos, bloomT);

    // Swirl arc during inward assembly flight
    float swirlAngle = (1.0 - arrive) * (2.4 + delay * 2.0);
    float sSin = sin(swirlAngle);
    float sCos = cos(swirlAngle);
    vec3 swirledStart = vec3(
      aStartPos.x * sCos - aStartPos.z * sSin,
      aStartPos.y + sin(uTime * 0.8 + delay * 12.0) * 0.35 * (1.0 - arrive),
      aStartPos.x * sSin + aStartPos.z * sCos
    );

    vec3 centerPos = mix(swirledStart, targetPos, arrive);

    // Gentle organic breeze after assembly
    float breeze = sin(uTime * 0.9 + centerPos.y * 1.1 + centerPos.x * 0.6) * 0.025 * arrive;
    centerPos.x += breeze * smoothstep(-3.0, 2.2, centerPos.y);
    centerPos.z += cos(uTime * 0.7 + centerPos.y) * 0.015 * arrive;

    // Surface tangent frame (horizontal billboard while flying, surface-aligned once landed)
    vec3 targetRight = normalize(mix(aBudRight, aBloomRight, bloomT));
    vec3 targetUp = normalize(mix(aBudUp, aBloomUp, bloomT));

    vec3 flyRight = vec3(1.0, 0.0, 0.0);
    vec3 flyUp = vec3(0.0, 1.0, 0.0);

    vec3 rightVec = normalize(mix(flyRight, targetRight, smoothstep(0.35, 1.0, arrive)));
    vec3 upVec = normalize(mix(flyUp, targetUp, smoothstep(0.35, 1.0, arrive)));

    // Expand scale slightly in flight for cinematic ribbon trail
    float flightScale = mix(1.55, 1.0, arrive);
    vec2 quadOffset = position.xy * vec2(baseScale * aspect, baseScale) * flightScale;
    vec3 worldPos = centerPos + rightVec * quadOffset.x + upVec * quadOffset.y;

    vec4 mvPosition = modelViewMatrix * vec4(worldPos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    // Map unit quad UV [0..1] to the specific language cell in the atlas
    vUv = aUvRect.xy + uv * aUvRect.zw;

    // Subtle distance brightness and phase highlighting
    float highlight = 1.0;
    float dim = 1.0;
    if (uActivePart > 0.5 && uActivePart < 1.5) {
      // Stem highlighted
      highlight = partType > 0.5 ? 1.25 : 0.45;
    } else if (uActivePart >= 1.5) {
      // Bloom / petals highlighted
      highlight = partType < 0.5 ? 1.18 : 0.45;
    }

    vColor = aColor * highlight;
    vOpacity = smoothstep(0.02, 0.25, localProg) * (0.86 + 0.14 * sin(uTime * 1.6 + delay * 20.0)) * dim;
  }
`;

export const wordFragmentShader = /* glsl */ `
  uniform sampler2D uAtlas;

  varying vec2 vUv;
  varying vec3 vColor;
  varying float vOpacity;

  void main() {
    vec4 tex = texture2D(uAtlas, vUv);
    float alpha = tex.a * vOpacity;

    // Sharp cutout preserves crisp typography + clean 3D depth occlusion across 22,186 layers
    if (alpha < 0.22) discard;

    float edge = smoothstep(0.22, 0.55, tex.a);
    vec3 litColor = vColor * (1.06 + 0.24 * edge);
    gl_FragColor = vec4(litColor, alpha);
  }
`;
