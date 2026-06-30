import type { Clock } from "../core/types";

export const systemClock: Clock = {
  now: () => Date.now()
};

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function isExpired(expiresAt: number, now: number): boolean {
  return expiresAt <= now;
}
