import type { ResolvedPlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { WorkerTick } from "../../core/runtime/lifecycle/worker_tick.js";

interface PipelineBuildWorker { runOnce(tenant: ResolvedPlatformTenantScope, workerId?: string): Promise<unknown | null> }
export interface PipelineBuildWorkerOptions {
  tenants: ResolvedPlatformTenantScope[];
  workerId: string;
  ready(): boolean;
  intervalMs?: number;
  maxJobsPerTick?: number;
  onError?(): void;
}

/** Timer ownership belongs to runtime composition; native leases and execution stay in the build service. */
export class PipelineBuildWorkerScheduler {
  private timer?: ReturnType<typeof setInterval>;
  private readonly batch: WorkerTick<ResolvedPlatformTenantScope>;
  private generation = 0;
  private closed = false;
  private stopped = false;
  private ticks = 0;
  private failures = 0;
  private lastStartedAt?: string;
  private lastFinishedAt?: string;
  private lastError?: string;
  readonly intervalMs: number;
  readonly maxJobsPerTick: number;
  constructor(private readonly builds: PipelineBuildWorker, private readonly options: PipelineBuildWorkerOptions) {
    this.intervalMs = options.intervalMs ?? 1000;
    this.maxJobsPerTick = options.maxJobsPerTick ?? 5;
    if (!Number.isSafeInteger(this.intervalMs) || this.intervalMs < 100 || this.intervalMs > 3600000
      || !Number.isSafeInteger(this.maxJobsPerTick) || this.maxJobsPerTick < 1 || this.maxJobsPerTick > 100
      || !options.tenants.length || options.tenants.length > 100 || !options.workerId.trim()
      || options.tenants.some(tenant => !tenant.organizationId?.trim() || !tenant.spaceId?.trim())) throw new Error("Invalid Pipeline build worker configuration");
    this.batch = new WorkerTick(options.tenants);
  }
  start(): void {
    if (this.closed) throw new Error("The Pipeline build worker has been closed");
    if (this.timer) return;
    this.stopped = false;
    this.timer = setInterval(() => { void this.tick(); }, this.intervalMs); this.timer.unref(); void this.tick();
  }
  stop(): void {
    this.stopped = true;
    this.generation++;
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }
  async close(): Promise<void> {
    this.closed = true;
    this.stop();
    await this.batch.active;
  }
  tick(): Promise<void> {
    return this.batch.run(() => this.run(this.generation));
  }
  private canClaim(generation: number): boolean {
    if (this.stopped || generation !== this.generation) return false;
    if (!this.options.ready()) {
      if (this.timer) this.lastError = "Pipeline build worker is waiting for runtime dependencies";
      return false;
    }
    return generation === this.generation;
  }
  private async run(generation: number): Promise<void> {
    let started = false;
    try {
      if (!this.canClaim(generation)) return;
      started = true;
      this.ticks++;
      this.lastStartedAt = new Date().toISOString();
      this.lastError = undefined;
      await this.batch.poll(this.maxJobsPerTick, () => this.canClaim(generation),
        tenant => this.builds.runOnce(tenant, this.options.workerId));
    } catch {
      this.lastError = "Pipeline build worker tick failed";
      this.failures++;
      try { this.options.onError?.(); } catch { /* Logging cannot break lease recovery. */ }
    } finally {
      if (started) this.lastFinishedAt = new Date().toISOString();
    }
  }
  status() { return { started: Boolean(this.timer), active: Boolean(this.batch.active), intervalMs: this.intervalMs,
    maxJobsPerTick: this.maxJobsPerTick, tenants: this.batch.tenants.length, ticks: this.ticks, processed: this.batch.processed, failures: this.failures,
    lastStartedAt: this.lastStartedAt, lastFinishedAt: this.lastFinishedAt, lastError: this.lastError }; }
}
