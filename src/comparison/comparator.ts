import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

export interface ComparisonOptions {
  pixelThreshold: number; // 0-1, per-pixel color distance tolerance
  diffThreshold: number;  // 0-1, fraction of total pixels to trigger alert
}

export interface ComparisonResult {
  diffPixelCount: number;
  totalPixels: number;
  diffPercentage: number;  // 0-100
  diffImageBuffer: Buffer;
  hasIssue: boolean;
  issueType: string | null;
  dimensionsDiffer: boolean;
}

function decodePng(buffer: Buffer): PNG {
  return PNG.sync.read(buffer);
}

function normalizeDimensions(img1: PNG, img2: PNG): { img1: PNG; img2: PNG; width: number; height: number } {
  const width = Math.max(img1.width, img2.width);
  const height = Math.max(img1.height, img2.height);

  if (img1.width === width && img1.height === height &&
      img2.width === width && img2.height === height) {
    return { img1, img2, width, height };
  }

  // Pad smaller images with white pixels
  const padImage = (src: PNG, targetWidth: number, targetHeight: number): PNG => {
    if (src.width === targetWidth && src.height === targetHeight) return src;

    const padded = new PNG({ width: targetWidth, height: targetHeight, fill: true });
    // Fill with white
    for (let i = 0; i < padded.data.length; i += 4) {
      padded.data[i] = 255;     // R
      padded.data[i + 1] = 255; // G
      padded.data[i + 2] = 255; // B
      padded.data[i + 3] = 255; // A
    }
    // Copy source image data
    for (let y = 0; y < src.height; y++) {
      for (let x = 0; x < src.width; x++) {
        const srcIdx = (y * src.width + x) * 4;
        const dstIdx = (y * targetWidth + x) * 4;
        padded.data[dstIdx] = src.data[srcIdx];
        padded.data[dstIdx + 1] = src.data[srcIdx + 1];
        padded.data[dstIdx + 2] = src.data[srcIdx + 2];
        padded.data[dstIdx + 3] = src.data[srcIdx + 3];
      }
    }
    return padded;
  };

  return {
    img1: padImage(img1, width, height),
    img2: padImage(img2, width, height),
    width,
    height,
  };
}

function classifyIssue(diffPercentage: number, dimensionsDiffer: boolean, _diffData: Uint8Array, _width: number, _height: number): string | null {
  if (dimensionsDiffer) {
    if (diffPercentage > 20) return 'layout_shift';
    return 'page_size_change';
  }
  if (diffPercentage > 15) return 'layout_shift';
  if (diffPercentage > 5) return 'visual_change';
  if (diffPercentage > 1) return 'text_change';
  return 'visual_change';
}

export function compareScreenshots(
  currentBuffer: Buffer,
  baselineBuffer: Buffer,
  options: ComparisonOptions,
): ComparisonResult {
  const currentPng = decodePng(currentBuffer);
  const baselinePng = decodePng(baselineBuffer);

  const dimensionsDiffer = currentPng.width !== baselinePng.width || currentPng.height !== baselinePng.height;

  const { img1: normalizedBaseline, img2: normalizedCurrent, width, height } =
    normalizeDimensions(baselinePng, currentPng);

  const totalPixels = width * height;
  const diffPng = new PNG({ width, height });

  const diffPixelCount = pixelmatch(
    normalizedBaseline.data,
    normalizedCurrent.data,
    diffPng.data,
    width,
    height,
    {
      threshold: options.pixelThreshold,
      includeAA: false,
      alpha: 0.1,
      diffColor: [255, 0, 0],
      diffColorAlt: [0, 255, 0],
    },
  );

  // Ignore sub-pixel rendering noise (< 50 pixels is essentially identical)
  const effectiveDiffCount = diffPixelCount < 50 ? 0 : diffPixelCount;
  const diffPercentage = (effectiveDiffCount / totalPixels) * 100;
  const hasIssue = diffPercentage > (options.diffThreshold * 100);

  const issueType = hasIssue
    ? classifyIssue(diffPercentage, dimensionsDiffer, diffPng.data, width, height)
    : null;

  const diffImageBuffer = PNG.sync.write(diffPng);

  return {
    diffPixelCount: effectiveDiffCount,
    totalPixels,
    diffPercentage,
    diffImageBuffer,
    hasIssue,
    issueType,
    dimensionsDiffer,
  };
}
