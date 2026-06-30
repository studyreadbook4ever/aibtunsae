# Express Example

This example shows the route shape for Express while keeping `aibtunsae` framework-neutral.

```ts
import express from "express";
import { createServerGuard, MemoryStorageAdapter } from "aibtunsae/server";

const app = express();
app.use(express.json());

const guard = createServerGuard({
  secret: process.env.AIBTUNSAE_SECRET!,
  storage: new MemoryStorageAdapter()
});

app.post("/aibtunsae/start", async (req, res) => {
  const started = await guard.startAdSession({
    isAdTraffic: true,
    fingerprintSource: {
      ipAddress: req.ip,
      asn: req.body.asn,
      region: req.body.region,
      userAgent: req.get("user-agent")
    },
    attribution: req.body.attribution
  });

  res.json({
    sessionToken: started.clientToken,
    heartbeatIntervalMs: started.heartbeatIntervalMs,
    warningCandidate: started.warningCandidate
  });
});

app.post("/aibtunsae/heartbeat", async (req, res) => {
  res.json(await guard.receiveHeartbeat(req.body));
});

app.post("/aibtunsae/finalize", async (req, res) => {
  res.json(
    await guard.finalizeSession({
      sessionId: req.body.sessionId,
      positiveSignals: req.body.positiveSignals,
      operatorNote: req.body.operatorNote
    })
  );
});
```

Use a durable storage adapter for production. The included memory adapter is appropriate for local demos and tests only.
