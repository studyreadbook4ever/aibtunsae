import { boundedStableInterval } from "../core/jitter";
import { defaultWarningMessage } from "../core/config";
import type { HeartbeatPayload } from "../core/types";

export interface ClientTrackerOptions {
  sessionToken: string;
  endpoint: string;
  heartbeatIntervalMs?: number;
  heartbeatIntervalMinMs?: number;
  heartbeatIntervalMaxMs?: number;
  fetchImpl?: typeof fetch;
  autoStart?: boolean;
  sendBeacon?: boolean;
  now?: () => number;
}

export interface ClientTrackerSnapshot {
  sessionToken: string;
  sequence: number;
  startedAt: number;
  wallTimeMs: number;
  visibleDurationMs: number;
  engagementDurationMs: number;
  visible: boolean;
  strongEngagement: boolean;
  eventCounts: Required<NonNullable<HeartbeatPayload["eventCounts"]>>;
}

export interface ClientTracker {
  start(): void;
  stop(): void;
  flush(pageHidden?: boolean): Promise<void>;
  recordStrongEngagement(): void;
  getSnapshot(): ClientTrackerSnapshot;
}

export function createClientTracker(options: ClientTrackerOptions): ClientTracker {
  const now = options.now ?? (() => Date.now());
  const heartbeatIntervalMs =
    options.heartbeatIntervalMs ??
    boundedStableInterval(
      options.sessionToken,
      options.heartbeatIntervalMinMs ?? 8_000,
      options.heartbeatIntervalMaxMs ?? 17_000
    );
  const fetchImpl = options.fetchImpl ?? globalThis.fetch?.bind(globalThis);
  const canUseBeacon = options.sendBeacon !== false && typeof navigator !== "undefined" && "sendBeacon" in navigator;

  let startedAt = now();
  let lastVisibleStartAt = isDocumentVisible() ? startedAt : null;
  let lastEngagementAt: number | null = null;
  let visibleDurationMs = 0;
  let engagementDurationMs = 0;
  let sequence = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running = false;
  let strongEngagement = false;
  const eventCounts = {
    scroll: 0,
    click: 0,
    touch: 0,
    key: 0,
    input: 0
  };

  function start(): void {
    if (running) {
      return;
    }

    running = true;
    startedAt = now();
    lastVisibleStartAt = isDocumentVisible() ? startedAt : null;
    addListeners();
    schedule();
  }

  function stop(): void {
    running = false;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    removeListeners();
  }

  async function flush(pageHidden = false): Promise<void> {
    accrueVisibleTime();
    const payload: HeartbeatPayload = {
      sessionId: options.sessionToken,
      sequence: sequence + 1,
      visible: isDocumentVisible(),
      wallTimeMs: Math.max(0, now() - startedAt),
      visibleDurationMs,
      engagementDurationMs,
      eventCounts: { ...eventCounts },
      strongEngagement,
      pageHidden
    };
    sequence = payload.sequence;

    const body = JSON.stringify(payload);
    if (pageHidden && canUseBeacon && navigator.sendBeacon(options.endpoint, body)) {
      return;
    }

    if (!fetchImpl) {
      return;
    }

    await fetchImpl(options.endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body,
      keepalive: pageHidden
    });
  }

  function recordStrongEngagement(): void {
    strongEngagement = true;
    accrueEngagementTime();
  }

  function getSnapshot(): ClientTrackerSnapshot {
    accrueVisibleTime();
    return {
      sessionToken: options.sessionToken,
      sequence,
      startedAt,
      wallTimeMs: Math.max(0, now() - startedAt),
      visibleDurationMs,
      engagementDurationMs,
      visible: isDocumentVisible(),
      strongEngagement,
      eventCounts: { ...eventCounts }
    };
  }

  function schedule(): void {
    if (!running) {
      return;
    }
    timer = setTimeout(() => {
      void flush(false).finally(schedule);
    }, heartbeatIntervalMs);
  }

  function addListeners(): void {
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibilityChange);
    }
    if (typeof window !== "undefined") {
      window.addEventListener("pagehide", onPageHide);
      window.addEventListener("scroll", onEngagement, { passive: true });
      window.addEventListener("click", onEngagement, { passive: true });
      window.addEventListener("touchstart", onEngagement, { passive: true });
      window.addEventListener("keydown", onEngagement);
      window.addEventListener("input", onEngagement);
    }
  }

  function removeListeners(): void {
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("scroll", onEngagement);
      window.removeEventListener("click", onEngagement);
      window.removeEventListener("touchstart", onEngagement);
      window.removeEventListener("keydown", onEngagement);
      window.removeEventListener("input", onEngagement);
    }
  }

  function onVisibilityChange(): void {
    if (isDocumentVisible()) {
      lastVisibleStartAt = now();
    } else {
      accrueVisibleTime();
      void flush(true);
    }
  }

  function onPageHide(): void {
    void flush(true);
  }

  function onEngagement(event: Event): void {
    if (event.type === "scroll") {
      eventCounts.scroll += 1;
    } else if (event.type === "click") {
      eventCounts.click += 1;
    } else if (event.type === "touchstart") {
      eventCounts.touch += 1;
    } else if (event.type === "keydown") {
      eventCounts.key += 1;
    } else if (event.type === "input") {
      eventCounts.input += 1;
      strongEngagement = true;
    }
    accrueEngagementTime();
  }

  function accrueVisibleTime(): void {
    if (lastVisibleStartAt === null || !isDocumentVisible()) {
      return;
    }
    const current = now();
    visibleDurationMs += Math.max(0, current - lastVisibleStartAt);
    lastVisibleStartAt = current;
  }

  function accrueEngagementTime(): void {
    const current = now();
    if (lastEngagementAt !== null) {
      engagementDurationMs += Math.min(Math.max(0, current - lastEngagementAt), heartbeatIntervalMs);
    }
    lastEngagementAt = current;
  }

  if (options.autoStart !== false) {
    start();
  }

  return {
    start,
    stop,
    flush,
    recordStrongEngagement,
    getSnapshot
  };
}

export function createWarningMessage(message = defaultWarningMessage): string {
  return message;
}

function isDocumentVisible(): boolean {
  if (typeof document === "undefined") {
    return true;
  }
  return document.visibilityState !== "hidden";
}
