export {
  createAdFraudGuard,
  createServerGuard,
  startAdSession,
  receiveHeartbeat,
  finalizeSession,
  evaluateSession,
  shouldShowWarning,
  generateRefundEvidence,
  exportAdExclusionCandidates,
  defaultPolicy
} from "./server/index";
export type { CreateServerGuardConfig, ServerGuard, ShouldShowWarningInput } from "./server/index";

export { createClientTracker, createWarningMessage } from "./client/index";
export type { ClientTracker, ClientTrackerOptions, ClientTrackerSnapshot } from "./client/index";

export { MemoryStorageAdapter } from "./storage/memory";
export type { AdFraudStorageAdapter } from "./storage/adapter";

export { createFingerprintGroup, ipToCoarseRange, normalizeFingerprintSource, serializeFingerprintSummary } from "./core/fingerprint";
export { stableHash32, stableJitterMs, boundedStableInterval, addStableJitter } from "./core/jitter";
export { applyHeartbeat } from "./core/live-time";
export { evaluateSessionDecision } from "./core/decision";
export {
  generateRefundEvidence as generateRefundEvidenceFromRecords,
  renderRefundEvidenceMarkdown,
  exportAdExclusionCandidates as exportAdExclusionCandidatesFromStacks
} from "./core/evidence";
export type {
  AdAttribution,
  AdExclusionCandidate,
  AdSessionRecord,
  Clock,
  EvidenceRecord,
  EvidenceSessionTimelineItem,
  ExportCandidatesOptions,
  FingerprintGroup,
  FingerprintSource,
  FingerprintSummary,
  FinalizeSessionInput,
  GuardPolicy,
  HeartbeatPayload,
  HeartbeatResult,
  HmacSigner,
  PolicySnapshot,
  PositiveSignals,
  RefundEvidenceOutput,
  RegionSource,
  SessionDecision,
  SessionOverride,
  StackRecord,
  StartAdSessionInput,
  StartAdSessionResult,
  UnixTimeMs,
  WarningCandidate
} from "./core/types";
