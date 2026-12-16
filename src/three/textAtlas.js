import * as THREE from 'three';

const FONT_STACK =
  '"Noto Serif Devanagari", "Nirmala UI", "Noto Serif", "Georgia", "Times New Roman", "Sylfaen", "Leelawadee UI", "Khmer UI", "Myanmar Text", "Microsoft YaHei", "Yu Mincho", "Malgun Gothic", "Ebrima", serif';

/**
 * Builds a high-DPI CanvasTexture atlas containing all phrases
 * with tight UV rectangles and per-phrase aspect ratios so no script is stretched.
 */
export function createLanguageAtlas(languages, renderer, options = {}) {
  const maxTex = renderer?.capabilities?.maxTextureSize || 4096;
  const atlasSize = maxTex >= 4096 ? 4096 : 2048;
  const cols = options.cols || 8;
  const rows = options.rows || 15;
  const cellW = atlasSize / cols;
  const cellH = atlasSize / rows;
  const scale = atlasSize / 4096;

  const canvas = document.createElement('canvas');
  canvas.width = atlasSize;
  canvas.height = atlasSize;
  const ctx = canvas.getContext('2d', { alpha: true });
  ctx.clearRect(0, 0, atlasSize, atlasSize);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';

  const meta = new Array(languages.length);
  const maxTextW = cellW - 28 * scale;
  const baseFontPx = (options.baseFontPx || 88) * scale;
  const minFontPx = 36 * scale;
  const fontWeight = options.fontWeight || '400';
  const boxHeightMult = options.boxHeightMult || 1.48;
  const padYScale = options.padYScale ?? 18;

  for (let i = 0; i < languages.length; i++) {
    const { text } = languages[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const cx = col * cellW + cellW * 0.5;
    const cy = row * cellH + cellH * 0.5;

    let fontPx = baseFontPx;
    ctx.font = `${fontWeight} ${fontPx}px ${FONT_STACK}`;
    let measured = ctx.measureText(text).width;

    if (measured > maxTextW) {
      fontPx = Math.max(minFontPx, Math.floor((fontPx * maxTextW) / measured));
      ctx.font = `${fontWeight} ${fontPx}px ${FONT_STACK}`;
      measured = ctx.measureText(text).width;
    }

    ctx.fillText(text, cx, cy);

    const padX = 10 * scale;
    const padY = padYScale * scale;
    const boxW = Math.min(cellW - 4 * scale, measured + padX * 2);
    const boxH = Math.min(cellH - 4 * scale, fontPx * boxHeightMult + padY * 2);

    const leftPx = cx - boxW * 0.5;
    const topPx = cy - boxH * 0.5;

    const u0 = leftPx / atlasSize;
    const uSpan = boxW / atlasSize;
    // CanvasTexture uses flipY = true, so canvas top (topPx) maps to v = 1 - topPx/atlasSize
    const v0 = 1.0 - (topPx + boxH) / atlasSize;
    const vSpan = boxH / atlasSize;

    meta[i] = {
      u0,
      v0,
      uSpan,
      vSpan,
      aspect: boxW / boxH,
    };
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  if (renderer?.capabilities) {
    texture.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  }
  texture.needsUpdate = true;

  return { texture, meta };
}
