import type { AdSessionRecord, EvidenceRecord, StackRecord } from "../core/types";
import type { AdFraudStorageAdapter } from "./adapter";

export class MemoryStorageAdapter implements AdFraudStorageAdapter {
  private readonly sessions = new Map<string, AdSessionRecord>();
  private readonly stacks = new Map<string, StackRecord>();
  private readonly evidence = new Map<string, EvidenceRecord>();

  async getSession(sessionId: string): Promise<AdSessionRecord | null> {
    return clone(this.sessions.get(sessionId) ?? null);
  }

  async setSession(session: AdSessionRecord): Promise<void> {
    this.sessions.set(session.sessionId, clone(session));
  }

  async deleteSession(sessionId: string): Promise<void> {
    this.sessions.delete(sessionId);
  }

  async getStack(fingerprintGroupKey: string): Promise<StackRecord | null> {
    return clone(this.stacks.get(fingerprintGroupKey) ?? null);
  }

  async setStack(stack: StackRecord): Promise<void> {
    this.stacks.set(stack.fingerprintGroupKey, clone(stack));
  }

  async deleteStack(fingerprintGroupKey: string): Promise<void> {
    this.stacks.delete(fingerprintGroupKey);
  }

  async listStacks(): Promise<StackRecord[]> {
    return [...this.stacks.values()].map((stack) => clone(stack));
  }

  async addEvidence(record: EvidenceRecord): Promise<void> {
    this.evidence.set(record.evidenceId, clone(record));
  }

  async getEvidence(evidenceId: string): Promise<EvidenceRecord | null> {
    return clone(this.evidence.get(evidenceId) ?? null);
  }

  async listEvidence(): Promise<EvidenceRecord[]> {
    return [...this.evidence.values()].map((record) => clone(record));
  }

  async clearExpired(now: number): Promise<void> {
    for (const [key, stack] of this.stacks) {
      if (stack.expiresAt <= now) {
        this.stacks.delete(key);
      }
    }
  }
}

function clone<T>(value: T): T {
  if (value === null || value === undefined) {
    return value;
  }
  return globalThis.structuredClone ? globalThis.structuredClone(value) : JSON.parse(JSON.stringify(value));
}
