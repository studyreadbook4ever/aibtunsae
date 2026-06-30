import { clamp } from "../utils/time";

export function stableHash32(seed: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function stableRatio(seed: string): number {
  return stableHash32(seed) / 0xffffffff;
}

export function stableJitterMs(seed: string, minMs: number, maxMs: number): number {
  if (maxMs <= minMs) {
    return minMs;
  }

  const ratio = stableRatio(seed);
  return Math.floor(minMs + ratio * (maxMs - minMs));
}

export function addStableJitter(baseMs: number, maxJitterMs: number, seed: string): number {
  if (maxJitterMs <= 0) {
    return baseMs;
  }
  return baseMs + stableJitterMs(seed, 0, maxJitterMs);
}

export function boundedStableInterval(seed: string, minMs: number, maxMs: number): number {
  const safeMin = Math.max(1, minMs);
  const safeMax = Math.max(safeMin, maxMs);
  return clamp(stableJitterMs(seed, safeMin, safeMax), safeMin, safeMax);
}
