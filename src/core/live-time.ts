import type { AdSessionRecord, GuardPolicy, HeartbeatPayload, HeartbeatResult } from "./types";
import { clamp } from "../utils/time";

export function applyHeartbeat(
  session: AdSessionRecord,
  payload: HeartbeatPayload,
  receivedAt: number,
  policy: GuardPolicy
): HeartbeatResult {
  const reasonCodes: string[] = [];
  const next: AdSessionRecord = {
    ...session,
    heartbeat: { ...session.heartbeat },
    positiveSignals: { ...session.positiveSignals },
    reasonCodes: [...session.reasonCodes]
  };

  if (payload.sessionId !== session.sessionId) {
    return reject(next, payload, "session_mismatch", receivedAt);
  }

  if (!Number.isInteger(payload.sequence) || payload.sequence <= session.heartbeat.lastSequence) {
    return reject(next, payload, "sequence_replay", receivedAt);
  }

  const previousReceivedAt = session.heartbeat.lastReceivedAt ?? session.startedAt;
  const serverElapsedMs = Math.max(0, receivedAt - previousReceivedAt);
  const hardMaxCreditMs = Math.max(0, policy.heartbeatMaxCreditMs);
  const wallElapsedSinceStartMs = Math.max(0, receivedAt - session.startedAt);

  const claimedWallDeltaMs = claimDelta(payload.wallTimeMs, session.heartbeat.wallTimeMs);
  const claimedVisibleDeltaMs = claimDelta(payload.visibleDurationMs, session.heartbeat.visibleTimeMs);
  const claimedEngagementDeltaMs = claimDelta(payload.engagementDurationMs, session.heartbeat.engagementTimeMs);

  if (claimedWallDeltaMs > serverElapsedMs + hardMaxCreditMs) {
    reasonCodes.push("client_wall_time_capped");
  }
  if (claimedVisibleDeltaMs > hardMaxCreditMs) {
    reasonCodes.push("client_visible_time_capped");
  }
  if (claimedEngagementDeltaMs > hardMaxCreditMs) {
    reasonCodes.push("client_engagement_time_capped");
  }

  const visibleClaimCap = payload.visibleDurationMs === undefined ? hardMaxCreditMs : claimedVisibleDeltaMs;
  const visibleCreditMs = payload.visible
    ? clamp(Math.min(serverElapsedMs, visibleClaimCap), 0, hardMaxCreditMs)
    : 0;

  const engagementCreditMs = clamp(
    Math.min(visibleCreditMs, payload.engagementDurationMs === undefined ? visibleCreditMs : claimedEngagementDeltaMs),
    0,
    hardMaxCreditMs
  );

  if (!payload.visible) {
    reasonCodes.push("document_not_visible");
  }
  if (visibleCreditMs < claimedVisibleDeltaMs) {
    reasonCodes.push("visible_credit_limited");
  }

  next.heartbeat.lastSequence = payload.sequence;
  next.heartbeat.lastReceivedAt = receivedAt;
  next.heartbeat.acceptedHeartbeatCount += 1;
  next.heartbeat.wallTimeMs = Math.max(next.heartbeat.wallTimeMs, Math.min(payload.wallTimeMs ?? 0, wallElapsedSinceStartMs));
  next.heartbeat.visibleTimeMs += visibleCreditMs;
  next.heartbeat.engagementTimeMs += engagementCreditMs;
  next.heartbeat.credibleLiveTimeMs += visibleCreditMs;
  next.lastSeenAt = receivedAt;

  if (payload.strongEngagement || (payload.eventCounts?.input ?? 0) > 0) {
    next.positiveSignals.strongEngagement = true;
  }

  next.reasonCodes = mergeReasonCodes(next.reasonCodes, reasonCodes);

  return {
    session: next,
    accepted: true,
    creditedMs: visibleCreditMs,
    credibleLiveTimeMs: next.heartbeat.credibleLiveTimeMs,
    sequence: payload.sequence,
    reasonCodes
  };
}

function reject(
  session: AdSessionRecord,
  payload: HeartbeatPayload,
  reason: string,
  receivedAt: number
): HeartbeatResult {
  const next: AdSessionRecord = {
    ...session,
    lastSeenAt: receivedAt,
    heartbeat: {
      ...session.heartbeat,
      rejectedHeartbeatCount: session.heartbeat.rejectedHeartbeatCount + 1
    },
    reasonCodes: mergeReasonCodes(session.reasonCodes, [reason])
  };

  return {
    session: next,
    accepted: false,
    creditedMs: 0,
    credibleLiveTimeMs: next.heartbeat.credibleLiveTimeMs,
    sequence: payload.sequence,
    reasonCodes: [reason]
  };
}

function claimDelta(claimedTotal: number | undefined, previousAcceptedTotal: number): number {
  if (claimedTotal === undefined) {
    return 0;
  }
  return Math.max(0, claimedTotal - previousAcceptedTotal);
}

export function mergeReasonCodes(existing: string[], incoming: string[]): string[] {
  const set = new Set(existing);
  for (const code of incoming) {
    set.add(code);
  }
  return [...set];
}
