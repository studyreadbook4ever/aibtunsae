import type { AdSessionRecord, EvidenceRecord, StackRecord } from "../core/types";

export interface AdFraudStorageAdapter {
  getSession(sessionId: string): Promise<AdSessionRecord | null>;
  setSession(session: AdSessionRecord): Promise<void>;
  deleteSession(sessionId: string): Promise<void>;

  getStack(fingerprintGroupKey: string): Promise<StackRecord | null>;
  setStack(stack: StackRecord): Promise<void>;
  deleteStack(fingerprintGroupKey: string): Promise<void>;
  listStacks(): Promise<StackRecord[]>;

  addEvidence(record: EvidenceRecord): Promise<void>;
  getEvidence(evidenceId: string): Promise<EvidenceRecord | null>;
  listEvidence(): Promise<EvidenceRecord[]>;

  clearExpired(now: number): Promise<void>;
}
