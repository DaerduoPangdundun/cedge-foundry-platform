export const PLATFORM_ACCOUNT_USAGE_HEARTBEAT_INTERVAL_MS = 30_000;
export const PLATFORM_ACCOUNT_USAGE_HEARTBEAT_TIMEOUT_MS = 12_000;
const IDLE_LIMIT_MS = 60_000;

export interface PlatformAccountUsageHeartbeatRequest {
  streamId: string;
  sequence: number;
}

export interface PlatformAccountUsageHeartbeatResponse {
  ok: true;
  accepted: boolean;
}

export interface PlatformAccountActivityObserver {
  setForeground(foreground: boolean): void;
  recordInteraction(): void;
}

export function createPlatformAccountActivityObserver(options: {
  createStreamId: () => string;
  send: (observation: PlatformAccountUsageHeartbeatRequest, signal: AbortSignal) => Promise<PlatformAccountUsageHeartbeatResponse>;
  now?: () => number;
}): PlatformAccountActivityObserver {
  const now = options.now ?? (() => globalThis.performance?.now() ?? Date.now());
  let runningInForeground = false;
  let lastInteraction = -Infinity;
  let retryAt = -Infinity;
  let stream: { id: string; sequence: number; abort: AbortController } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function clearTimer() {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  }

  function stopStream() {
    clearTimer();
    const current = stream;
    stream = undefined;
    lastInteraction = -Infinity;
    current?.abort.abort();
  }

  function waitForInteractionAfterFailure() {
    retryAt = now() + PLATFORM_ACCOUNT_USAGE_HEARTBEAT_INTERVAL_MS;
    stopStream();
  }

  async function observe() {
    const current = stream;
    if (!current) return;
    const sentAt = now();
    if (!runningInForeground || sentAt - lastInteraction >= IDLE_LIMIT_MS) return stopStream();
    const deadline = sentAt + PLATFORM_ACCOUNT_USAGE_HEARTBEAT_TIMEOUT_MS;
    timer = setTimeout(() => {
      if (stream === current) waitForInteractionAfterFailure();
    }, PLATFORM_ACCOUNT_USAGE_HEARTBEAT_TIMEOUT_MS);
    try {
      const sequence = current.sequence + 1;
      const receipt = await options.send({ streamId: current.id, sequence }, current.abort.signal);
      if (stream !== current) return;
      if (now() >= deadline) return waitForInteractionAfterFailure();
      if (receipt.accepted) current.sequence = sequence;
    } catch {
      if (stream === current) waitForInteractionAfterFailure();
      return;
    }
    clearTimer();
    const remaining = sentAt + PLATFORM_ACCOUNT_USAGE_HEARTBEAT_INTERVAL_MS - now();
    timer = setTimeout(observe, Math.max(0, Math.ceil(remaining)));
  }

  return {
    setForeground(foreground) {
      runningInForeground = foreground;
      if (!foreground) stopStream();
    },
    recordInteraction() {
      if (!runningInForeground) return;
      const observedAt = now();
      if (observedAt - lastInteraction >= IDLE_LIMIT_MS) stopStream();
      lastInteraction = observedAt;
      if (stream || observedAt < retryAt) return;
      stream = { id: options.createStreamId(), sequence: 0, abort: new AbortController() };
      void observe();
    }
  };
}
