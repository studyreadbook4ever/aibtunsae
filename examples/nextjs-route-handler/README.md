# Next.js Route Handler Example

This example shows the shape of a Next.js App Router integration. It is intentionally documentation-only so the package stays framework-neutral.

```ts
// app/api/aibtunsae/start/route.ts
import { createServerGuard, MemoryStorageAdapter } from "aibtunsae/server";

const guard = createServerGuard({
  secret: process.env.AIBTUNSAE_SECRET!,
  storage: new MemoryStorageAdapter()
});

export async function POST(request: Request) {
  const body = await request.json();
  const started = await guard.startAdSession({
    isAdTraffic: true,
    fingerprintSource: {
      ipAddress: request.headers.get("x-forwarded-for")?.split(",")[0],
      asn: body.asn,
      region: body.region,
      userAgent: request.headers.get("user-agent") ?? undefined
    },
    attribution: body.attribution
  });

  return Response.json({
    sessionToken: started.clientToken,
    heartbeatIntervalMs: started.heartbeatIntervalMs,
    warningCandidate: started.warningCandidate
  });
}
```

```ts
// app/api/aibtunsae/heartbeat/route.ts
export async function POST(request: Request) {
  const payload = await request.json();
  const result = await guard.receiveHeartbeat(payload);
  return Response.json(result);
}
```

For production, replace `MemoryStorageAdapter` with a durable adapter. In-memory state disappears when a serverless instance is recycled.
