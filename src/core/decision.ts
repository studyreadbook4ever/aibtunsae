import { defaultWarningMessage } from "./config";
import type {
  AdSessionRecord,
  GuardPolicy,
  SessionDecision,
  StackRecord,
  WarningCandidate
} from "./types";
import { mergeReasonCodes } from "./live-time";

export interface DecisionInput {
  session: AdSessionRecord;
  existingStack: StackRecord | null;
  now: number;
  policy: GuardPolicy;
}

export interface DecisionResult {
  decision: SessionDecision;
  stack: StackRecord | null;
}

export function evaluateSessionDecision(input: DecisionInput): DecisionResult {
  const { session, existingStack, now, policy } = input;
  const reasonCodes: string[] = [];
  const positiveOverrideApplied = Boolean(
    policy.strongEngagementCancelsStack &&
      (session.positiveSignals.conversion ||
        session.positiveSignals.lead ||
        session.positiveSignals.purchase ||
        session.positiveSignals.formSubmit ||
        session.positiveSignals.strongEngagement)
  );
  const normalOverrideApplied = Boolean(policy.normalOverrideCancelsStack && session.override?.normal);

  let shouldIncrement = false;
  if (!session.isAdTraffic) {
    reasonCodes.push("not_ad_traffic");
  } else if (normalOverrideApplied) {
    reasonCodes.push("normal_override");
  } else if (positiveOverrideApplied) {
    reasonCodes.push("positive_engagement_override");
  } else if (session.heartbeat.credibleLiveTimeMs >= session.policySnapshot.liveTimeThresholdMs) {
    reasonCodes.push("credible_live_time_met");
  } else {
    reasonCodes.push("short_ad_session");
    shouldIncrement = true;
  }

  const activeStack = existingStack && existingStack.expiresAt > now ? existingStack : null;
  const stack = shouldIncrement ? incrementStack(session, activeStack, now) : activeStack;
  const stackCount = stack?.count ?? 0;
  const warningCandidate =
    stack && stack.count >= policy.warningThreshold ? createWarningCandidate(stack, policy.warningThreshold) : null;

  return {
    decision: {
      sessionId: session.sessionId,
      fingerprintGroupKey: session.fingerprintGroupKey,
      isAdTraffic: session.isAdTraffic,
      credibleLiveTimeMs: session.heartbeat.credibleLiveTimeMs,
      liveTimeThresholdMs: session.policySnapshot.liveTimeThresholdMs,
      stackIncremented: shouldIncrement,
      stackCount,
      warningCandidate,
      positiveOverrideApplied,
      normalOverrideApplied,
      reasonCodes: mergeReasonCodes(session.reasonCodes, reasonCodes)
    },
    stack
  };
}

export function createWarningCandidate(stack: StackRecord, threshold: number): WarningCandidate {
  return {
    fingerprintGroupKey: stack.fingerprintGroupKey,
    stackCount: stack.count,
    threshold,
    firstSeenAt: stack.firstSeenAt,
    lastSeenAt: stack.lastSeenAt,
    expiresAt: stack.expiresAt,
    message: defaultWarningMessage,
    reasonCodes: stack.reasons
  };
}

function incrementStack(session: AdSessionRecord, existingStack: StackRecord | null, now: number): StackRecord {
  if (!existingStack) {
    return {
      fingerprintGroupKey: session.fingerprintGroupKey,
      count: 1,
      firstSeenAt: now,
      lastSeenAt: now,
      expiresAt: now + session.policySnapshot.stackTtlMs,
      sessionIds: [session.sessionId],
      reasons: ["short_ad_session"],
      fingerprintSummary: session.fingerprintSummary,
      attributionSummary: session.attribution
    };
  }

  return {
    ...existingStack,
    count: existingStack.count + 1,
    lastSeenAt: now,
    expiresAt: Math.max(existingStack.expiresAt, now + session.policySnapshot.stackTtlMs),
    sessionIds: [...existingStack.sessionIds, session.sessionId],
    reasons: mergeReasonCodes(existingStack.reasons, ["short_ad_session"])
  };
}
