import { describe, expect, it } from "vitest";
import {
  MemoryStorageAdapter,
  createFingerprintGroup,
  createServerGuard,
  exportAdExclusionCandidatesFromStacks,
  stableJitterMs
} from "../src/index";
import type { Clock, FingerprintSource, GuardPolicy } from "../src/index";

const baseFingerprint: FingerprintSource = {
  ipAddress: "203.0.113.10",
  asn: "AS64500",
  region: { country: "KR", region: "Seoul" },
  browserFamily: "Chrome",
  deviceFamily: "Desktop"
};

const noJitterPolicy: Partial<GuardPolicy> = {
  liveTimeThresholdJitterMs: 0,
  stackTtlJitterMs: 0,
  heartbeatMaxCreditMs: 60_000,
  heartbeatIntervalMinMs: 10_000,
  heartbeatIntervalMaxMs: 10_000
};

describe("aibtunsae core requirements", () => {
  it("creates the same HMAC group key for the same fingerprint source", async () => {
    const first = await createFingerprintGroup(baseFingerprint, { secret: "secret-a" });
    const second = await createFingerprintGroup(baseFingerprint, { secret: "secret-a" });

    expect(first.fingerprintGroupKey).toBe(second.fingerprintGroupKey);
  });

  it("changes the HMAC group key when the server secret changes", async () => {
    const first = await createFingerprintGroup(baseFingerprint, { secret: "secret-a" });
    const second = await createFingerprintGroup(baseFingerprint, { secret: "secret-b" });

    expect(first.fingerprintGroupKey).not.toBe(second.fingerprintGroupKey);
  });

  it("groups by IP range instead of one exact IP address", async () => {
    const first = await createFingerprintGroup({ ...baseFingerprint, ipAddress: "203.0.113.10" }, { secret: "secret-a" });
    const second = await createFingerprintGroup({ ...baseFingerprint, ipAddress: "203.0.113.99" }, { secret: "secret-a" });

    expect(first.summary.ipRange).toBe("203.0.113.0/24");
    expect(first.fingerprintGroupKey).toBe(second.fingerprintGroupKey);
  });

  it("returns stable jitter for the same seed", () => {
    expect(stableJitterMs("same-seed", 0, 30_000)).toBe(stableJitterMs("same-seed", 0, 30_000));
  });

  it("does not credit more credible live time than the heartbeat packet cap", async () => {
    const env = createTestGuard();
    const started = await env.guard.startAdSession({
      fingerprintSource: baseFingerprint,
      attribution: { source: "google", medium: "cpc" },
      isAdTraffic: true
    });

    env.now = 100_000;
    const result = await env.guard.receiveHeartbeat({
      sessionId: started.session.sessionId,
      sequence: 1,
      visible: true,
      wallTimeMs: 100_000,
      visibleDurationMs: 100_000,
      engagementDurationMs: 100_000
    });

    expect(result.creditedMs).toBe(60_000);
    expect(result.reasonCodes).toContain("client_visible_time_capped");
  });

  it("does not increment stack when credible live time reaches 180 seconds", async () => {
    const env = createTestGuard();
    const started = await env.guard.startAdSession({
      fingerprintSource: baseFingerprint,
      attribution: { source: "google", medium: "cpc" },
      isAdTraffic: true
    });

    for (let sequence = 1; sequence <= 3; sequence += 1) {
      env.now = sequence * 60_000;
      await env.guard.receiveHeartbeat({
        sessionId: started.session.sessionId,
        sequence,
        visible: true,
        wallTimeMs: env.now,
        visibleDurationMs: env.now,
        engagementDurationMs: 0
      });
    }

    const { decision } = await env.guard.finalizeSession({ sessionId: started.session.sessionId });
    expect(decision.credibleLiveTimeMs).toBe(180_000);
    expect(decision.stackIncremented).toBe(false);
    expect(decision.reasonCodes).toContain("credible_live_time_met");
  });

  it("increments stack for short ad sessions", async () => {
    const env = createTestGuard();
    const result = await shortFinalize(env);

    expect(result.decision.stackIncremented).toBe(true);
    expect(result.decision.stackCount).toBe(1);
    expect(result.decision.reasonCodes).toContain("short_ad_session");
  });

  it("returns a warning candidate after three short sessions in the TTL window", async () => {
    const env = createTestGuard();
    let last = await shortFinalize(env);
    last = await shortFinalize(env);
    last = await shortFinalize(env);

    expect(last.decision.stackCount).toBe(3);
    expect(last.decision.warningCandidate?.stackCount).toBe(3);
  });

  it("invalidates the stack after TTL expiry", async () => {
    const env = createTestGuard({ stackTtlMs: 1_000 });
    await shortFinalize(env);

    env.now = 2_000;
    const second = await shortFinalize(env);

    expect(second.decision.stackCount).toBe(1);
  });

  it("lets conversion or strong engagement prevent stack increment", async () => {
    const env = createTestGuard();
    const started = await env.guard.startAdSession({
      fingerprintSource: baseFingerprint,
      attribution: { source: "google", medium: "cpc" },
      isAdTraffic: true
    });

    const { decision } = await env.guard.finalizeSession({
      sessionId: started.session.sessionId,
      positiveSignals: { conversion: true }
    });

    expect(decision.stackIncremented).toBe(false);
    expect(decision.positiveOverrideApplied).toBe(true);
  });

  it("generates refund evidence with semantic review fields", async () => {
    const env = createTestGuard();
    const { evidence } = await shortFinalize(env);
    const refund = await env.guard.generateRefundEvidence();

    expect(evidence.fingerprintGroupKey).toMatch(/^fpg_/);
    expect(evidence.fingerprintSummary.ipRange).toBe("203.0.113.0/24");
    expect(refund.markdown).toContain("IP range");
    expect(refund.records[0]?.sessions[0]?.reasonCodes).toContain("short_ad_session");
  });

  it("exports ad exclusion candidates with IP range, ISP/ASN, region, and reason", async () => {
    const env = createTestGuard();
    await shortFinalize(env);
    await shortFinalize(env);
    await shortFinalize(env);

    const candidates = await env.guard.exportAdExclusionCandidates();

    expect(candidates[0]).toMatchObject({
      ipRange: "203.0.113.0/24",
      ispOrAsn: "as64500",
      region: "kr/seoul",
      reason: "short_ad_session"
    });
    expect(candidates[0]?.cautionNote).toContain("Do not call ad platform");
  });

  it("rejects replayed heartbeat sequences and caps abnormal active time", async () => {
    const env = createTestGuard({ heartbeatMaxCreditMs: 10_000 });
    const started = await env.guard.startAdSession({
      fingerprintSource: baseFingerprint,
      attribution: { source: "google", medium: "cpc" },
      isAdTraffic: true
    });

    env.now = 10_000;
    await env.guard.receiveHeartbeat({
      sessionId: started.session.sessionId,
      sequence: 1,
      visible: true,
      wallTimeMs: 10_000,
      visibleDurationMs: 10_000
    });

    env.now = 20_000;
    const replay = await env.guard.receiveHeartbeat({
      sessionId: started.session.sessionId,
      sequence: 1,
      visible: true,
      wallTimeMs: 999_999,
      visibleDurationMs: 999_999
    });

    env.now = 30_000;
    const capped = await env.guard.receiveHeartbeat({
      sessionId: started.session.sessionId,
      sequence: 2,
      visible: true,
      wallTimeMs: 999_999,
      visibleDurationMs: 999_999
    });

    expect(replay.accepted).toBe(false);
    expect(replay.reasonCodes).toContain("sequence_replay");
    expect(capped.creditedMs).toBe(10_000);
    expect(capped.reasonCodes).toContain("client_visible_time_capped");
  });
});

it("core ad exclusion export can operate from stack records directly", () => {
  const candidates = exportAdExclusionCandidatesFromStacks(
    [
      {
        fingerprintGroupKey: "fpg_1",
        count: 3,
        firstSeenAt: 0,
        lastSeenAt: 10,
        expiresAt: 100,
        sessionIds: ["a", "b", "c"],
        reasons: ["short_ad_session"],
        fingerprintSummary: {
          ipRange: "203.0.113.0/24",
          asnOrIsp: "as64500",
          region: "kr/seoul",
          browserFamily: "chrome",
          deviceFamily: "desktop"
        },
        attributionSummary: { campaign: "spring", source: "google" }
      }
    ],
    { now: 50 }
  );

  expect(candidates).toHaveLength(1);
  expect(candidates[0]?.campaign).toBe("spring");
});

function createTestGuard(policy: Partial<GuardPolicy> = {}) {
  let now = 0;
  const clock: Clock = {
    now: () => now
  };
  const storage = new MemoryStorageAdapter();
  const guard = createServerGuard({
    secret: "test-secret",
    storage,
    clock,
    policy: {
      ...noJitterPolicy,
      ...policy
    }
  });

  return {
    guard,
    storage,
    get now() {
      return now;
    },
    set now(value: number) {
      now = value;
    }
  };
}

async function shortFinalize(env: ReturnType<typeof createTestGuard>) {
  const started = await env.guard.startAdSession({
    fingerprintSource: baseFingerprint,
    attribution: { source: "google", medium: "cpc", campaign: "spring-sale" },
    isAdTraffic: true
  });
  env.now += 100;
  return env.guard.finalizeSession({ sessionId: started.session.sessionId });
}
