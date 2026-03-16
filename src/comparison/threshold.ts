import type { ComparisonResult } from './comparator.js';

export interface ThresholdConfig {
  diffThreshold: number;  // 0-1 fraction
}

export function evaluateThreshold(result: ComparisonResult, config: ThresholdConfig): {
  exceeds: boolean;
  severity: 'none' | 'minor' | 'major' | 'critical';
} {
  const thresholdPercent = config.diffThreshold * 100;
  const diff = result.diffPercentage;

  if (diff <= thresholdPercent) {
    return { exceeds: false, severity: 'none' };
  }

  // Classify severity based on how much the diff exceeds the threshold
  if (diff > thresholdPercent * 10) {
    return { exceeds: true, severity: 'critical' };
  }
  if (diff > thresholdPercent * 5) {
    return { exceeds: true, severity: 'major' };
  }
  return { exceeds: true, severity: 'minor' };
}
