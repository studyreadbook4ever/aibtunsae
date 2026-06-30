import type {
  AdExclusionCandidate,
  EvidenceRecord,
  ExportCandidatesOptions,
  RefundEvidenceOutput,
  StackRecord
} from "./types";

export function generateRefundEvidence(records: EvidenceRecord[], generatedAt = Date.now()): RefundEvidenceOutput {
  return {
    generatedAt,
    records,
    markdown: renderRefundEvidenceMarkdown(records, generatedAt)
  };
}

export function renderRefundEvidenceMarkdown(records: EvidenceRecord[], generatedAt = Date.now()): string {
  const lines: string[] = [
    "# Aibtunsae refund evidence summary",
    "",
    `Generated at: ${new Date(generatedAt).toISOString()}`,
    "",
    "This document is evidence material for human review. It does not submit refund requests automatically.",
    ""
  ];

  for (const record of records) {
    lines.push(`## Fingerprint group ${record.fingerprintGroupKey}`);
    lines.push("");
    lines.push(`- Period: ${new Date(record.period.firstSeenAt).toISOString()} - ${new Date(record.period.lastSeenAt).toISOString()}`);
    lines.push(`- Campaign/source/keyword/referrer: ${record.attribution.campaign ?? "-"} / ${record.attribution.source ?? "-"} / ${record.attribution.keyword ?? "-"} / ${record.attribution.referrer ?? "-"}`);
    lines.push(`- IP range: ${record.fingerprintSummary.ipRange}`);
    lines.push(`- ISP/ASN: ${record.fingerprintSummary.asnOrIsp}`);
    lines.push(`- Region: ${record.fingerprintSummary.region}`);
    lines.push(`- Browser/device: ${record.fingerprintSummary.browserFamily} / ${record.fingerprintSummary.deviceFamily}`);
    lines.push(`- Warning shown: ${record.warningCandidate ? "yes" : "no"}`);
    lines.push(`- Suspicion reason codes: ${record.suspicionReasonCodes.join(", ") || "-"}`);
    lines.push(`- Operator note: ${record.operatorNote ?? ""}`);
    lines.push(`- Minimization policy: ${record.minimizationPolicy}`);
    lines.push("");
    lines.push("| Session | Started | Finalized | Credible live time | Wall | Visible | Engagement | Stack | Warning | Reasons |");
    lines.push("| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- | --- |");
    for (const session of record.sessions) {
      lines.push(
        `| ${session.sessionId} | ${new Date(session.startedAt).toISOString()} | ${
          session.finalizedAt ? new Date(session.finalizedAt).toISOString() : "-"
        } | ${session.credibleLiveTimeMs} | ${session.wallTimeMs} | ${session.visibleTimeMs} | ${
          session.engagementTimeMs
        } | ${session.stackCountAfterDecision} | ${session.warningShown ? "yes" : "no"} | ${session.reasonCodes.join(", ")} |`
      );
    }
    lines.push("");
  }

  return lines.join("\n");
}

export function exportAdExclusionCandidates(
  stacks: StackRecord[],
  options: ExportCandidatesOptions = {}
): AdExclusionCandidate[] {
  const minStackCount = options.minStackCount ?? 3;
  return stacks
    .filter((stack) => stack.count >= minStackCount && stack.expiresAt > (options.now ?? 0))
    .map((stack) => {
      const candidate: AdExclusionCandidate = {
        fingerprintGroupKey: stack.fingerprintGroupKey,
        ipRange: stack.fingerprintSummary.ipRange,
        ispOrAsn: stack.fingerprintSummary.asnOrIsp,
        region: stack.fingerprintSummary.region,
        reason: stack.reasons.join(", ") || "repeated_short_ad_sessions",
        confidence: stack.count >= minStackCount + 2 ? "high" : stack.count >= minStackCount ? "medium" : "low",
        firstSeenAt: stack.firstSeenAt,
        lastSeenAt: stack.lastSeenAt,
        sessionCount: stack.count,
        cautionNote:
          "Exported as a review candidate only. Do not call ad platform exclusion APIs automatically without human approval."
      };

      if (stack.attributionSummary.campaign) {
        candidate.campaign = stack.attributionSummary.campaign;
      }
      if (stack.attributionSummary.source) {
        candidate.source = stack.attributionSummary.source;
      }

      return candidate;
    });
}
