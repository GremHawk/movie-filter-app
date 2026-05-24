/** Options for Kodak/Fuji-style monochrome film grain. */
export type FilmGrainOptions = {
  /** User slider 0–100 (0 = none, 100 = strong film grain). */
  amount: number;
  /** Small boost from reference-image analysis (about 0.7–1.2). */
  boost?: number;
  /** Average image luminance 0–1; darker images get less grain automatically. */
  imageLuminance?: number;
};

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

/** How much grain to show at a given pixel luminance (0 = black, 1 = white). */
export function grainMaskForLuminance(luminance: number): number {
  if (luminance < 0.06) return 0;
  if (luminance < 0.22) return lerp(0, 0.45, (luminance - 0.06) / 0.16);
  if (luminance > 0.9) return 0;
  if (luminance > 0.72) return lerp(0.55, 0, (luminance - 0.72) / 0.18);
  return 1;
}

/** Dark photos automatically get softer grain. */
export function darknessGrainDampen(avgLuminance: number): number {
  return clamp((avgLuminance - 0.12) / 0.38, 0.2, 1);
}

/** Turn slider + analysis into a peak overlay alpha (before per-pixel masking). */
export function computeGrainPeakOpacity(options: FilmGrainOptions): number {
  const amount = clamp(options.amount, 0, 100) / 100;
  if (amount <= 0) return 0;

  const boost = options.boost ?? 1;
  const dampen = darknessGrainDampen(options.imageLuminance ?? 0.45);

  // Softer than before: at amount=100 peak ~0.14, at default 25 ~0.028
  return 0.14 * amount * boost * dampen;
}

/**
 * Sample average luminance from an image (0–1).
 * Uses a small canvas for speed.
 */
export function measureImageLuminance(source: CanvasImageSource): number {
  const sampleW = 48;
  const sampleH = 48;
  const canvas = document.createElement("canvas");
  canvas.width = sampleW;
  canvas.height = sampleH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return 0.45;

  ctx.drawImage(source, 0, 0, sampleW, sampleH);
  const { data } = ctx.getImageData(0, 0, sampleW, sampleH);

  let sum = 0;
  let count = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    sum += (data[i] + data[i + 1] + data[i + 2]) / (3 * 255);
    count++;
  }

  return count > 0 ? sum / count : 0.45;
}

/** Build luminance map (0–1 per pixel) at reduced resolution. */
function buildLuminanceMap(
  source: CanvasImageSource,
  width: number,
  height: number,
  mapW: number,
  mapH: number
): Float32Array {
  const canvas = document.createElement("canvas");
  canvas.width = mapW;
  canvas.height = mapH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new Float32Array(mapW * mapH).fill(0.45);

  ctx.drawImage(source, 0, 0, mapW, mapH);
  const { data } = ctx.getImageData(0, 0, mapW, mapH);
  const map = new Float32Array(mapW * mapH);

  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    map[p] = (data[i] + data[i + 1] + data[i + 2]) / (3 * 255);
  }

  return map;
}

/** Soft monochrome noise: coarse random + upscale + blur (not sharp RGB dots). */
function createSoftGrainNoise(width: number, height: number): Float32Array {
  const coarseW = Math.max(8, Math.ceil(width / 10));
  const coarseH = Math.max(8, Math.ceil(height / 10));
  const coarse = new Float32Array(coarseW * coarseH);

  for (let i = 0; i < coarse.length; i++) {
    coarse[i] = Math.random() * 2 - 1;
  }

  const fine = new Float32Array(width * height);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const gx = (x / (width - 1)) * (coarseW - 1);
      const gy = (y / (height - 1)) * (coarseH - 1);
      const x0 = Math.floor(gx);
      const y0 = Math.floor(gy);
      const x1 = Math.min(x0 + 1, coarseW - 1);
      const y1 = Math.min(y0 + 1, coarseH - 1);
      const tx = gx - x0;
      const ty = gy - y0;

      const v00 = coarse[y0 * coarseW + x0];
      const v10 = coarse[y0 * coarseW + x1];
      const v01 = coarse[y1 * coarseW + x0];
      const v11 = coarse[y1 * coarseW + x1];

      const top = lerp(v00, v10, tx);
      const bottom = lerp(v01, v11, tx);
      fine[y * width + x] = lerp(top, bottom, ty) * 0.55;
    }
  }

  blurGrainPass(fine, width, height, 2);
  blurGrainPass(fine, width, height, 1);

  return fine;
}

function blurGrainPass(data: Float32Array, width: number, height: number, radius: number) {
  const copy = new Float32Array(data);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let count = 0;
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const nx = clamp(x + dx, 0, width - 1);
          const ny = clamp(y + dy, 0, height - 1);
          sum += copy[ny * width + nx];
          count++;
        }
      }
      data[y * width + x] = sum / count;
    }
  }
}

/**
 * Draw soft film grain onto a canvas context (overlay blend).
 * Call after the filtered photo is already drawn.
 */
export function applyFilmGrainToCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  sourceForLuminance: CanvasImageSource,
  options: FilmGrainOptions
): void {
  const peakOpacity = computeGrainPeakOpacity({
    ...options,
    imageLuminance:
      options.imageLuminance ??
      measureImageLuminance(sourceForLuminance),
  });
  if (peakOpacity <= 0.001) return;

  const grainW = Math.max(64, Math.floor(width / 3));
  const grainH = Math.max(64, Math.floor(height / 3));

  const noise = createSoftGrainNoise(grainW, grainH);
  const lumMap = buildLuminanceMap(sourceForLuminance, width, height, grainW, grainH);

  const grainCanvas = document.createElement("canvas");
  grainCanvas.width = grainW;
  grainCanvas.height = grainH;
  const gctx = grainCanvas.getContext("2d");
  if (!gctx) return;

  const imageData = gctx.createImageData(grainW, grainH);

  for (let i = 0, p = 0; i < imageData.data.length; i += 4, p++) {
    const lum = lumMap[p];
    const mask = grainMaskForLuminance(lum);
    const n = noise[p];
    const alpha = peakOpacity * mask * (0.65 + Math.abs(n) * 0.35);

    const gray = 128 + n * 28;
    imageData.data[i] = gray;
    imageData.data[i + 1] = gray;
    imageData.data[i + 2] = gray;
    imageData.data[i + 3] = clamp(alpha, 0, 1) * 255;
  }

  gctx.putImageData(imageData, 0, 0);

  ctx.save();
  ctx.globalCompositeOperation = "overlay";
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(grainCanvas, 0, 0, width, height);
  ctx.restore();
}
