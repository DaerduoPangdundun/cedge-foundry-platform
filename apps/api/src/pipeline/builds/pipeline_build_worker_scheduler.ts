import type { ResolvedPlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";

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
  private active?: Promise<void>;
  private cursor = 0;
  private stopped = false;
  private ticks = 0;
  private processed = 0;
  private failures = 0;
  readonly intervalMs: number;
  readonly maxJobsPerTick: number;
  constructor(private readonly builds: PipelineBuildWorker, private readonly options: PipelineBuildWorkerOptions) {
    this.intervalMs = options.intervalMs ?? 1000;
    this.maxJobsPerTick = options.maxJobsPerTick ?? 5;
    if (!Number.isSafeInteger(this.intervalMs) || this.intervalMs < 100 || this.intervalMs > 3600000
      || !Number.isSafeInteger(this.maxJobsPerTick) || this.maxJobsPerTick < 1 || this.maxJobsPerTick > 100
      || !options.tenants.length || options.tenants.length > 100
      || options.tenants.some(tenant => !tenant.organizationId?.trim() || !tenant.spaceId?.trim())) throw new Error("Invalid Pipeline build worker configuration");
  }
  start(): void {
    if (this.timer) return;
    this.stopped = false;
    this.timer = setInterval(() => { void this.tick(); }, this.intervalMs); this.timer.unref(); void this.tick();
  }
  stop(): void { this.stopped = true; if (this.timer) clearInterval(this.timer); this.timer = undefined; }
  async close(): Promise<void> { this.stop(); await this.active; }
  tick(): Promise<void> {
    if (this.active) return this.active;
    if (this.stopped || !this.options.ready()) return Promise.resolve();
    const current = this.run(); this.active = current;
    void current.finally(() => { if (this.active === current) this.active = undefined; }); return current;
  }
  private async run(): Promise<void> {
    this.ticks++;
    try {
      for (let index = 0; index < this.maxJobsPerTick && !this.stopped && this.options.ready(); index++) {
        const tenant = this.options.tenants[this.cursor++ % this.options.tenants.length]!;
        if (await this.builds.runOnce(tenant, this.options.workerId)) this.processed++;
      }
    } catch { this.failures++; try { this.options.onError?.(); } catch { /* Logging cannot break lease recovery. */ } }
  }
  status() { return { started: Boolean(this.timer), active: Boolean(this.active), intervalMs: this.intervalMs,
    maxJobsPerTick: this.maxJobsPerTick, tenants: this.options.tenants.length, ticks: this.ticks, processed: this.processed, failures: this.failures }; }
}
