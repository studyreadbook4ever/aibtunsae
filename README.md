# aibtunsae

`aibtunsae`는 외부 분석/로그 서비스로 데이터를 보내지 않고, 사이트 소유자의 서버와 서버리스 인프라 안에서 광고 유입자의 짧은 반복 방문 패턴을 보수적으로 검토하도록 돕는 TypeScript 기반 1st-party Ad Fraud Guard SDK입니다.

이 라이브러리는 사용자를 처벌하거나 몰래 추적하기 위한 시스템이 아닙니다. 목적은 광고비를 반복적으로 태우는 “짧은 체류 반복자”를 낮은 침습성으로 식별하고, 운영자가 직접 검토할 수 있는 경고 후보, 환불 신청 근거 자료, 광고 노출 제외 후보를 정리하는 것입니다. 광고 계정 자동 차단, 자동 환불 신청, 자동 입찰 조작은 구현하지 않습니다.

## 왜 1st-party인가

일부 광고 방지 도구는 방문 로그를 외부 서비스로 보내고, 운영자는 그 서비스가 어떻게 지문을 만들고 판정하는지 충분히 알기 어렵습니다. `aibtunsae`는 반대로 다음 원칙을 따릅니다.

- 데이터는 기본적으로 운영자의 사이트/서버/서버리스 환경 안에서 처리합니다.
- 외부 `smlog`류 서비스로 로그를 전송하지 않습니다.
- IP, ISP/ASN, 지역, 브라우저, 기기 정보는 민감할 수 있으므로 raw 값을 장기 저장하는 설계를 기본값으로 두지 않습니다.
- 반복 방문 판단에 필요한 단기 그룹 키는 서버 secret으로 HMAC/SHA-256 처리합니다.
- 경고 표시, 환불 근거 생성, 광고 노출 제외 후보 export는 모두 사람의 검토를 돕는 자료입니다.

운영자는 자신의 지역 법규, 개인정보처리방침, 쿠키/행태정보 고지 의무, 광고 플랫폼 약관을 직접 확인해야 합니다. 이 문서는 법률 자문이 아닙니다.

## 전체 동작 흐름

1. 서버가 광고 유입 세션을 시작합니다.
2. 서버는 요청 정보와 운영자가 제공한 네트워크/지역 메타데이터에서 fingerprint source를 구성합니다.
3. `IP 대역 + ISP/ASN + 지역 + 브라우저 계열 + 기기 계열`을 정규화하고 HMAC group key를 만듭니다.
4. 브라우저 client SDK는 visibility, engagement, heartbeat sequence를 최소 payload로 서버에 보냅니다.
5. 서버는 클라이언트가 보낸 active seconds를 그대로 믿지 않고, 수신 시각, sequence, visible 상태, packet당 최대 인정량으로 credible live time을 검산합니다.
6. credible live time이 기본 180초 이상이면 suspicious stack을 올리지 않습니다.
7. 광고 유입이면서 credible live time이 기준 미만이면 같은 fingerprint group의 단기 stack을 증가시킵니다.
8. 기본적으로 같은 fingerprint group이 TTL 안에서 3번 이상 짧은 광고 세션을 만들면 warning candidate가 됩니다.
9. 운영자는 warning candidate를 보고 사이트 정책에 맞는 경고 문구를 표시할 수 있습니다.
10. 운영자는 refund evidence와 ad exclusion candidate export를 검토 자료로 사용할 수 있습니다.

## 핵심 아이디어

### 지문 그룹

`aibtunsae`는 정확한 IP 하나를 장기 식별자로 쓰는 대신, 기본적으로 IP 대역을 사용합니다. 예를 들어 IPv4 `203.0.113.10`은 `203.0.113.0/24`로 정규화됩니다. 여기에 ISP/ASN, 지역, 브라우저 계열, 기기 계열을 함께 묶어 느슨한 단기 그룹을 만듭니다.

이 방식은 두 가지 이유로 중요합니다.

- 정확한 IP 하나는 너무 민감하고, 모바일/공유망 환경에서는 너무 쉽게 바뀔 수 있습니다.
- IP 대역과 ISP/ASN/지역/브라우저/기기 계열을 함께 보면 “광고를 반복 클릭하지만 매번 조금씩 IP가 바뀌는” 패턴을 더 안정적으로 검토할 수 있습니다.

그룹 키는 raw 값 자체가 아닙니다. 서버 secret을 이용해 HMAC/SHA-256 digest로 만들어집니다.

### heartbeat를 그대로 믿지 않는 이유

브라우저는 사용자의 실제 active time을 서버에 증명할 수 없습니다. 클라이언트 payload는 조작될 수 있고, 재전송될 수 있고, 과장될 수 있습니다. 그래서 `aibtunsae`는 다음 값을 구분합니다.

- `wall_time`: 페이지가 열린 전체 시간
- `visible_time`: 클라이언트가 visible 상태였다고 보고한 시간 중 서버가 인정한 시간
- `engagement_time`: scroll/click/touch/key/input 등 활동 신호 중 서버가 보수적으로 인정한 시간
- `credible_live_time`: 서버 수신 간격, sequence, visibility, packet당 최대 인정량을 기준으로 인정한 체류 시간

클라이언트가 “1000초 동안 visible이었다”고 보내도, 서버는 한 heartbeat packet에 대해 설정된 `heartbeatMaxCreditMs` 이상을 인정하지 않습니다. sequence가 되감기거나 반복되면 replay로 거절합니다.

### 180초 룰

기본 정책은 `credible_live_time >= 180초`인 광고 세션을 suspicious stack에 올리지 않습니다. 180초는 “충분히 관심을 가진 정상 방문일 가능성”을 보수적으로 인정하기 위한 기본값입니다. 업종에 따라 짧은 의사결정이 정상일 수도 있고, 긴 탐색이 필요할 수도 있으므로 `liveTimeThresholdMs`로 바꿀 수 있습니다.

### 3-stack 룰

한 번의 짧은 광고 방문만으로는 악성이라고 보기 어렵습니다. 실수 클릭, 네트워크 문제, 탭 닫기, 가격 확인 같은 정상 행동이 있을 수 있습니다. 그래서 기본 정책은 같은 fingerprint group이 TTL 안에서 짧은 광고 세션을 3번 만들 때 warning candidate로 봅니다.

이 값도 `warningThreshold`로 조정할 수 있습니다.

### stable jitter

고정 임계값과 고정 heartbeat 주기는 자동화된 조작자가 악용하기 쉽습니다. `aibtunsae`는 다음 값에 stable jitter를 줄 수 있습니다.

- live time threshold: 기본 180초 + 0~30초
- stack TTL: 기본 2시간 + 0~60분
- heartbeat interval: 기본 8~17초

stable jitter는 완전 랜덤이 아니라 fingerprint group key, session id, campaign key 같은 seed에서 재현 가능하게 계산됩니다. 따라서 대시보드나 환불 근거에서 “왜 이 세션의 기준이 193초였는가”를 설명할 수 있습니다.

## 설치

```bash
npm install aibtunsae
```

로컬 개발 중에는 이 저장소에서 다음 명령을 사용합니다.

```bash
npm install
npm run typecheck
npm test
npm run build
```

## 빠른 시작

```ts
import { createServerGuard, MemoryStorageAdapter } from "aibtunsae/server";

const guard = createServerGuard({
  secret: process.env.AIBTUNSAE_SECRET!,
  storage: new MemoryStorageAdapter()
});

const started = await guard.startAdSession({
  isAdTraffic: true,
  fingerprintSource: {
    ipAddress: "203.0.113.10",
    asn: "AS64500",
    region: { country: "KR", region: "Seoul" },
    userAgent: request.headers.get("user-agent") ?? undefined
  },
  attribution: {
    source: "google",
    medium: "cpc",
    campaign: "spring-sale",
    keyword: "example keyword",
    referrer: request.headers.get("referer") ?? undefined
  }
});

return Response.json({
  sessionToken: started.clientToken,
  heartbeatIntervalMs: started.heartbeatIntervalMs,
  warningCandidate: started.warningCandidate
});
```

브라우저에서는 client entry를 사용합니다.

```ts
import { createClientTracker } from "aibtunsae/client";

const tracker = createClientTracker({
  sessionToken,
  heartbeatIntervalMs,
  endpoint: "/api/aibtunsae/heartbeat"
});

// 문의, 구매, 폼 제출 같은 강한 긍정 신호가 있으면 표시할 수 있습니다.
document.querySelector("form")?.addEventListener("submit", () => {
  tracker.recordStrongEngagement();
});
```

서버 heartbeat route는 다음처럼 받습니다.

```ts
const payload = await request.json();
const result = await guard.receiveHeartbeat(payload);
return Response.json(result);
```

세션 종료나 pagehide 이후 서버에서 finalize합니다.

```ts
const { decision, evidence } = await guard.finalizeSession({
  sessionId,
  positiveSignals: {
    conversion: false
  },
  operatorNote: "Initial review candidate"
});

if (decision.warningCandidate) {
  // 사이트 정책에 맞춰 client에 warning decision을 반환하세요.
}
```

## 설정값

기본 정책은 `defaultPolicy`로 export됩니다.

| 설정 | 기본값 | 의미 |
| --- | ---: | --- |
| `liveTimeThresholdMs` | `180000` | 이 이상 credible live time이면 stack 증가 없음 |
| `liveTimeThresholdJitterMs` | `30000` | threshold에 더할 stable jitter 최대값 |
| `stackTtlMs` | `7200000` | stack 기본 TTL, 2시간 |
| `stackTtlJitterMs` | `3600000` | TTL에 더할 stable jitter 최대값 |
| `heartbeatIntervalMinMs` | `8000` | client heartbeat 최소 간격 |
| `heartbeatIntervalMaxMs` | `17000` | client heartbeat 최대 간격 |
| `heartbeatMaxCreditMs` | `17000` | heartbeat packet 하나가 인정받을 수 있는 최대 live time |
| `sessionTimeoutMs` | `1800000` | 운영자가 session 정리에 활용할 수 있는 기본 timeout |
| `warningThreshold` | `3` | warning candidate가 되는 stack 수 |
| `strongEngagementCancelsStack` | `true` | 전환/문의/폼 입력 등 강한 긍정 신호가 stack 증가를 막음 |
| `normalOverrideCancelsStack` | `true` | 운영자 normal override가 stack 증가를 막음 |

## Public API

주요 API는 다음과 같습니다.

- `createAdFraudGuard(config)`: `createServerGuard` alias
- `createServerGuard(config)`: server SDK 생성
- `createClientTracker(options)`: browser SDK 생성
- `MemoryStorageAdapter`: 로컬/테스트용 in-memory storage
- `createFingerprintGroup(source, options)`: HMAC fingerprint group 생성
- `startAdSession(guard, input)`: session 시작 helper
- `receiveHeartbeat(guard, payload)`: heartbeat 수신 helper
- `finalizeSession(guard, input)`: session 판정 및 evidence 생성 helper
- `evaluateSession(guard, sessionId)`: 현재 session 판정 조회
- `shouldShowWarning(guard, input)`: warning candidate 조회
- `generateRefundEvidence(guard)`: Markdown 포함 환불 근거 자료 생성
- `exportAdExclusionCandidates(guard, options)`: 광고 노출 제외 후보 export
- `defaultPolicy`: 기본 정책

## Next.js Route Handler 예시

`examples/nextjs-route-handler/README.md`에 route handler 구성을 설명했습니다. 실제 운영에서는 module-level singleton storage 대신 Redis/KV/DynamoDB/Postgres adapter를 구현해 연결하세요.

## Express 예시

`examples/express/README.md`에 Express route 구성을 설명했습니다. in-memory adapter는 process 재시작 시 데이터가 사라지므로 운영 장기 저장소가 아닙니다.

## 경고 문구

라이브러리는 브라우저에 직접 경고를 강제로 띄우지 않습니다. 서버가 `warningCandidate`를 반환하면 운영자가 사이트 정책에 맞춰 표시합니다. 기본 문구는 공격적이지 않게 설계되어 있습니다.

> 반복적인 광고 접속이 감지되었습니다. 이미 방문하신 고객이라면 즐겨찾기 또는 업체명 검색으로 접속해 주세요.

이 문구는 업종, 고객 응대 정책, 법적 고지 방식에 맞게 수정하세요.

## 환불 신청 근거 문서

`generateRefundEvidence()`는 Markdown과 JSON record를 함께 반환합니다. 자동으로 광고 플랫폼에 환불을 신청하지 않습니다.

포함되는 주요 필드는 다음과 같습니다.

- 기간
- campaign/source/keyword/referrer
- fingerprint group hash
- IP 대역
- ISP/ASN
- 지역
- 브라우저/기기 계열
- 세션 타임라인
- 각 세션 live time
- stack 변화
- warning 표시 여부
- 의심 사유 코드
- 운영자 메모
- raw 개인정보 최소화 정책

## 광고 노출 제외 후보 export

`exportAdExclusionCandidates()`는 광고 플랫폼 API를 호출하지 않습니다. 다음 같은 review candidate만 반환합니다.

- IP 대역
- ISP/ASN
- 지역
- reason
- confidence
- first_seen / last_seen
- session_count
- campaign/source
- caution note

광고 계정에서 제외 설정을 적용할지 여부는 사람이 직접 검토하고 승인해야 합니다.

## 개인정보와 고지 주의

`aibtunsae`는 raw IP 장기 저장을 기본값으로 두지 않고, short-lived HMAC group key와 coarse summary 중심으로 설계되었습니다. 그러나 IP 대역, ISP/ASN, 지역, 브라우저/기기 계열, 행동 이벤트는 지역과 상황에 따라 개인정보 또는 행태정보로 취급될 수 있습니다.

운영자는 최소한 다음을 검토해야 합니다.

- 개인정보처리방침에 수집 목적과 보관기간이 설명되어 있는가
- 광고 유입 부정 사용 방지 목적이 고지되어 있는가
- 보관기간이 실제 필요보다 길지 않은가
- raw IP나 상세 위치를 별도 저장하는 adapter를 만들 경우 암호화/접근통제/파기 정책이 있는가
- 자동 차단이나 자동 환불 신청처럼 금전적 영향을 주는 행위를 사람 검토 없이 실행하지 않는가

## 한계

서버는 브라우저의 실제 active time을 직접 알 수 없습니다. 클라이언트 heartbeat는 조작될 수 있습니다. `aibtunsae`는 이 한계를 숨기지 않고, credible live time이라는 보수적 검산 모델을 제공합니다.

따라서 이 라이브러리의 출력은 “확정적 부정행위 판정”이 아니라 “운영자가 검토할 후보와 근거 자료”입니다.

## 테스트

```bash
npm run typecheck
npm test
npm run build
npm run lint
```

현재 테스트는 다음을 검증합니다.

- 같은 fingerprint source는 같은 HMAC group key를 만든다.
- secret이 바뀌면 group key도 바뀐다.
- IP 대역 기반 group key가 정확한 IP 하나보다 느슨하게 동작한다.
- stable jitter는 같은 seed에 대해 재현 가능하다.
- credible live time은 heartbeat packet cap보다 과하게 증가하지 않는다.
- 180초 이상 credible live time이면 stack 증가하지 않는다.
- 180초 미만 광고 세션은 stack 증가한다.
- stack 3 이상이면 warning candidate가 된다.
- TTL 만료 후 stack이 무효화된다.
- conversion/strong engagement override가 stack 증가를 막는다.
- refund evidence summary가 필요한 필드를 포함한다.
- ad exclusion candidate export가 IP 대역/ISP/지역/사유를 포함한다.
- heartbeat sequence replay와 비정상 큰 active time을 제한한다.

## 라이선스

Unlicense
