import type { GuardPolicy } from "./types";

export const defaultWarningMessage =
  "반복적인 광고 접속이 감지되었습니다. 이미 방문하신 고객이라면 즐겨찾기 또는 업체명 검색으로 접속해 주세요.";

export const defaultPolicy: GuardPolicy = {
  liveTimeThresholdMs: 180_000,
  liveTimeThresholdJitterMs: 30_000,
  stackTtlMs: 2 * 60 * 60 * 1000,
  stackTtlJitterMs: 60 * 60 * 1000,
  heartbeatIntervalMinMs: 8_000,
  heartbeatIntervalMaxMs: 17_000,
  heartbeatMaxCreditMs: 17_000,
  sessionTimeoutMs: 30 * 60 * 1000,
  warningThreshold: 3,
  strongEngagementCancelsStack: true,
  normalOverrideCancelsStack: true
};

export function mergePolicy(policy?: Partial<GuardPolicy>): GuardPolicy {
  return {
    ...defaultPolicy,
    ...policy
  };
}
