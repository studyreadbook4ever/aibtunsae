export type UnixTimeMs = number;

export interface Clock {
  now(): UnixTimeMs;
}

export interface RegionSource {
  country?: string;
  region?: string;
  city?: string;
}

export interface FingerprintSource {
  ipAddress?: string;
  ipRange?: string;
  asn?: string;
  isp?: string;
  region?: RegionSource | string;
  browserFamily?: string;
  deviceFamily?: string;
  userAgent?: string;
  campaignKey?: string;
}

export interface FingerprintSummary {
  ipRange: string;
  asnOrIsp: string;
  region: string;
  browserFamily: string;
  deviceFamily: string;
}

export interface FingerprintGroup {
  fingerprintGroupKey: string;
  summary: FingerprintSummary;
  material: string;
}

export interface AdAttribution {
  source?: string;
  medium?: string;
  campaign?: string;
  campaignKey?: string;
  keyword?: string;
  referrer?: string;
  content?: string;
}

export interface GuardPolicy {
  liveTimeThresholdMs: number;
  liveTimeThresholdJitterMs: number;
  stackTtlMs: number;
  stackTtlJitterMs: number;
  heartbeatIntervalMinMs: number;
  heartbeatIntervalMaxMs: number;
  heartbeatMaxCreditMs: number;
  sessionTimeoutMs: number;
  warningThreshold: number;
  strongEngagementCancelsStack: boolean;
  normalOverrideCancelsStack: boolean;
}

export interface PolicySnapshot {
  liveTimeThresholdMs: number;
  stackTtlMs: number;
  heartbeatIntervalMs: number;
  jitterSeed: string;
  policy: GuardPolicy;
}

export interface PositiveSignals {
  conversion?: boolean;
  lead?: boolean;
  purchase?: boolean;
  formSubmit?: boolean;
  strongEngagement?: boolean;
}

export interface SessionOverride {
  normal?: boolean;
  reason?: string;
}

export interface HeartbeatState {
  lastSequence: number;
  lastReceivedAt: UnixTimeMs | null;
  acceptedHeartbeatCount: number;
  rejectedHeartbeatCount: number;
  wallTimeMs: number;
  visibleTimeMs: number;
  engagementTimeMs: number;
  credibleLiveTimeMs: number;
}

export interface AdSessionRecord {
  sessionId: string;
  fingerprintGroupKey: string;
  fingerprintSummary: FingerprintSummary;
  attribution: AdAttribution;
  isAdTraffic: boolean;
  startedAt: UnixTimeMs;
  lastSeenAt: UnixTimeMs;
  finalizedAt?: UnixTimeMs;
  heartbeat: HeartbeatState;
  policySnapshot: PolicySnapshot;
  positiveSignals: PositiveSignals;
  override?: SessionOverride;
  reasonCodes: string[];
}

export interface StartAdSessionInput {
  fingerprintSource: FingerprintSource;
  attribution?: AdAttribution;
  isAdTraffic?: boolean;
  sessionId?: string;
  now?: UnixTimeMs;
}

export interface StartAdSessionResult {
  session: AdSessionRecord;
  clientToken: string;
  heartbeatIntervalMs: number;
  warningCandidate: WarningCandidate | null;
}

export interface HeartbeatPayload {
  sessionId: string;
  sequence: number;
  sentAt?: UnixTimeMs;
  visible: boolean;
  wallTimeMs?: number;
  visibleDurationMs?: number;
  engagementDurationMs?: number;
  eventCounts?: Partial<Record<"scroll" | "click" | "touch" | "key" | "input", number>>;
  strongEngagement?: boolean;
  pageHidden?: boolean;
}

export interface HeartbeatResult {
  session: AdSessionRecord;
  accepted: boolean;
  creditedMs: number;
  credibleLiveTimeMs: number;
  sequence: number;
  reasonCodes: string[];
}

export interface FinalizeSessionInput {
  sessionId: string;
  positiveSignals?: PositiveSignals;
  override?: SessionOverride;
  operatorNote?: string;
  now?: UnixTimeMs;
}

export interface SessionDecision {
  sessionId: string;
  fingerprintGroupKey: string;
  isAdTraffic: boolean;
  credibleLiveTimeMs: number;
  liveTimeThresholdMs: number;
  stackIncremented: boolean;
  stackCount: number;
  warningCandidate: WarningCandidate | null;
  positiveOverrideApplied: boolean;
  normalOverrideApplied: boolean;
  reasonCodes: string[];
}

export interface StackRecord {
  fingerprintGroupKey: string;
  count: number;
  firstSeenAt: UnixTimeMs;
  lastSeenAt: UnixTimeMs;
  expiresAt: UnixTimeMs;
  sessionIds: string[];
  reasons: string[];
  fingerprintSummary: FingerprintSummary;
  attributionSummary: AdAttribution;
}

export interface WarningCandidate {
  fingerprintGroupKey: string;
  stackCount: number;
  threshold: number;
  firstSeenAt: UnixTimeMs;
  lastSeenAt: UnixTimeMs;
  expiresAt: UnixTimeMs;
  message: string;
  reasonCodes: string[];
}

export interface EvidenceSessionTimelineItem {
  sessionId: string;
  startedAt: UnixTimeMs;
  finalizedAt?: UnixTimeMs;
  credibleLiveTimeMs: number;
  wallTimeMs: number;
  visibleTimeMs: number;
  engagementTimeMs: number;
  stackCountAfterDecision: number;
  warningShown: boolean;
  reasonCodes: string[];
}

export interface EvidenceRecord {
  evidenceId: string;
  createdAt: UnixTimeMs;
  period: {
    firstSeenAt: UnixTimeMs;
    lastSeenAt: UnixTimeMs;
  };
  attribution: AdAttribution;
  fingerprintGroupKey: string;
  fingerprintSummary: FingerprintSummary;
  sessions: EvidenceSessionTimelineItem[];
  warningCandidate: WarningCandidate | null;
  suspicionReasonCodes: string[];
  operatorNote?: string;
  minimizationPolicy: string;
}

export interface RefundEvidenceOutput {
  generatedAt: UnixTimeMs;
  records: EvidenceRecord[];
  markdown: string;
}

export interface AdExclusionCandidate {
  fingerprintGroupKey: string;
  ipRange: string;
  ispOrAsn: string;
  region: string;
  reason: string;
  confidence: "low" | "medium" | "high";
  firstSeenAt: UnixTimeMs;
  lastSeenAt: UnixTimeMs;
  sessionCount: number;
  campaign?: string;
  source?: string;
  cautionNote: string;
}

export interface ExportCandidatesOptions {
  minStackCount?: number;
  now?: UnixTimeMs;
}

export type HmacSigner = (secret: string, material: string) => Promise<string>;
