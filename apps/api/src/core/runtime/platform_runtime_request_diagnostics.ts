import type {
  PlatformRuntimeRequestDiagnostic,
  PlatformRuntimeRequestDiagnosticContext
} from "#shared/runtime";

const MEBIBYTE = 1024 * 1024;
const IGNORED_DIAGNOSTIC_PATHS = new Set([
  "/api/runtime/diagnostics",
  "/api/runtime/diagnostic-alerts"
]);
const NOOP_REQUEST_DIAGNOSTIC_HANDLE: PlatformRuntimeRequestDiagnosticHandle = { end() {} };

interface MemorySnapshot {
  rss: number;
  heapUsed: number;
}

interface ActiveRequest {
  requestId: string;
  method: string;
  pathname: string;
  startedAt: Date;
  memory: MemorySnapshot;
}

export interface PlatformRuntimeRequestDiagnosticsOptions {
  now?: () => Date;
  memoryUsage?: () => MemorySnapshot;
  slowRequestMs?: number;
  memoryGrowthBytes?: number;
  maxRecentRequests?: number;
  processId?: number;
}

export interface PlatformRuntimeRequestDiagnosticHandle {
  end(statusCode?: number): void;
}

export class PlatformRuntimeRequestDiagnostics {
  private readonly now: () => Date;
  private readonly memoryUsage: () => MemorySnapshot;
  private readonly slowRequestMs: number;
  private readonly memoryGrowthBytes: number;
  private readonly maxRecentRequests: number;
  private readonly processId: number;
  private readonly active = new Map<string, ActiveRequest>();
  private readonly recentHighCost: PlatformRuntimeRequestDiagnostic[] = [];
  private nextRequestId = 0;

  constructor(options: PlatformRuntimeRequestDiagnosticsOptions = {}) {
    this.now = options.now ?? (() => new Date());
    this.memoryUsage = options.memoryUsage ?? (() => process.memoryUsage());
    this.slowRequestMs = positiveInteger(options.slowRequestMs, 500);
    this.memoryGrowthBytes = positiveInteger(options.memoryGrowthBytes, 64 * MEBIBYTE);
    this.maxRecentRequests = positiveInteger(options.maxRecentRequests, 50);
    this.processId = options.processId ?? process.pid;
  }

  begin(method: string, pathname: string): PlatformRuntimeRequestDiagnosticHandle {
    const normalizedPathname = diagnosticPathname(pathname);
    if (IGNORED_DIAGNOSTIC_PATHS.has(normalizedPathname)) return NOOP_REQUEST_DIAGNOSTIC_HANDLE;
    const requestId = `${this.processId}-${++this.nextRequestId}`;
    const request: ActiveRequest = {
      requestId,
      method: method.toUpperCase(),
      pathname: normalizedPathname,
      startedAt: this.now(),
      memory: this.memoryUsage()
    };
    this.active.set(requestId, request);
    let ended = false;
    return {
      end: (statusCode?: number) => {
        if (ended) return;
        ended = true;
        this.finish(request, statusCode);
      }
    };
  }

  recordRejected(method: string, pathname: string, statusCode = 429): void {
    const normalizedPathname = diagnosticPathname(pathname);
    if (IGNORED_DIAGNOSTIC_PATHS.has(normalizedPathname)) return;
    const timestamp = this.now().toISOString();
    this.recentHighCost.push({
      requestId: `${this.processId}-${++this.nextRequestId}`,
      method: method.toUpperCase(),
      pathname: normalizedPathname,
      startedAt: timestamp,
      durationMs: 0,
      statusCode,
      rssDeltaBytes: 0,
      heapUsedDeltaBytes: 0
    });
    this.trimRecentRequests();
  }

  snapshot(): PlatformRuntimeRequestDiagnosticContext {
    const now = this.now().getTime();
    return {
      activeRequests: [...this.active.values()].map((request) => ({
        requestId: request.requestId,
        method: request.method,
        pathname: request.pathname,
        startedAt: request.startedAt.toISOString(),
        durationMs: Math.max(0, now - request.startedAt.getTime())
      })),
      recentHighCostRequests: this.recentHighCost.map((request) => ({ ...request }))
    };
  }

  private finish(request: ActiveRequest, statusCode: number | undefined): void {
    this.active.delete(request.requestId);
    const completedAt = this.now();
    const memory = this.memoryUsage();
    const diagnostic: PlatformRuntimeRequestDiagnostic = {
      requestId: request.requestId,
      method: request.method,
      pathname: request.pathname,
      startedAt: request.startedAt.toISOString(),
      durationMs: Math.max(0, completedAt.getTime() - request.startedAt.getTime()),
      ...(statusCode === undefined ? {} : { statusCode }),
      rssDeltaBytes: memory.rss - request.memory.rss,
      heapUsedDeltaBytes: memory.heapUsed - request.memory.heapUsed
    };
    if (
      diagnostic.durationMs < this.slowRequestMs &&
      (diagnostic.rssDeltaBytes ?? 0) < this.memoryGrowthBytes &&
      (diagnostic.heapUsedDeltaBytes ?? 0) < this.memoryGrowthBytes
    ) return;
    this.recentHighCost.push(diagnostic);
    this.trimRecentRequests();
  }

  private trimRecentRequests(): void {
    if (this.recentHighCost.length > this.maxRecentRequests) {
      this.recentHighCost.splice(0, this.recentHighCost.length - this.maxRecentRequests);
    }
  }
}

export function diagnosticPathname(pathname: string): string {
  const withoutQuery = pathname.split("?", 1)[0] || "/";
  return withoutQuery.startsWith("/") ? withoutQuery : `/${withoutQuery}`;
}

function positiveInteger(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : fallback;
}
