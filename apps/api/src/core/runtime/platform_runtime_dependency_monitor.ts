import type {
  PlatformRuntimeDependencyHealthResponse,
  PlatformRuntimeDependencyMonitorStatusResponse,
  PlatformRuntimeDependencyStatus
} from "#shared/runtime";
import type { PlatformRuntimeDependencyTransition } from "./platform_runtime_dependency_alerts.js";

export const PLATFORM_RUNTIME_DEPENDENCY_MONITOR_INTERVAL_MS_ENV_FLAG = "PLATFORM_RUNTIME_DEPENDENCY_MONITOR_INTERVAL_MS";
const DEFAULT_MONITOR_INTERVAL_MS = 30_000;
const MIN_MONITOR_INTERVAL_MS = 5_000;
const MAX_MONITOR_INTERVAL_MS = 300_000;

interface DependencyHealthInspector {
  inspect(): Promise<PlatformRuntimeDependencyHealthResponse>;
}

interface DependencyMonitorTimer {
  unref?: () => void;
}

export interface PlatformRuntimeDependencyMonitorOptions {
  intervalMs?: number;
  staleAfterMs?: number;
  initialStatuses?: ReadonlyMap<string, PlatformRuntimeDependencyStatus>;
  onTransition?: (transition: PlatformRuntimeDependencyTransition) => Promise<void> | void;
  setTimer?: (callback: () => void, intervalMs: number) => DependencyMonitorTimer;
  clearTimer?: (timer: DependencyMonitorTimer) => void;
  now?: () => Date;
  logger?: Pick<Console, "error">;
}

export function platformRuntimeDependencyMonitorIntervalMs(
  raw = process.env[PLATFORM_RUNTIME_DEPENDENCY_MONITOR_INTERVAL_MS_ENV_FLAG]
): number {
  if (!raw?.trim()) return DEFAULT_MONITOR_INTERVAL_MS;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < MIN_MONITOR_INTERVAL_MS || parsed > MAX_MONITOR_INTERVAL_MS) {
    throw new Error(
      `${PLATFORM_RUNTIME_DEPENDENCY_MONITOR_INTERVAL_MS_ENV_FLAG} must be an integer between ${MIN_MONITOR_INTERVAL_MS} and ${MAX_MONITOR_INTERVAL_MS}`
    );
  }
  return parsed;
}

export class PlatformRuntimeDependencyMonitor {
  private readonly intervalMs: number;
  private readonly onTransition: PlatformRuntimeDependencyMonitorOptions["onTransition"];
  private readonly setTimer: NonNullable<PlatformRuntimeDependencyMonitorOptions["setTimer"]>;
  private readonly clearTimer: NonNullable<PlatformRuntimeDependencyMonitorOptions["clearTimer"]>;
  private readonly now: () => Date;
  private readonly staleAfterMs: number;
  private readonly logger: Pick<Console, "error">;
  private readonly lastStatuses: Map<string, PlatformRuntimeDependencyStatus>;
  private started = false;
  private starting: Promise<void> | undefined;
  private timer: DependencyMonitorTimer | undefined;
  private inFlight: Promise<PlatformRuntimeDependencyHealthResponse> | undefined;
  private latest: PlatformRuntimeDependencyHealthResponse | undefined;
  private lastAttemptAt: string | undefined;
  private lastSuccessAt: string | undefined;
  private consecutiveFailures = 0;
  private lastError: string | undefined;
  private notificationTail: Promise<void> = Promise.resolve();

  constructor(
    private readonly health: DependencyHealthInspector,
    options: PlatformRuntimeDependencyMonitorOptions = {}
  ) {
    this.intervalMs = options.intervalMs ?? DEFAULT_MONITOR_INTERVAL_MS;
    this.onTransition = options.onTransition;
    this.setTimer = options.setTimer ?? ((callback, intervalMs) => setInterval(callback, intervalMs));
    this.clearTimer = options.clearTimer ?? ((timer) => clearInterval(timer as ReturnType<typeof setInterval>));
    this.now = options.now ?? (() => new Date());
    this.staleAfterMs = options.staleAfterMs ?? this.intervalMs * 3;
    this.logger = options.logger ?? console;
    this.lastStatuses = new Map(options.initialStatuses ?? []);
  }

  async start(): Promise<void> {
    if (this.started) {
      await this.starting;
      return;
    }
    this.started = true;
    const starting = (async () => {
      await this.inspectNow();
      if (!this.started || this.timer) return;
      this.timer = this.setTimer(() => {
        if (!this.started) return;
        void this.inspectNow().catch((error: unknown) => {
          this.logger.error("Runtime dependency monitoring sample failed:", error);
        });
      }, this.intervalMs);
      this.timer.unref?.();
    })();
    this.starting = starting;
    try {
      await starting;
    } catch (error) {
      this.started = false;
      throw error;
    } finally {
      if (this.starting === starting) this.starting = undefined;
    }
  }

  async stop(): Promise<void> {
    this.started = false;
    const starting = this.starting;
    if (this.timer) {
      this.clearTimer(this.timer);
      this.timer = undefined;
    }
    await starting?.catch(() => undefined);
    await this.inFlight?.catch(() => undefined);
    await this.notificationTail;
  }

  async current(): Promise<PlatformRuntimeDependencyHealthResponse> {
    return this.latest ?? await this.inspectNow();
  }

  status(): PlatformRuntimeDependencyMonitorStatusResponse {
    const now = this.now();
    const lastSuccessMs = this.lastSuccessAt ? Date.parse(this.lastSuccessAt) : undefined;
    const stale = lastSuccessMs !== undefined && now.getTime() - lastSuccessMs > this.staleAfterMs;
    return {
      ok: true,
      kind: "platform_runtime_dependency_monitor_status",
      generatedAt: now.toISOString(),
      status: stale ? "stale" : this.consecutiveFailures > 0 ? "failing" : this.lastSuccessAt ? "healthy" : "starting",
      intervalMs: this.intervalMs,
      staleAfterMs: this.staleAfterMs,
      consecutiveFailures: this.consecutiveFailures,
      ...(this.lastAttemptAt ? { lastAttemptAt: this.lastAttemptAt } : {}),
      ...(this.lastSuccessAt ? { lastSuccessAt: this.lastSuccessAt } : {}),
      ...(this.latest?.generatedAt ? { lastSnapshotGeneratedAt: this.latest.generatedAt } : {}),
      ...(this.lastError ? { lastError: this.lastError } : {})
    };
  }

  async inspectNow(): Promise<PlatformRuntimeDependencyHealthResponse> {
    if (this.inFlight) return this.inFlight;
    this.lastAttemptAt = this.now().toISOString();
    const run = this.health.inspect().then(
      (response) => {
        this.latest = response;
        this.lastSuccessAt = this.now().toISOString();
        this.consecutiveFailures = 0;
        this.lastError = undefined;
        this.observe(response);
        return response;
      },
      (error: unknown) => {
        this.consecutiveFailures += 1;
        this.lastError = safeMonitorErrorMessage(error);
        throw error;
      }
    );
    this.inFlight = run;
    try {
      return await run;
    } finally {
      if (this.inFlight === run) this.inFlight = undefined;
    }
  }

  private observe(response: PlatformRuntimeDependencyHealthResponse): void {
    for (const dependency of response.dependencies) {
      const observedPreviousStatus = this.lastStatuses.get(dependency.id);
      const previousStatus = observedPreviousStatus ?? "ready";
      this.lastStatuses.set(dependency.id, dependency.status);
      if (dependency.status === previousStatus) continue;
      if (!this.onTransition) continue;
      const notification = this.notificationTail.then(() => this.onTransition?.({ previousStatus, dependency }));
      this.notificationTail = notification.then(() => undefined, (error: unknown) => {
        this.logger.error("Failed to persist runtime dependency alert transition:", error);
      });
    }
  }
}

function safeMonitorErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message
    .replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+(?::[^\s/@]*)?@/giu, "$1****@")
    .replace(/[\r\n]+/gu, " ")
    .slice(0, 500);
}
