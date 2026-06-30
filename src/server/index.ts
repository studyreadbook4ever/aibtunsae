import { defaultPolicy } from "../core/config";
import { evaluateSessionDecision, createWarningCandidate } from "../core/decision";
import { generateRefundEvidence as buildRefundEvidence, exportAdExclusionCandidates as buildAdExclusionCandidates } from "../core/evidence";
import { createFingerprintGroup as buildFingerprintGroup } from "../core/fingerprint";
import { addStableJitter, boundedStableInterval } from "../core/jitter";
import { applyHeartbeat } from "../core/live-time";
import type {
  AdExclusionCandidate,
  AdSessionRecord,
  Clock,
  EvidenceRecord,
  ExportCandidatesOptions,
  FinalizeSessionInput,
  FingerprintGroup,
  FingerprintSource,
  GuardPolicy,
  HeartbeatPayload,
  HeartbeatResult,
  HmacSigner,
  RefundEvidenceOutput,
  SessionDecision,
  StartAdSessionInput,
  StartAdSessionResult,
  WarningCandidate
} from "../core/types";
import { mergePolicy } from "../core/config";
import { MemoryStorageAdapter } from "../storage/memory";
import type { AdFraudStorageAdapter } from "../storage/adapter";
import { randomId } from "../utils/crypto";
import { systemClock } from "../utils/time";

export interface CreateServerGuardConfig {
  secret: string;
  storage?: AdFraudStorageAdapter;
  policy?: Partial<GuardPolicy>;
  clock?: Clock;
  signer?: HmacSigner;
}

export interface ShouldShowWarningInput {
  fingerprintSource?: FingerprintSource;
  fingerprintGroupKey?: string;
}

export interface ServerGuard {
  readonly policy: GuardPolicy;
  readonly storage: AdFraudStorageAdapter;
  createFingerprintGroup(source: FingerprintSource): Promise<FingerprintGroup>;
  startAdSession(input: StartAdSessionInput): Promise<StartAdSessionResult>;
  receiveHeartbeat(payload: HeartbeatPayload): Promise<HeartbeatResult>;
  finalizeSession(input: FinalizeSessionInput): Promise<{ session: AdSessionRecord; decision: SessionDecision; evidence: EvidenceRecord }>;
  evaluateSession(sessionId: string): Promise<SessionDecision>;
  shouldShowWarning(input: ShouldShowWarningInput): Promise<WarningCandidate | null>;
  generateRefundEvidence(): Promise<RefundEvidenceOutput>;
  exportAdExclusionCandidates(options?: ExportCandidatesOptions): Promise<AdExclusionCandidate[]>;
}

export function createServerGuard(config: CreateServerGuardConfig): ServerGuard {
  const policy = mergePolicy(config.policy);
  const storage = config.storage ?? new MemoryStorageAdapter();
  const clock = config.clock ?? systemClock;

  async function createFingerprintGroup(source: FingerprintSource): Promise<FingerprintGroup> {
    return buildFingerprintGroup(source, {
      secret: config.secret,
      ...(config.signer ? { signer: config.signer } : {})
    });
  }

  async function startAdSession(input: StartAdSessionInput): Promise<StartAdSessionResult> {
    const now = input.now ?? clock.now();
    await storage.clearExpired(now);

    const group = await createFingerprintGroup(input.fingerprintSource);
    const sessionId = input.sessionId ?? randomId("ads");
    const jitterSeed = [group.fingerprintGroupKey, sessionId, input.attribution?.campaignKey ?? input.attribution?.campaign ?? ""].join("|");
    const heartbeatIntervalMs = boundedStableInterval(
      `${jitterSeed}:heartbeat`,
      policy.heartbeatIntervalMinMs,
      policy.heartbeatIntervalMaxMs
    );

    const session: AdSessionRecord = {
      sessionId,
      fingerprintGroupKey: group.fingerprintGroupKey,
      fingerprintSummary: group.summary,
      attribution: input.attribution ?? {},
      isAdTraffic: input.isAdTraffic ?? inferAdTraffic(input.attribution),
      startedAt: now,
      lastSeenAt: now,
      heartbeat: {
        lastSequence: 0,
        lastReceivedAt: null,
        acceptedHeartbeatCount: 0,
        rejectedHeartbeatCount: 0,
        wallTimeMs: 0,
        visibleTimeMs: 0,
        engagementTimeMs: 0,
        credibleLiveTimeMs: 0
      },
      policySnapshot: {
        liveTimeThresholdMs: addStableJitter(policy.liveTimeThresholdMs, policy.liveTimeThresholdJitterMs, `${jitterSeed}:live`),
        stackTtlMs: addStableJitter(policy.stackTtlMs, policy.stackTtlJitterMs, `${jitterSeed}:ttl`),
        heartbeatIntervalMs,
        jitterSeed,
        policy
      },
      positiveSignals: {},
      reasonCodes: []
    };

    await storage.setSession(session);
    const warningCandidate = await shouldShowWarning({ fingerprintGroupKey: group.fingerprintGroupKey });

    return {
      session,
      clientToken: sessionId,
      heartbeatIntervalMs,
      warningCandidate
    };
  }

  async function receiveHeartbeat(payload: HeartbeatPayload): Promise<HeartbeatResult> {
    const session = await requireSession(payload.sessionId);
    const now = clock.now();
    const result = applyHeartbeat(session, payload, now, policy);
    await storage.setSession(result.session);
    return result;
  }

  async function finalizeSession(
    input: FinalizeSessionInput
  ): Promise<{ session: AdSessionRecord; decision: SessionDecision; evidence: EvidenceRecord }> {
    const now = input.now ?? clock.now();
    await storage.clearExpired(now);

    const current = await requireSession(input.sessionId);
    const session: AdSessionRecord = {
      ...current,
      finalizedAt: now,
      lastSeenAt: now,
      positiveSignals: {
        ...current.positiveSignals,
        ...input.positiveSignals
      },
      reasonCodes: [...current.reasonCodes]
    };

    if (input.override) {
      session.override = input.override;
    }

    const existingStack = await storage.getStack(session.fingerprintGroupKey);
    if (existingStack && existingStack.expiresAt <= now) {
      await storage.deleteStack(existingStack.fingerprintGroupKey);
    }

    const { decision, stack } = evaluateSessionDecision({
      session,
      existingStack: existingStack && existingStack.expiresAt > now ? existingStack : null,
      now,
      policy
    });

    if (stack) {
      await storage.setStack(stack);
    }

    const evidence = createEvidenceRecord(session, decision, input.operatorNote, now);
    await storage.setSession(session);
    await storage.addEvidence(evidence);

    return { session, decision, evidence };
  }

  async function evaluateSession(sessionId: string): Promise<SessionDecision> {
    const session = await requireSession(sessionId);
    const now = clock.now();
    const stack = await storage.getStack(session.fingerprintGroupKey);
    return evaluateSessionDecision({
      session,
      existingStack: stack && stack.expiresAt > now ? stack : null,
      now,
      policy
    }).decision;
  }

  async function shouldShowWarning(input: ShouldShowWarningInput): Promise<WarningCandidate | null> {
    const now = clock.now();
    const fingerprintGroupKey = input.fingerprintGroupKey ?? (await groupKeyFromSource(input.fingerprintSource));
    if (!fingerprintGroupKey) {
      return null;
    }

    const stack = await storage.getStack(fingerprintGroupKey);
    if (!stack || stack.expiresAt <= now || stack.count < policy.warningThreshold) {
      return null;
    }

    return createWarningCandidate(stack, policy.warningThreshold);
  }

  async function generateRefundEvidence(): Promise<RefundEvidenceOutput> {
    return buildRefundEvidence(await storage.listEvidence(), clock.now());
  }

  async function exportAdExclusionCandidates(options: ExportCandidatesOptions = {}): Promise<AdExclusionCandidate[]> {
    const now = options.now ?? clock.now();
    await storage.clearExpired(now);
    return buildAdExclusionCandidates(await storage.listStacks(), {
      ...options,
      now
    });
  }

  async function requireSession(sessionId: string): Promise<AdSessionRecord> {
    const session = await storage.getSession(sessionId);
    if (!session) {
      throw new Error(`Aibtunsae session not found: ${sessionId}`);
    }
    return session;
  }

  async function groupKeyFromSource(source: FingerprintSource | undefined): Promise<string | null> {
    if (!source) {
      return null;
    }
    return (await createFingerprintGroup(source)).fingerprintGroupKey;
  }

  return {
    policy,
    storage,
    createFingerprintGroup,
    startAdSession,
    receiveHeartbeat,
    finalizeSession,
    evaluateSession,
    shouldShowWarning,
    generateRefundEvidence,
    exportAdExclusionCandidates
  };
}

export const createAdFraudGuard = createServerGuard;

export function startAdSession(guard: ServerGuard, input: StartAdSessionInput): Promise<StartAdSessionResult> {
  return guard.startAdSession(input);
}

export function receiveHeartbeat(guard: ServerGuard, payload: HeartbeatPayload): Promise<HeartbeatResult> {
  return guard.receiveHeartbeat(payload);
}

export function finalizeSession(
  guard: ServerGuard,
  input: FinalizeSessionInput
): Promise<{ session: AdSessionRecord; decision: SessionDecision; evidence: EvidenceRecord }> {
  return guard.finalizeSession(input);
}

export function evaluateSession(guard: ServerGuard, sessionId: string): Promise<SessionDecision> {
  return guard.evaluateSession(sessionId);
}

export function shouldShowWarning(guard: ServerGuard, input: ShouldShowWarningInput): Promise<WarningCandidate | null> {
  return guard.shouldShowWarning(input);
}

export function generateRefundEvidence(guard: ServerGuard): Promise<RefundEvidenceOutput> {
  return guard.generateRefundEvidence();
}

export function exportAdExclusionCandidates(
  guard: ServerGuard,
  options?: ExportCandidatesOptions
): Promise<AdExclusionCandidate[]> {
  return guard.exportAdExclusionCandidates(options);
}

export { defaultPolicy };
export type { AdFraudStorageAdapter };

function inferAdTraffic(attribution: StartAdSessionInput["attribution"]): boolean {
  if (!attribution) {
    return false;
  }

  const markers = [
    attribution.source,
    attribution.medium,
    attribution.campaign,
    attribution.campaignKey,
    attribution.referrer,
    attribution.keyword
  ]
    .filter((value): value is string => Boolean(value))
    .join(" ")
    .toLowerCase();

  return /\b(cpc|ppc|paid|adwords|google_ads|gclid|fbclid|utm_campaign|naver|kakao)\b/.test(markers);
}

function createEvidenceRecord(
  session: AdSessionRecord,
  decision: SessionDecision,
  operatorNote: string | undefined,
  now: number
): EvidenceRecord {
  const evidence: EvidenceRecord = {
    evidenceId: randomId("evd"),
    createdAt: now,
    period: {
      firstSeenAt: session.startedAt,
      lastSeenAt: now
    },
    attribution: session.attribution,
    fingerprintGroupKey: session.fingerprintGroupKey,
    fingerprintSummary: session.fingerprintSummary,
    sessions: [
      {
        sessionId: session.sessionId,
        startedAt: session.startedAt,
        finalizedAt: session.finalizedAt ?? now,
        credibleLiveTimeMs: session.heartbeat.credibleLiveTimeMs,
        wallTimeMs: session.heartbeat.wallTimeMs,
        visibleTimeMs: session.heartbeat.visibleTimeMs,
        engagementTimeMs: session.heartbeat.engagementTimeMs,
        stackCountAfterDecision: decision.stackCount,
        warningShown: Boolean(decision.warningCandidate),
        reasonCodes: decision.reasonCodes
      }
    ],
    warningCandidate: decision.warningCandidate,
    suspicionReasonCodes: decision.reasonCodes,
    minimizationPolicy:
      "Aibtunsae stores a short-lived HMAC fingerprint group and coarse network/browser/device summaries for review. Raw IP addresses are not stored by default."
  };

  if (operatorNote) {
    evidence.operatorNote = operatorNote;
  }

  return evidence;
}
