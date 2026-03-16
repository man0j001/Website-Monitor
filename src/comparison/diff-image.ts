import { PNG } from 'pngjs';

/**
 * Creates a clear, annotated diff image that highlights differences.
 *
 * The output shows the CURRENT screenshot with changed areas highlighted:
 * - Unchanged areas are shown at 40% opacity (dimmed) so changes stand out
 * - Changed pixels have a red tint overlay
 * - Bright red bounding boxes are drawn around each contiguous changed region
 * - Small noise regions (< 5 pixels) are ignored
 *
 * This makes it immediately obvious where changes occurred.
 */
export function createAnnotatedDiff(
  baselineBuffer: Buffer,
  currentBuffer: Buffer,
  diffBuffer: Buffer,
): Buffer {
  const current = PNG.sync.read(currentBuffer);
  const baseline = PNG.sync.read(baselineBuffer);
  const diff = PNG.sync.read(diffBuffer);

  const width = diff.width;
  const height = diff.height;
  const output = new PNG({ width, height });

  // Use current screenshot data if dimensions match, otherwise baseline
  const srcData = (current.width === width && current.height === height)
    ? current.data
    : (baseline.width === width && baseline.height === height)
      ? baseline.data
      : diff.data;

  // Build a boolean mask of changed pixels from pixelmatch output
  const changed = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const idx = i * 4;
    const r = diff.data[idx];
    const g = diff.data[idx + 1];
    // pixelmatch marks diffs as red (diffColor) or green (diffColorAlt)
    if ((r > 200 && g < 100) || (g > 200 && r < 100)) {
      changed[i] = 1;
    }
  }

  // Find bounding boxes of contiguous changed regions using flood-fill
  const visited = new Uint8Array(width * height);
  const regions: Array<{ minX: number; minY: number; maxX: number; maxY: number; pixelCount: number }> = [];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (changed[idx] && !visited[idx]) {
        // BFS flood fill with gap tolerance to group nearby changes
        const region = { minX: x, minY: y, maxX: x, maxY: y, pixelCount: 0 };
        const queue: number[] = [idx];
        visited[idx] = 1;

        while (queue.length > 0) {
          const curr = queue.pop()!;
          const cx = curr % width;
          const cy = Math.floor(curr / width);

          region.minX = Math.min(region.minX, cx);
          region.minY = Math.min(region.minY, cy);
          region.maxX = Math.max(region.maxX, cx);
          region.maxY = Math.max(region.maxY, cy);
          region.pixelCount++;

          // Check neighbors with a small gap tolerance (groups nearby changes)
          const gap = 4;
          for (let dy = -gap; dy <= gap; dy++) {
            for (let dx = -gap; dx <= gap; dx++) {
              const nx = cx + dx;
              const ny = cy + dy;
              if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
                const ni = ny * width + nx;
                if (changed[ni] && !visited[ni]) {
                  visited[ni] = 1;
                  queue.push(ni);
                }
              }
            }
          }
        }

        // Only track regions with enough changed pixels (ignore noise)
        if (region.pixelCount >= 5) {
          const pad = 8;
          region.minX = Math.max(0, region.minX - pad);
          region.minY = Math.max(0, region.minY - pad);
          region.maxX = Math.min(width - 1, region.maxX + pad);
          region.maxY = Math.min(height - 1, region.maxY + pad);
          regions.push(region);
        }
      }
    }
  }

  // Render output: dim unchanged areas, red-tint changed areas
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const isChanged = changed[y * width + x];
      const sr = srcData[i] ?? 200;
      const sg = srcData[i + 1] ?? 200;
      const sb = srcData[i + 2] ?? 200;

      if (isChanged) {
        // Changed pixel: blend 50% current + 50% red tint
        output.data[i] = Math.min(255, Math.floor(sr * 0.5 + 255 * 0.5));
        output.data[i + 1] = Math.floor(sg * 0.3);
        output.data[i + 2] = Math.floor(sb * 0.3);
        output.data[i + 3] = 255;
      } else {
        // Unchanged pixel: dim to 40% so changes stand out
        output.data[i] = Math.floor(sr * 0.4);
        output.data[i + 1] = Math.floor(sg * 0.4);
        output.data[i + 2] = Math.floor(sb * 0.4);
        output.data[i + 3] = 255;
      }
    }
  }

  // Draw bright red bounding boxes around each changed region
  for (const region of regions) {
    const thickness = 3;

    for (let t = 0; t < thickness; t++) {
      // Top and bottom borders
      for (let x = region.minX; x <= region.maxX; x++) {
        setPixel(output, width, x, region.minY + t, 255, 30, 30);
        setPixel(output, width, x, region.maxY - t, 255, 30, 30);
      }
      // Left and right borders
      for (let y = region.minY; y <= region.maxY; y++) {
        setPixel(output, width, region.minX + t, y, 255, 30, 30);
        setPixel(output, width, region.maxX - t, y, 255, 30, 30);
      }
    }
  }

  return PNG.sync.write(output);
}

function setPixel(png: PNG, width: number, x: number, y: number, r: number, g: number, b: number): void {
  if (x < 0 || x >= width || y < 0 || y >= png.height) return;
  const i = (y * width + x) * 4;
  png.data[i] = r;
  png.data[i + 1] = g;
  png.data[i + 2] = b;
  png.data[i + 3] = 255;
}
