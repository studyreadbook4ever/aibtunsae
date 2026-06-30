# Aibtunsae Agent Guide

This guide is written for LLM coding agents that need to understand, extend, or verify `aibtunsae` without rediscovering the product requirements from scratch.

## What This Library Does

`aibtunsae` is a strict TypeScript, ESM-first, dependency-light first-party Ad Fraud Guard SDK. It helps a site owner evaluate repeated short ad visits inside their own server, serverless, or edge infrastructure.

The library provides:

- short-term HMAC fingerprint groups
- browser heartbeat collection
- server-side credible live time verification
- suspicious stack scoring for short ad sessions
- warning candidates for human-controlled client messaging
- refund evidence records in JSON and Markdown
- ad exclusion candidates for human review
- a storage adapter interface with an in-memory implementation

It intentionally does not send logs to an external analytics service.

## Threat Model

The main abuse pattern is repeated ad entry by visitors or automation that quickly leaves and returns, burning ad budget while producing little real engagement. The library assumes client signals are untrusted. A browser can lie about active time, replay sequence numbers, or send large duration values.

The server therefore computes `credibleLiveTimeMs` from:

- server receive times
- heartbeat sequence monotonicity
- reported visibility state
- reported engagement signals
- `heartbeatMaxCreditMs` packet caps

The output is not a definitive fraud verdict. It is a conservative review candidate.

## What It Intentionally Does Not Do

Do not add these behaviors unless the product philosophy changes explicitly:

- stealth tracking
- hidden tracking explanations
- raw personal data retention by default
- automatic ad platform blocking
- automatic refund submission
- automatic bidding or budget manipulation
- sending first-party logs to an external `smlog`-style service

Money-affecting ad account actions must remain human-reviewed.

## Architecture

Important entry points:

- `src/index.ts`: root public exports
- `src/server/index.ts`: server SDK and orchestration
- `src/client/index.ts`: browser-only tracker
- `src/core/types.ts`: shared domain model
- `src/core/config.ts`: `defaultPolicy` and policy merging
- `src/core/fingerprint.ts`: source normalization and HMAC group creation
- `src/core/jitter.ts`: deterministic jitter helpers
- `src/core/live-time.ts`: heartbeat verification and credible live time accumulation
- `src/core/decision.ts`: stack and warning decisions
- `src/core/evidence.ts`: refund evidence and ad exclusion export
- `src/storage/adapter.ts`: storage contract
- `src/storage/memory.ts`: in-memory adapter

The browser entry must not import Node crypto, server storage, or server orchestration. Keep client code browser-safe.

## Data Model

Core identifiers:

- `fingerprintGroupKey`: short-lived HMAC key for stack management
- `sessionId`: individual ad entry session
- `EvidenceRecord`: semantic record for refund/review documentation
- `SessionDecision`: final session evaluation
- `WarningCandidate`: non-aggressive warning candidate for site UI

Fingerprint material:

- IP range
- ISP or ASN
- region
- browser family
- device family

Raw values must not become stored identifiers by default. The HMAC secret is provided by the server operator.

## Public APIs

Root package exports the common API:

- `createAdFraudGuard(config)`
- `createServerGuard(config)`
- `createClientTracker(options)`
- `MemoryStorageAdapter`
- `createFingerprintGroup(source, options)`
- `startAdSession(guard, input)`
- `receiveHeartbeat(guard, payload)`
- `finalizeSession(guard, input)`
- `evaluateSession(guard, sessionId)`
- `shouldShowWarning(guard, input)`
- `generateRefundEvidence(guard)`
- `exportAdExclusionCandidates(guard, options)`
- `defaultPolicy`

Subpath exports:

- `aibtunsae/server`
- `aibtunsae/client`
- `aibtunsae/storage/memory`

## Policy Defaults

Default policy lives in `src/core/config.ts`.

- `liveTimeThresholdMs`: 180 seconds
- `liveTimeThresholdJitterMs`: 0-30 seconds added by stable jitter
- `stackTtlMs`: 2 hours
- `stackTtlJitterMs`: 0-60 minutes added by stable jitter
- `heartbeatIntervalMinMs`: 8 seconds
- `heartbeatIntervalMaxMs`: 17 seconds
- `heartbeatMaxCreditMs`: 17 seconds
- `sessionTimeoutMs`: 30 minutes
- `warningThreshold`: 3
- `strongEngagementCancelsStack`: true
- `normalOverrideCancelsStack`: true

Stable jitter should remain reproducible from explainable seeds such as fingerprint group key, session id, and campaign key.

## Serverless Integration

Use `createServerGuard` in a route handler or serverless function. For production, provide a durable storage adapter. The included `MemoryStorageAdapter` is for local development, tests, and single-process demos.

Typical flow:

1. Start a session on ad landing route.
2. Return `sessionToken` and `heartbeatIntervalMs` to the browser.
3. Receive heartbeat payloads at an API endpoint.
4. Finalize the session after pagehide, timeout, conversion, or backend lifecycle event.
5. Read `decision.warningCandidate`, evidence, and candidates for dashboards or review queues.

## Browser Client Integration

Use `createClientTracker` from `aibtunsae/client`. It observes:

- `visibilitychange`
- `pagehide`
- scroll
- click
- touch
- keydown
- input

It sends cumulative minimal payloads with a sequence number. The server treats this as evidence to verify, not truth.

## Storage Adapter Extension

Implement `AdFraudStorageAdapter` from `src/storage/adapter.ts`.

Required operations:

- session get/set/delete
- stack get/set/delete/list
- evidence add/get/list
- `clearExpired(now)`

Adapters should preserve the short-lived nature of stack records. Do not store raw IPs unless the application has an explicit policy, retention period, and access controls.

## Dashboard Extension

Dashboard work should use existing models instead of inventing new hidden state:

- `StackRecord` for current repeated short-session pressure
- `WarningCandidate` for UI warning decisions
- `EvidenceRecord` for refund/review timelines
- `AdExclusionCandidate` for human-reviewed exclusion exports

Show reason codes and policy snapshots so operators can explain why a session was treated as short.

## Refund Evidence

Use `generateRefundEvidence()` on the guard or `generateRefundEvidenceFromRecords(records)` from the root package. Evidence includes:

- period
- campaign/source/keyword/referrer
- fingerprint group hash
- IP range
- ISP/ASN
- region
- browser/device family
- session timeline
- live time values
- stack change
- warning state
- reason codes
- operator note
- minimization policy

Never auto-submit this material to an ad platform.

## Safety And Privacy Notes

Keep explanations honest. Heartbeat jitter is anti-tamper and anti-replay hardening, not stealth. Client signals are untrusted. The server only recognizes credible time under caps.

When extending the library:

- prefer coarse summaries over raw identifiers
- keep retention short for stack state
- make storage policies explicit
- preserve human review for ad account actions
- avoid hostile or accusatory warning copy

## Test Strategy

Tests live in `test/aibtunsae.test.ts` and cover the required product behaviors:

- stable HMAC group creation
- secret-dependent HMAC output
- IP range grouping
- stable jitter reproducibility
- heartbeat credit caps
- 180 second no-stack rule
- short session stack increment
- 3-stack warning candidate
- TTL expiry
- conversion/strong engagement override
- refund evidence fields
- ad exclusion candidate fields
- replay and abnormal active-time limiting

Run:

```bash
npm run typecheck
npm test
npm run build
npm run lint
```

## Common Extension Tasks

When adding Redis/KV/DynamoDB/Postgres:

1. Implement `AdFraudStorageAdapter`.
2. Add adapter-specific tests for TTL and list behavior.
3. Do not change core decision logic to fit one database.

When adding framework examples:

1. Keep core logic in `createServerGuard`.
2. Keep request parsing in the example.
3. Do not make a framework mandatory dependency.

When adding dashboards:

1. Consume `EvidenceRecord`, `StackRecord`, and `WarningCandidate`.
2. Show policy snapshots and reason codes.
3. Keep ad platform actions export-only unless a human approval workflow is explicit.

## Completion Checklist For Agents

Before claiming completion, verify:

- TypeScript strict mode passes.
- Tests pass.
- Build emits ESM and declarations.
- Browser entry does not depend on Node-only modules.
- README is Korean and explains philosophy, flow, policy, privacy, examples, evidence, and limitations.
- AGENT_GUIDE is English and explains architecture, extension points, safety, and tests.
- No external logging service is introduced.
- No automatic ad platform action is introduced.
