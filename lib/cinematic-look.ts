import { applyFilmGrainToCanvas, measureImageLuminance } from "@/lib/film-grain";

export type FilmStyle =
  | "cyberpunk"
  | "neon"
  | "noir"
  | "japanese"
  | "nolan"
  | "animation"
  | "warm-drama"
  | "blockbuster"
  | "classic";

type Rgb = [number, number, number];

export type ReferenceAnalysis = {
  avgLum: number;
  avgSat: number;
  dynamicRange: number;
  blackLevel: number;
  colorTemp: number;
  edgeFeel: number;
  shadowRaw: Rgb;
  highlightRaw: Rgb;
  midRaw: Rgb;
};

type ImageAnalysisSnapshot = {
  dominantColors: Rgb[];
  analysis: ReferenceAnalysis;
  qualityScore: number;
};

/** Full cinematic filter profile extracted from a reference still. */
export type CinematicFilterProfile = {
  label: string;
  description: string;
  filmStyle: FilmStyle;
  brightness: number;
  contrast: number;
  saturation: number;
  hueRotate: number;
  shadowTint: { r: number; g: number; b: number };
  highlightTint: { r: number; g: number; b: number };
  midtoneTint: { r: number; g: number; b: number };
  vignette: number;
  bloom: number;
  grain: number;
  matteBlack: number;
  sharpness: number;
  lutStrength: number;
  dominantColors: string[];
};

export type CinematicLookControls = {
  strength: number;
  grain: number;
  bloom: number;
  matteBlack: number;
};

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function pixelBrightness(r: number, g: number, b: number) {
  return (r + g + b) / 3;
}

function luminance(r: number, g: number, b: number) {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function rgbToHsl(r: number, g: number, b: number) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lightness = (max + min) / 2;
  let hue = 0;
  let saturation = 0;
  if (max !== min) {
    const delta = max - min;
    saturation = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
    switch (max) {
      case r:
        hue = ((g - b) / delta + (g < b ? 6 : 0)) / 6;
        break;
      case g:
        hue = ((b - r) / delta + 2) / 6;
        break;
      default:
        hue = ((r - g) / delta + 4) / 6;
    }
  }
  return { hue: hue * 360, saturation, lightness };
}

function rgbToHex(r: number, g: number, b: number) {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

function averageRgb(pixels: Rgb[]): Rgb {
  if (pixels.length === 0) return [128, 128, 128];
  const sum = pixels.reduce(
    (acc, [r, g, b]) => [acc[0] + r, acc[1] + g, acc[2] + b],
    [0, 0, 0]
  );
  return [
    Math.round(sum[0] / pixels.length),
    Math.round(sum[1] / pixels.length),
    Math.round(sum[2] / pixels.length),
  ];
}

function blendRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return [
    Math.round(lerp(a[0], b[0], t)),
    Math.round(lerp(a[1], b[1], t)),
    Math.round(lerp(a[2], b[2], t)),
  ];
}

function percentile(values: number[], p: number) {
  if (values.length === 0) return 0.5;
  const sorted = [...values].sort((x, y) => x - y);
  const index = clamp(Math.floor(sorted.length * p), 0, sorted.length - 1);
  return sorted[index];
}

function median(values: number[]) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

function medianRgb(colors: Rgb[]): Rgb {
  if (colors.length === 0) return [128, 128, 128];
  return [
    Math.round(median(colors.map(([r]) => r))),
    Math.round(median(colors.map(([, g]) => g))),
    Math.round(median(colors.map(([, , b]) => b))),
  ];
}

function colorDistance(a: Rgb, b: Rgb) {
  return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
}

function measureBlackBars(data: Uint8ClampedArray, width: number, height: number) {
  const edge = Math.max(2, Math.round(Math.min(width, height) * 0.05));
  let darkEdgePixels = 0;
  let edgePixels = 0;

  const sample = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    return pixelBrightness(data[i], data[i + 1], data[i + 2]) / 255;
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const onEdge = x < edge || x >= width - edge || y < edge || y >= height - edge;
      if (!onEdge) continue;
      edgePixels++;
      if (sample(x, y) < 0.08) darkEdgePixels++;
    }
  }

  return edgePixels > 0 ? darkEdgePixels / edgePixels : 0;
}

function scoreImageQuality(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  analysis: ReferenceAnalysis
): number | null {
  if (analysis.avgLum < 0.14) return null;
  if (analysis.avgLum > 0.82) return null;
  if (analysis.dynamicRange < 0.14) return null;
  if (analysis.edgeFeel < 0.025) return null;
  if (measureBlackBars(data, width, height) > 0.38) return null;

  const validRatio = extractValidPixels(data).length / (width * height);
  if (validRatio < 0.22) return null;

  return clamp(
    0.25 +
      analysis.dynamicRange * 0.35 +
      Math.min(analysis.edgeFeel, 0.2) * 1.4 +
      Math.min(validRatio, 0.65) * 0.35,
    0,
    1
  );
}

function clusterStableColors(colors: Rgb[], count = 5): Rgb[] {
  if (colors.length === 0) return [[120, 90, 70]];
  const k = clamp(count, 3, 5);
  const step = Math.max(1, Math.floor(colors.length / k));
  let centroids: Rgb[] = [];
  for (let i = 0; i < k; i++) centroids.push([...colors[i * step]]);

  for (let round = 0; round < 5; round++) {
    const groups: Rgb[][] = Array.from({ length: k }, () => []);
    for (const color of colors) {
      let best = 0;
      let bestDist = Infinity;
      for (let j = 0; j < centroids.length; j++) {
        const d = colorDistance(color, centroids[j]);
        if (d < bestDist) {
          bestDist = d;
          best = j;
        }
      }
      groups[best].push(color);
    }
    centroids = groups.map((group, i) =>
      group.length ? averageRgb(group) : centroids[i]
    );
  }

  return centroids
    .map((centroid, index) => ({
      centroid,
      weight: colors.filter((color) => {
        let best = 0;
        let bestDist = Infinity;
        for (let j = 0; j < centroids.length; j++) {
          const d = colorDistance(color, centroids[j]);
          if (d < bestDist) {
            bestDist = d;
            best = j;
          }
        }
        return best === index;
      }).length,
    }))
    .sort((a, b) => b.weight - a.weight)
    .map(({ centroid }) => centroid)
    .slice(0, k);
}

function aggregateMovieSnapshots(snapshots: ImageAnalysisSnapshot[]) {
  const sorted = [...snapshots].sort((a, b) => a.analysis.avgLum - b.analysis.avgLum);
  const trimStart = Math.floor(sorted.length * 0.12);
  const trimEnd = Math.ceil(sorted.length * 0.88);
  const pool =
    sorted.slice(trimStart, trimEnd).length >= 4 ? sorted.slice(trimStart, trimEnd) : snapshots;

  const analysis: ReferenceAnalysis = {
    avgLum: median(pool.map((item) => item.analysis.avgLum)),
    avgSat: median(pool.map((item) => item.analysis.avgSat)),
    dynamicRange: median(pool.map((item) => item.analysis.dynamicRange)),
    blackLevel: median(pool.map((item) => item.analysis.blackLevel)),
    colorTemp: median(pool.map((item) => item.analysis.colorTemp)),
    edgeFeel: median(pool.map((item) => item.analysis.edgeFeel)),
    shadowRaw: medianRgb(pool.map((item) => item.analysis.shadowRaw)),
    highlightRaw: medianRgb(pool.map((item) => item.analysis.highlightRaw)),
    midRaw: medianRgb(pool.map((item) => item.analysis.midRaw)),
  };

  const weightedColors = pool.flatMap((item) =>
    item.dominantColors.flatMap((color) =>
      Array.from({ length: Math.max(1, Math.round(item.qualityScore * 3)) }, () => color)
    )
  );

  return {
    analysis,
    dominantColors: clusterStableColors(weightedColors, 5),
    pool,
  };
}

function detectFilmStyleFromSnapshots(
  dominantColors: Rgb[],
  analysis: ReferenceAnalysis,
  snapshots: ImageAnalysisSnapshot[]
): FilmStyle {
  const votes = snapshots.map((item) =>
    detectFilmStyle(item.dominantColors, item.analysis)
  );
  const weights = new Map<FilmStyle, number>();
  for (let i = 0; i < votes.length; i++) {
    const style = votes[i];
    weights.set(style, (weights.get(style) ?? 0) + snapshots[i].qualityScore);
  }

  let bestStyle: FilmStyle = detectFilmStyle(dominantColors, analysis);
  let bestWeight = -1;
  for (const [style, weight] of weights) {
    if (weight > bestWeight) {
      bestStyle = style;
      bestWeight = weight;
    }
  }
  return bestStyle;
}

/** 0 = original, 50 = obvious, 100 = strong LUT look */
export function strengthBlend(strength: number): number {
  const x = clamp(strength, 0, 100) / 100;
  if (x <= 0) return 0;
  return x * x * (3 - 2 * x);
}

function extractValidPixels(data: Uint8ClampedArray): Rgb[] {
  const pixels: Rgb[] = [];
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const bright = pixelBrightness(r, g, b);
    if (bright < 25 || bright > 235) continue;
    pixels.push([r, g, b]);
  }
  return pixels;
}

function extractDominantColors(pixels: Rgb[], count = 5): Rgb[] {
  if (pixels.length === 0) return [[120, 90, 70]];
  const k = clamp(count, 3, 5);
  const step = Math.max(1, Math.floor(pixels.length / k));
  let centroids: Rgb[] = [];
  for (let i = 0; i < k; i++) centroids.push([...pixels[i * step]]);

  for (let round = 0; round < 6; round++) {
    const groups: Rgb[][] = Array.from({ length: k }, () => []);
    for (const pixel of pixels) {
      let best = 0;
      let bestDist = Infinity;
      for (let j = 0; j < centroids.length; j++) {
        const d = colorDistance(pixel, centroids[j]);
        if (d < bestDist) {
          bestDist = d;
          best = j;
        }
      }
      groups[best].push(pixel);
    }
    centroids = groups.map((group, i) =>
      group.length ? averageRgb(group) : centroids[i]
    );
  }
  return centroids.slice(0, k);
}

function analyzeReference(data: Uint8ClampedArray, canvasWidth?: number, canvasHeight?: number) {
  const shadows: Rgb[] = [];
  const highlights: Rgb[] = [];
  const mids: Rgb[] = [];
  const luminances: number[] = [];
  const saturations: number[] = [];
  let edgeSum = 0;
  let edgeCount = 0;

  const width = canvasWidth ?? Math.round(Math.sqrt(data.length / 4));
  const height = canvasHeight ?? Math.round(data.length / 4 / width);
  const getLum = (i: number) => luminance(data[i], data[i + 1], data[i + 2]);

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const bright = pixelBrightness(r, g, b);
    if (bright < 25 || bright > 235) continue;

    const lum = bright / 255;
    luminances.push(lum);
    saturations.push(rgbToHsl(r, g, b).saturation);

    if (lum < 0.35) shadows.push([r, g, b]);
    else if (lum > 0.65) highlights.push([r, g, b]);
    else mids.push([r, g, b]);

    const px = (i / 4) % width;
    const py = Math.floor(i / 4 / width);
    if (px > 0 && py > 0 && py < height) {
      const left = getLum(i - 4);
      const up = getLum(i - width * 4);
      edgeSum += Math.abs(lum - left) + Math.abs(lum - up);
      edgeCount++;
    }
  }

  const avgLum =
    luminances.length > 0
      ? luminances.reduce((a, b) => a + b, 0) / luminances.length
      : 0.45;
  const avgSat =
    saturations.length > 0
      ? saturations.reduce((a, b) => a + b, 0) / saturations.length
      : 0.35;
  const p5 = percentile(luminances, 0.05);
  const p95 = percentile(luminances, 0.95);
  const dynamicRange = p95 - p5;

  const shadowRaw = averageRgb(shadows);
  const highlightRaw = averageRgb(highlights);
  const midRaw = averageRgb(mids.length ? mids : shadows.concat(highlights));

  const allTone = shadows.concat(highlights);
  const avgR =
    allTone.length > 0
      ? allTone.reduce((s, [r]) => s + r, 0) / allTone.length
      : 128;
  const avgB =
    allTone.length > 0
      ? allTone.reduce((s, [, , b]) => s + b, 0) / allTone.length
      : 128;
  const colorTemp = (avgR - avgB) / 255;
  const edgeFeel = edgeCount > 0 ? edgeSum / edgeCount : 0.08;

  return {
    avgLum,
    avgSat,
    dynamicRange,
    blackLevel: p5,
    colorTemp,
    edgeFeel,
    shadowRaw,
    highlightRaw,
    midRaw,
  };
}

/** Detect film look category from palette + tone. */
function detectFilmStyle(
  dominantColors: Rgb[],
  analysis: ReferenceAnalysis
): FilmStyle {
  const hues = dominantColors.map(([r, g, b]) => rgbToHsl(r, g, b).hue);
  const { avgLum, avgSat, dynamicRange, colorTemp } = analysis;

  const hasOrange = hues.some((h) => h >= 10 && h <= 50);
  const hasBlue = hues.some((h) => h >= 185 && h <= 250);
  const hasPurple = hues.some((h) => h >= 250 || h <= 15);
  const hasGreen = hues.some((h) => h >= 75 && h <= 165);
  const hasYellow = hues.some((h) => h >= 45 && h <= 75);
  const hueSpread =
    Math.max(...hues) - Math.min(...hues.map((h) => (h < 180 ? h : h - 360)));

  if (avgLum < 0.34 && avgSat < 0.28 && dynamicRange > 0.32) return "noir";
  if (avgSat > 0.42 && hueSpread > 80) return "animation";
  if ((hasOrange && hasBlue) || (hasPurple && hasOrange)) return "cyberpunk";
  if (hasGreen && (hasYellow || avgSat > 0.38)) return "neon";
  if (dynamicRange > 0.52 && hasOrange && hasBlue && avgSat > 0.3) return "blockbuster";
  if (colorTemp > 0.035 && avgSat < 0.42 && avgLum < 0.56) return "warm-drama";
  if (avgLum > 0.54 && avgSat < 0.38 && dynamicRange < 0.55) return "japanese";
  if (avgLum < 0.42 && colorTemp < -0.02) return "nolan";
  return "classic";
}

const STYLE_LABELS: Record<FilmStyle, string> = {
  cyberpunk: "赛博朋克 · 蓝橙分离",
  neon: "霓虹情绪 · 王家卫",
  noir: "黑色电影 · 高对比",
  japanese: "日系 · 空气感",
  nolan: "冷调史诗 · 深阴影",
  animation: "动画 · 高饱和统一",
  "warm-drama": "暖调剧情 · 情绪光影",
  blockbuster: "好莱坞 · 大片质感",
  classic: "经典电影 LUT",
};

/** Push profile toward a recognizable film look. */
function applyStylePreset(
  style: FilmStyle,
  dominantColors: Rgb[],
  analysis: ReferenceAnalysis
) {
  const dom0 = dominantColors[0] ?? [120, 90, 70];
  const dom1 = dominantColors[1] ?? dom0;
  const { shadowRaw, highlightRaw, midRaw, avgLum, avgSat, dynamicRange, blackLevel } =
    analysis;

  let brightness = clamp(0.9 + (avgLum - 0.48) * 0.32, 0.82, 1.14);
  let contrast = clamp(1.14 + dynamicRange * 0.72, 1.08, 1.58);
  let saturation = clamp(1.08 + avgSat * 0.85, 0.92, 1.75);
  let hueRotate = clamp(analysis.colorTemp * 32, -35, 35);
  let shadowTint = blendRgb(shadowRaw, dom0, 0.55);
  let highlightTint = blendRgb(highlightRaw, dom1, 0.5);
  let midtoneTint: Rgb = blendRgb(midRaw, dom0, 0.35);
  let vignette = clamp(0.22 + (1 - avgLum) * 0.32, 0.18, 0.52);
  let bloom = clamp(0.32 + avgLum * 0.45, 0.22, 0.72);
  let matteBlack = clamp(0.08 + (0.24 - blackLevel) * 0.5, 0.06, 0.28);
  let lutStrength = 0.55;
  let grain = 0.82;

  switch (style) {
    case "cyberpunk":
      shadowTint = blendRgb(shadowRaw, [18, 42, 95], 0.72);
      highlightTint = blendRgb(highlightRaw, [255, 118, 48], 0.68);
      contrast = clamp(1.28 + dynamicRange * 0.5, 1.22, 1.65);
      saturation = clamp(1.35 + avgSat * 0.6, 1.25, 1.85);
      hueRotate = clamp(hueRotate + 8, -35, 35);
      bloom = 0.58;
      lutStrength = 0.72;
      break;
    case "neon":
      shadowTint = blendRgb(shadowRaw, [22, 88, 62], 0.68);
      highlightTint = blendRgb(highlightRaw, [255, 228, 88], 0.65);
      midtoneTint = blendRgb(midRaw, [180, 255, 120], 0.4);
      saturation = clamp(1.28 + avgSat * 0.7, 1.18, 1.7);
      contrast = clamp(1.18 + dynamicRange * 0.45, 1.12, 1.45);
      bloom = 0.52;
      lutStrength = 0.68;
      break;
    case "japanese":
      brightness = clamp(1.02 + (avgLum - 0.5) * 0.15, 0.98, 1.12);
      contrast = clamp(0.92 + dynamicRange * 0.35, 0.88, 1.08);
      saturation = clamp(0.88 + avgSat * 0.45, 0.82, 1.15);
      shadowTint = blendRgb(shadowRaw, [72, 88, 108], 0.45);
      highlightTint = blendRgb(highlightRaw, [255, 248, 235], 0.55);
      bloom = 0.48;
      vignette = 0.14;
      matteBlack = 0.07;
      lutStrength = 0.42;
      break;
    case "nolan":
      shadowTint = blendRgb(shadowRaw, [28, 38, 58], 0.75);
      highlightTint = blendRgb(highlightRaw, [195, 210, 225], 0.5);
      contrast = clamp(1.32 + dynamicRange * 0.55, 1.25, 1.68);
      saturation = clamp(0.82 + avgSat * 0.35, 0.75, 1.05);
      brightness = clamp(0.88 + avgLum * 0.08, 0.82, 0.96);
      vignette = 0.42;
      matteBlack = 0.2;
      bloom = 0.28;
      lutStrength = 0.62;
      grain = 0.78;
      break;
    case "animation":
      shadowTint = blendRgb(shadowRaw, dom0, 0.6);
      highlightTint = blendRgb(highlightRaw, dom1, 0.62);
      midtoneTint = blendRgb(midRaw, dom0, 0.5);
      saturation = clamp(1.42 + avgSat * 0.55, 1.3, 1.95);
      contrast = clamp(1.12 + dynamicRange * 0.4, 1.05, 1.35);
      bloom = 0.55;
      lutStrength = 0.75;
      break;
    case "noir":
      shadowTint = blendRgb(shadowRaw, [18, 18, 24], 0.78);
      highlightTint = blendRgb(highlightRaw, [210, 205, 195], 0.42);
      contrast = clamp(1.38 + dynamicRange * 0.45, 1.3, 1.72);
      saturation = clamp(0.72 + avgSat * 0.25, 0.65, 0.92);
      brightness = clamp(0.84 + avgLum * 0.06, 0.78, 0.92);
      vignette = 0.48;
      matteBlack = 0.22;
      bloom = 0.22;
      lutStrength = 0.58;
      break;
    case "warm-drama":
      shadowTint = blendRgb(shadowRaw, [58, 38, 28], 0.62);
      highlightTint = blendRgb(highlightRaw, [255, 228, 188], 0.62);
      midtoneTint = blendRgb(midRaw, [210, 145, 95], 0.42);
      saturation = clamp(1.05 + avgSat * 0.55, 0.95, 1.35);
      contrast = clamp(1.1 + dynamicRange * 0.42, 1.02, 1.38);
      bloom = 0.46;
      lutStrength = 0.64;
      break;
    case "blockbuster":
      shadowTint = blendRgb(shadowRaw, [22, 48, 72], 0.68);
      highlightTint = blendRgb(highlightRaw, [255, 198, 128], 0.66);
      contrast = clamp(1.26 + dynamicRange * 0.58, 1.18, 1.62);
      saturation = clamp(1.22 + avgSat * 0.55, 1.12, 1.55);
      bloom = 0.5;
      vignette = 0.28;
      lutStrength = 0.7;
      break;
    default:
      shadowTint = blendRgb(shadowRaw, [42, 58, 82], 0.58);
      highlightTint = blendRgb(highlightRaw, [255, 225, 185], 0.55);
      lutStrength = 0.58;
  }

  const sharpness = clamp((analysis.edgeFeel - 0.05) * 2.5, -0.02, 0.1);

  return {
    brightness,
    contrast,
    saturation,
    hueRotate,
    shadowTint: { r: shadowTint[0], g: shadowTint[1], b: shadowTint[2] },
    highlightTint: { r: highlightTint[0], g: highlightTint[1], b: highlightTint[2] },
    midtoneTint: { r: midtoneTint[0], g: midtoneTint[1], b: midtoneTint[2] },
    vignette,
    bloom,
    matteBlack,
    grain,
    sharpness,
    lutStrength,
  };
}

export function buildCinematicProfile(
  dominantColors: Rgb[],
  analysis: ReferenceAnalysis,
  movieTitle: string,
  filmStyle?: FilmStyle
): CinematicFilterProfile {
  const resolvedStyle = filmStyle ?? detectFilmStyle(dominantColors, analysis);
  const preset = applyStylePreset(resolvedStyle, dominantColors, analysis);

  return {
    label: `${movieTitle}`,
    description: STYLE_LABELS[resolvedStyle],
    filmStyle: resolvedStyle,
    ...preset,
    dominantColors: dominantColors.map(([r, g, b]) => rgbToHex(r, g, b)),
  };
}

function analyzeImageSnapshot(
  data: Uint8ClampedArray,
  width: number,
  height: number
): ImageAnalysisSnapshot | null {
  const validPixels = extractValidPixels(data);
  const dominantColors = extractDominantColors(validPixels, 5);
  const analysis = analyzeReference(data, width, height);
  const qualityScore = scoreImageQuality(data, width, height, analysis);
  if (qualityScore === null) return null;

  return { dominantColors, analysis, qualityScore };
}

function loadImageSnapshot(imageUrl: string): Promise<ImageAnalysisSnapshot | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";

    img.onload = () => {
      const sampleWidth = 120;
      const sampleHeight = Math.max(1, Math.round(sampleWidth * (img.height / img.width)));
      const canvas = document.createElement("canvas");
      canvas.width = sampleWidth;
      canvas.height = sampleHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(null);
        return;
      }

      ctx.drawImage(img, 0, 0, sampleWidth, sampleHeight);
      const { data } = ctx.getImageData(0, 0, sampleWidth, sampleHeight);
      resolve(analyzeImageSnapshot(data, sampleWidth, sampleHeight));
    };

    img.onerror = () => resolve(null);
    img.src = imageUrl;
  });
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  mapper: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = [];
  let index = 0;

  async function worker() {
    while (index < items.length) {
      const current = index++;
      results[current] = await mapper(items[current]);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}

export function buildCinematicProfileFromSnapshots(
  snapshots: ImageAnalysisSnapshot[],
  movieTitle: string
): CinematicFilterProfile {
  const { analysis, dominantColors, pool } = aggregateMovieSnapshots(snapshots);
  const filmStyle = detectFilmStyleFromSnapshots(dominantColors, analysis, pool);
  return buildCinematicProfile(dominantColors, analysis, movieTitle, filmStyle);
}

type AppliedLook = {
  css: string;
  shadowTint: { r: number; g: number; b: number };
  highlightTint: { r: number; g: number; b: number };
  midtoneTint: { r: number; g: number; b: number };
  shadowStrength: number;
  highlightStrength: number;
  lutStrength: number;
  vignette: number;
  bloom: number;
  matteBlack: number;
  grainBoost: number;
};

export function computeAppliedLook(
  profile: CinematicFilterProfile,
  controls: CinematicLookControls
): AppliedLook {
  const t = strengthBlend(controls.strength);

  const contrast = lerp(1, profile.contrast, t);
  const saturation = lerp(1, profile.saturation, t);
  const brightness = lerp(1, profile.brightness, t);
  const hueRotate = profile.hueRotate * t;
  const sharpness = profile.sharpness * t;
  const contrastFinal = contrast * (1 + sharpness * 0.5);

  const styleBoost =
    profile.filmStyle === "cyberpunk" || profile.filmStyle === "animation"
      ? 1.12
      : profile.filmStyle === "japanese"
        ? 0.88
        : 1;

  return {
    css: `brightness(${brightness.toFixed(3)}) contrast(${contrastFinal.toFixed(3)}) saturate(${saturation.toFixed(3)}) hue-rotate(${hueRotate.toFixed(1)}deg)`,
    shadowTint: profile.shadowTint,
    highlightTint: profile.highlightTint,
    midtoneTint: profile.midtoneTint,
    shadowStrength: lerp(0, 0.72 * styleBoost, t),
    highlightStrength: lerp(0, 0.65 * styleBoost, t),
    lutStrength: lerp(0, profile.lutStrength, t),
    vignette: lerp(0, profile.vignette, t),
    bloom: (controls.bloom / 100) * profile.bloom * lerp(0.5, 1.15, t),
    matteBlack: (controls.matteBlack / 100) * profile.matteBlack * lerp(0.55, 1.2, t),
    grainBoost: profile.grain,
  };
}

function applySplitToning(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  look: AppliedLook
) {
  if (look.shadowStrength <= 0 && look.highlightStrength <= 0 && look.lutStrength <= 0) return;

  const imageData = ctx.getImageData(0, 0, width, height);
  const { data } = imageData;
  const { shadowTint, highlightTint, midtoneTint, shadowStrength, highlightStrength, lutStrength } =
    look;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const lum = luminance(r, g, b);

    if (lum < 0.4 && shadowStrength > 0) {
      const weight = ((0.4 - lum) / 0.4) * shadowStrength;
      data[i] = clamp(r + (shadowTint.r - r) * weight * 0.58, 0, 255);
      data[i + 1] = clamp(g + (shadowTint.g - g) * weight * 0.58, 0, 255);
      data[i + 2] = clamp(b + (shadowTint.b - b) * weight * 0.58, 0, 255);
    } else if (lum > 0.58 && highlightStrength > 0) {
      const weight = ((lum - 0.58) / 0.42) * highlightStrength;
      data[i] = clamp(r + (highlightTint.r - r) * weight * 0.52, 0, 255);
      data[i + 1] = clamp(g + (highlightTint.g - g) * weight * 0.52, 0, 255);
      data[i + 2] = clamp(b + (highlightTint.b - b) * weight * 0.52, 0, 255);
    }

    if (lutStrength > 0 && lum >= 0.28 && lum <= 0.72) {
      const midWeight = (1 - Math.abs(lum - 0.5) / 0.22) * lutStrength;
      data[i] = clamp(data[i] + (midtoneTint.r - data[i]) * midWeight * 0.38, 0, 255);
      data[i + 1] = clamp(data[i + 1] + (midtoneTint.g - data[i + 1]) * midWeight * 0.38, 0, 255);
      data[i + 2] = clamp(data[i + 2] + (midtoneTint.b - data[i + 2]) * midWeight * 0.38, 0, 255);
    }
  }

  ctx.putImageData(imageData, 0, 0);
}

function applyMatteBlack(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  amount: number
) {
  if (amount <= 0.001) return;

  const imageData = ctx.getImageData(0, 0, width, height);
  const { data } = imageData;

  for (let i = 0; i < data.length; i += 4) {
    const lum = luminance(data[i], data[i + 1], data[i + 2]);
    if (lum > 0.38) continue;
    const lift = amount * (0.32 - lum) * 0.65;
    data[i] = clamp(data[i] + lift * 255 * 0.42, 0, 255);
    data[i + 1] = clamp(data[i + 1] + lift * 255 * 0.38, 0, 255);
    data[i + 2] = clamp(data[i + 2] + lift * 255 * 0.32, 0, 255);
  }

  ctx.putImageData(imageData, 0, 0);

  ctx.save();
  ctx.globalCompositeOperation = "soft-light";
  ctx.fillStyle = `rgba(32, 30, 28, ${amount * 0.55})`;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}

function applyBloom(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  amount: number
) {
  if (amount <= 0.01) return;

  const blurPx = 8 + amount * 28;
  const bloomCanvas = document.createElement("canvas");
  bloomCanvas.width = width;
  bloomCanvas.height = height;
  const bctx = bloomCanvas.getContext("2d");
  if (!bctx) return;

  bctx.drawImage(ctx.canvas, 0, 0);
  bctx.filter = `blur(${blurPx}px) brightness(1.22) saturate(1.12)`;
  bctx.drawImage(bloomCanvas, 0, 0);

  ctx.save();
  ctx.globalCompositeOperation = "screen";
  ctx.globalAlpha = clamp(amount * 0.62, 0, 0.52);
  ctx.drawImage(bloomCanvas, 0, 0);
  ctx.restore();
}

function applyVignette(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  strength: number
) {
  if (strength <= 0.01) return;

  const gradient = ctx.createRadialGradient(
    width / 2,
    height / 2,
    Math.min(width, height) * 0.15,
    width / 2,
    height / 2,
    Math.max(width, height) * 0.75
  );
  gradient.addColorStop(0, "rgba(0,0,0,0)");
  gradient.addColorStop(1, `rgba(0,0,0,${strength})`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
}

export function applyCinematicLookToCanvas(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  width: number,
  height: number,
  profile: CinematicFilterProfile,
  controls: CinematicLookControls
): void {
  const look = computeAppliedLook(profile, controls);

  if (controls.strength <= 0) {
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(source, 0, 0, width, height);
    return;
  }

  ctx.clearRect(0, 0, width, height);
  ctx.filter = look.css;
  ctx.drawImage(source, 0, 0, width, height);
  ctx.filter = "none";

  applySplitToning(ctx, width, height, look);
  applyMatteBlack(ctx, width, height, look.matteBlack);
  applyBloom(ctx, width, height, look.bloom);
  applyVignette(ctx, width, height, look.vignette);

  applyFilmGrainToCanvas(ctx, width, height, ctx.canvas, {
    amount: controls.grain,
    boost: look.grainBoost,
    imageLuminance: measureImageLuminance(ctx.canvas),
  });
}

export function generateCinematicProfileFromImage(
  imageUrl: string,
  movieTitle: string
): Promise<CinematicFilterProfile> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";

    img.onload = () => {
      const sampleWidth = 120;
      const sampleHeight = Math.max(1, Math.round(sampleWidth * (img.height / img.width)));
      const canvas = document.createElement("canvas");
      canvas.width = sampleWidth;
      canvas.height = sampleHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("Could not analyze reference image"));
        return;
      }

      ctx.drawImage(img, 0, 0, sampleWidth, sampleHeight);
      const { data } = ctx.getImageData(0, 0, sampleWidth, sampleHeight);
      const snapshot = analyzeImageSnapshot(data, sampleWidth, sampleHeight);
      if (!snapshot) {
        reject(new Error("Reference image failed quality checks"));
        return;
      }

      resolve(buildCinematicProfileFromSnapshots([snapshot], movieTitle));
    };

    img.onerror = () => reject(new Error("Could not load reference image"));
    img.src = imageUrl;
  });
}

/** Analyze multiple backdrops and build a unified movie-level cinematic look. */
export async function generateCinematicProfileFromMovie(
  imageUrls: string[],
  movieTitle: string
): Promise<CinematicFilterProfile> {
  const uniqueUrls = [...new Set(imageUrls.filter(Boolean))];
  if (uniqueUrls.length === 0) {
    return fallbackCinematicProfile(movieTitle);
  }

  const results = await mapWithConcurrency(uniqueUrls, 4, loadImageSnapshot);
  const snapshots = results.filter(
    (snapshot): snapshot is ImageAnalysisSnapshot => snapshot !== null
  );

  if (snapshots.length === 0 && uniqueUrls.length > 0) {
    try {
      return await generateCinematicProfileFromImage(uniqueUrls[0], movieTitle);
    } catch {
      return fallbackCinematicProfile(movieTitle);
    }
  }

  if (snapshots.length === 1) {
    return buildCinematicProfileFromSnapshots(snapshots, movieTitle);
  }

  return buildCinematicProfileFromSnapshots(snapshots, movieTitle);
}

export const DEFAULT_STRENGTH = 90;

/** Auto-scale bloom / matte / grain from strength — keep grain subtle. */
export function controlsFromStrength(strength: number): CinematicLookControls {
  const t = strengthBlend(strength);
  return {
    strength,
    grain: Math.round(6 + t * 16),
    bloom: Math.round(30 + t * 58),
    matteBlack: Math.round(25 + t * 50),
  };
}

export const DEFAULT_CINEMATIC_CONTROLS = controlsFromStrength(DEFAULT_STRENGTH);

export function fallbackCinematicProfile(movieTitle: string): CinematicFilterProfile {
  return {
    label: movieTitle,
    description: STYLE_LABELS.classic,
    filmStyle: "classic",
    brightness: 0.94,
    contrast: 1.32,
    saturation: 1.28,
    hueRotate: 8,
    shadowTint: { r: 32, g: 52, b: 82 },
    highlightTint: { r: 255, g: 220, b: 175 },
    midtoneTint: { r: 140, g: 120, b: 100 },
    vignette: 0.32,
    bloom: 0.48,
    grain: 0.8,
    matteBlack: 0.14,
    sharpness: 0.05,
    lutStrength: 0.6,
    dominantColors: ["#203452", "#ffdcaf"],
  };
}
