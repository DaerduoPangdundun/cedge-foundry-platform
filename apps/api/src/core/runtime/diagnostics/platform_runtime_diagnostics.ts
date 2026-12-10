import type {
  PlatformRuntimeDiagnosticIssue,
  PlatformRuntimeDiagnosticSample,
  PlatformRuntimeDiagnosticStatus,
  PlatformRuntimeDiagnosticThresholds,
  PlatformRuntimeDiagnosticsResponse,
  PlatformRuntimeRequestDiagnosticContext
} from "#shared/runtime";
import { getHeapStatistics } from "node:v8";
import { envValue } from "../runtime_env.js";

export const PLATFORM_RUNTIME_DIAGNOSTIC_INTERVAL_MS_ENV_FLAG = "PLATFORM_RUNTIME_DIAGNOSTIC_INTERVAL_MS";
export const PLATFORM_RUNTIME_RSS_WARNING_MB_ENV_FLAG = "PLATFORM_RUNTIME_RSS_WARNING_MB";
export const PLATFORM_RUNTIME_RSS_CRITICAL_MB_ENV_FLAG = "PLATFORM_RUNTIME_RSS_CRITICAL_MB";
export const PLATFORM_RUNTIME_HEAP_WARNING_PERCENT_ENV_FLAG = "PLATFORM_RUNTIME_HEAP_WARNING_PERCENT";
export const PLATFORM_RUNTIME_HEAP_CRITICAL_PERCENT_ENV_FLAG = "PLATFORM_RUNTIME_HEAP_CRITICAL_PERCENT";
export const PLATFORM_RUNTIME_EVENT_LOOP_WARNING_MS_ENV_FLAG = "PLATFORM_RUNTIME_EVENT_LOOP_WARNING_MS";
export const PLATFORM_RUNTIME_EVENT_LOOP_CRITICAL_MS_ENV_FLAG = "PLATFORM_RUNTIME_EVENT_LOOP_CRITICAL_MS";

const DEFAULT_SAMPLE_INTERVAL_MS = 5_000;
const MAX_RETAINED_SAMPLES = 720;
const MAX_LIST_LIMIT = 200;
const MEBIBYTE = 1024 * 1024;

const DEFAULT_THRESHOLDS: PlatformRuntimeDiagnosticThresholds = {
  rssWarningBytes: 1_024 * MEBIBYTE,
  rssCriticalBytes: 1_536 * MEBIBYTE,
  heapWarningRatio: 0.75,
  heapCriticalRatio: 0.9,
  eventLoopLagWarningMs: 200,
  eventLoopLagCriticalMs: 1_000
};

export interface PlatformRuntimeDiagnosticMonitorOptions {
  sampleIntervalMs?: number;
  thresholds?: PlatformRuntimeDiagnosticThresholds;
  now?: () => Date;
  memoryUsage?: () => NodeJS.MemoryUsage;
  heapLimit?: () => number;
  uptime?: () => number;
  processId?: number;
  onStatusChange?: (change: PlatformRuntimeDiagnosticStatusChange) => Promise<void> | void;
}

export interface PlatformRuntimeDiagnosticStatusChange {
  previousStatus: PlatformRuntimeDiagnosticStatus;
  status: PlatformRuntimeDiagnosticStatus;
  sample: PlatformRuntimeDiagnosticSample;
  issues: PlatformRuntimeDiagnosticIssue[];
  requestContext?: PlatformRuntimeRequestDiagnosticContext;
}

function numericEnv(name: string, fallback: number): number {
  const raw = envValue(name)?.trim();
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function platformRuntimeDiagnosticMonitorOptionsFromEnv(): Pick<
  PlatformRuntimeDiagnosticMonitorOptions,
  "sampleIntervalMs" | "thresholds"
> {
  const sampleIntervalMs = Math.max(250, Math.trunc(numericEnv(
    PLATFORM_RUNTIME_DIAGNOSTIC_INTERVAL_MS_ENV_FLAG,
    DEFAULT_SAMPLE_INTERVAL_MS
  )));
  const thresholds: PlatformRuntimeDiagnosticThresholds = {
    rssWarningBytes: numericEnv(PLATFORM_RUNTIME_RSS_WARNING_MB_ENV_FLAG, 1_024) * MEBIBYTE,
    rssCriticalBytes: numericEnv(PLATFORM_RUNTIME_RSS_CRITICAL_MB_ENV_FLAG, 1_536) * MEBIBYTE,
    heapWarningRatio: numericEnv(PLATFORM_RUNTIME_HEAP_WARNING_PERCENT_ENV_FLAG, 75) / 100,
    heapCriticalRatio: numericEnv(PLATFORM_RUNTIME_HEAP_CRITICAL_PERCENT_ENV_FLAG, 90) / 100,
    eventLoopLagWarningMs: numericEnv(PLATFORM_RUNTIME_EVENT_LOOP_WARNING_MS_ENV_FLAG, 200),
    eventLoopLagCriticalMs: numericEnv(PLATFORM_RUNTIME_EVENT_LOOP_CRITICAL_MS_ENV_FLAG, 1_000)
  };
  validateThresholds(thresholds);
  return { sampleIntervalMs, thresholds };
}

function validateThresholds(thresholds: PlatformRuntimeDiagnosticThresholds): void {
  if (thresholds.rssWarningBytes >= thresholds.rssCriticalBytes) {
    throw new Error("runtime RSS warning threshold must be lower than the critical threshold");
  }
  if (
    thresholds.heapWarningRatio <= 0 || thresholds.heapCriticalRatio > 1 ||
    thresholds.heapWarningRatio >= thresholds.heapCriticalRatio
  ) {
    throw new Error("runtime heap thresholds must be ordered ratios within (0, 1]");
  }
  if (thresholds.eventLoopLagWarningMs >= thresholds.eventLoopLagCriticalMs) {
    throw new Error("runtime event-loop warning threshold must be lower than the critical threshold");
  }
}

function issue(
  code: PlatformRuntimeDiagnosticIssue["code"],
  value: number,
  warningThreshold: number,
  criticalThreshold: number
): PlatformRuntimeDiagnosticIssue | undefined {
  if (value >= criticalThreshold) return { code, severity: "critical", value, threshold: criticalThreshold };
  if (value >= warningThreshold) return { code, severity: "warning", value, threshold: warningThreshold };
  return undefined;
}

function diagnosticIssues(
  sample: PlatformRuntimeDiagnosticSample,
  thresholds: PlatformRuntimeDiagnosticThresholds
): PlatformRuntimeDiagnosticIssue[] {
  return [
    issue("rss_high", sample.rssBytes, thresholds.rssWarningBytes, thresholds.rssCriticalBytes),
    issue("heap_utilization_high", sample.heapUtilization, thresholds.heapWarningRatio, thresholds.heapCriticalRatio),
    issue("event_loop_lag_high", sample.eventLoopLagMs, thresholds.eventLoopLagWarningMs, thresholds.eventLoopLagCriticalMs)
  ].filter((value): value is PlatformRuntimeDiagnosticIssue => value !== undefined);
}

function diagnosticStatus(issues: PlatformRuntimeDiagnosticIssue[]): PlatformRuntimeDiagnosticStatus {
  if (issues.some((item) => item.severity === "critical")) return "critical";
  if (issues.length) return "warning";
  return "healthy";
}

export class PlatformRuntimeDiagnosticMonitor {
  private readonly sampleIntervalMs: number;
  private readonly thresholds: PlatformRuntimeDiagnosticThresholds;
  private readonly now: () => Date;
  private readonly memoryUsage: () => NodeJS.MemoryUsage;
  private readonly heapLimit: () => number;
  private readonly uptime: () => number;
  private readonly processId: number;
  private readonly onStatusChange: PlatformRuntimeDiagnosticMonitorOptions["onStatusChange"];
  private readonly samples: PlatformRuntimeDiagnosticSample[] = [];
  private timer: NodeJS.Timeout | undefined;
  private nextExpectedAt = 0;
  private lastStatus: PlatformRuntimeDiagnosticStatus | undefined;
  private notificationTail: Promise<void> = Promise.resolve();

  constructor(options: PlatformRuntimeDiagnosticMonitorOptions = {}) {
    this.sampleIntervalMs = options.sampleIntervalMs ?? DEFAULT_SAMPLE_INTERVAL_MS;
    this.thresholds = options.thresholds ?? DEFAULT_THRESHOLDS;
    this.now = options.now ?? (() => new Date());
    this.memoryUsage = options.memoryUsage ?? (() => process.memoryUsage());
    this.heapLimit = options.heapLimit ?? (() => getHeapStatistics().heap_size_limit);
    this.uptime = options.uptime ?? (() => process.uptime());
    this.processId = options.processId ?? process.pid;
    this.onStatusChange = options.onStatusChange;
    validateThresholds(this.thresholds);
  }

  start(): void {
    if (this.timer) return;
    this.collect();
    this.nextExpectedAt = this.now().getTime() + this.sampleIntervalMs;
    this.timer = setInterval(() => {
      const observedAt = this.now().getTime();
      this.collect(Math.max(0, observedAt - this.nextExpectedAt), new Date(observedAt));
      this.nextExpectedAt = observedAt + this.sampleIntervalMs;
    }, this.sampleIntervalMs);
    this.timer.unref();
  }

  async stop(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    await this.notificationTail;
  }

  collect(eventLoopLagMs = 0, sampledAt = this.now()): PlatformRuntimeDiagnosticSample {
    const memory = this.memoryUsage();
    const heapLimitBytes = this.heapLimit();
    const sample: PlatformRuntimeDiagnosticSample = {
      sampledAt: sampledAt.toISOString(),
      processId: this.processId,
      uptimeSeconds: Math.max(0, this.uptime()),
      rssBytes: memory.rss,
      heapUsedBytes: memory.heapUsed,
      heapTotalBytes: memory.heapTotal,
      heapLimitBytes,
      heapUtilization: heapLimitBytes > 0 ? memory.heapUsed / heapLimitBytes : 0,
      externalBytes: memory.external,
      arrayBuffersBytes: memory.arrayBuffers,
      eventLoopLagMs
    };
    this.samples.push(sample);
    if (this.samples.length > MAX_RETAINED_SAMPLES) this.samples.splice(0, this.samples.length - MAX_RETAINED_SAMPLES);
    this.observeStatus(sample);
    return sample;
  }

  snapshot(limit = 30): PlatformRuntimeDiagnosticsResponse {
    const current = this.samples.at(-1) ?? this.collect();
    const issues = diagnosticIssues(current, this.thresholds);
    const boundedLimit = Math.min(MAX_LIST_LIMIT, Math.max(1, Math.trunc(limit)));
    return {
      ok: true,
      kind: "platform_runtime_diagnostics",
      generatedAt: this.now().toISOString(),
      status: diagnosticStatus(issues),
      sampleIntervalMs: this.sampleIntervalMs,
      thresholds: { ...this.thresholds },
      current,
      samples: this.samples.slice(-boundedLimit).reverse(),
      issues
    };
  }

  private observeStatus(sample: PlatformRuntimeDiagnosticSample): void {
    const issues = diagnosticIssues(sample, this.thresholds);
    const status = diagnosticStatus(issues);
    const previousStatus = this.lastStatus;
    this.lastStatus = status;
    if (!this.onStatusChange) return;
    if (previousStatus === undefined && status === "healthy") return;
    if (previousStatus === status) return;
    const change: PlatformRuntimeDiagnosticStatusChange = {
      previousStatus: previousStatus ?? "healthy",
      status,
      sample,
      issues
    };
    const notification = this.notificationTail.then(() => this.onStatusChange?.(change));
    this.notificationTail = notification.then(() => undefined, (error: unknown) => {
      console.error("Failed to persist runtime diagnostic alert transition:", error);
    });
  }
}
