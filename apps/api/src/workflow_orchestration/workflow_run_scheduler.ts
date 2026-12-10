import type { PlatformExecutionCursor } from "../platform/executions/platform_execution_kernel.js";
import type { WorkflowProjectScope } from "./workflow_catalog_service.js";
import type { WorkflowRunStore } from "./workflow_run_store.js";
import type { WorkflowRunWorker } from "./workflow_run_worker.js";
import { workflowActor } from "./workflow_run_model.js";

export interface WorkflowSchedulerTenant { organizationId: string; spaceId: string }
export function workflowSchedulerTenants(value: string | undefined, fallback: WorkflowSchedulerTenant): WorkflowSchedulerTenant[] {
  const parsed: unknown = value === undefined ? [fallback] : JSON.parse(value);
  if (!Array.isArray(parsed) || parsed.length > 100) throw new Error("Workflow scheduler tenants must be an array of at most 100 scopes");
  const seen = new Set<string>();
  return parsed.map(item => {
    if (!item || typeof item !== "object" || Array.isArray(item) || Object.keys(item).some(key => !["organizationId", "spaceId"].includes(key))) throw new Error("Invalid workflow scheduler tenant");
    const tenant = item as WorkflowSchedulerTenant;
    workflowActor(tenant.organizationId); workflowActor(tenant.spaceId);
    const key = JSON.stringify([tenant.organizationId, tenant.spaceId]);
    if (seen.has(key)) throw new Error("Duplicate workflow scheduler tenant");
    seen.add(key); return { organizationId: tenant.organizationId, spaceId: tenant.spaceId };
  });
}

/** Discovers durable heads; browser requests never start timers or drive pending work. */
export class WorkflowRunScheduler {
  private timer?: ReturnType<typeof setInterval>;
  private scan?: Promise<void>;
  private stopping = true;
  private readonly active = new Map<string, { controller: AbortController; promise: Promise<void> }>();
  private readonly cursors = new Map<string, PlatformExecutionCursor>();
  private readonly tenants: WorkflowSchedulerTenant[];
  private round = 0;
  private state = { ticks: 0, failures: 0, processed: 0, lastFinishedAt: "" };
  private readonly intervalMs: number;
  private readonly concurrency: number;
  constructor(private readonly store: Pick<WorkflowRunStore, "discover">, private readonly worker: Pick<WorkflowRunWorker, "drain">, tenants: WorkflowSchedulerTenant[], private readonly onError: (error: unknown) => void, options: { intervalMs?: number; concurrency?: number } = {}) {
    this.tenants = workflowSchedulerTenants(JSON.stringify(tenants), { organizationId: "unused", spaceId: "unused" });
    this.intervalMs = options.intervalMs ?? 1000; this.concurrency = options.concurrency ?? 4;
    if (!Number.isInteger(this.intervalMs) || this.intervalMs < 100 || this.intervalMs > 60_000 || !Number.isInteger(this.concurrency) || this.concurrency < 1 || this.concurrency > 32) throw new Error("Invalid workflow scheduler limits");
  }
  supports(scope: WorkflowProjectScope): boolean { return Boolean(this.timer) && !this.stopping && this.tenants.some(tenant => tenant.organizationId === scope.organizationId && tenant.spaceId === scope.spaceId); }
  start(): void {
    if (this.timer || !this.tenants.length) return;
    this.stopping = false;
    this.timer = setInterval(() => { void this.tick(); }, this.intervalMs); this.timer.unref?.();
    void this.tick();
  }
  async stop(): Promise<void> {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer); this.timer = undefined;
    for (const task of this.active.values()) task.controller.abort();
    await this.scan;
    for (const task of this.active.values()) task.controller.abort();
    await Promise.allSettled([...this.active.values()].map(task => task.promise));
  }
  status() { return { ...this.state, started: Boolean(this.timer), scanning: Boolean(this.scan), active: this.active.size, tenants: this.tenants.length }; }
  tick(): Promise<void> {
    if (this.scan) return this.scan;
    if (this.stopping) return Promise.resolve();
    this.scan = this.run().catch(error => this.failed(error)).finally(() => { this.scan = undefined; });
    return this.scan;
  }
  private async run(): Promise<void> {
    this.state.ticks++;
    const scopes = this.tenants.flatMap(tenant => (["ready", "retry_wait", "invoking", "waiting_native", "cancel_requested"] as const).map(status => ({ tenant, status })));
    const first = this.round++ % scopes.length;
    for (let offset = 0; offset < scopes.length && !this.stopping && this.active.size < this.concurrency; offset++) {
      const { tenant, status } = scopes[(first + offset) % scopes.length], cursorKey = JSON.stringify([tenant.organizationId, tenant.spaceId, status]);
      const page = await this.store.discover(tenant, status, this.cursors.get(cursorKey));
      if (this.stopping) break;
      let visited = 0;
      for (const candidate of page.candidates) {
        if (this.stopping || this.active.size >= this.concurrency) break;
        this.cursors.set(cursorKey, candidate.cursor); visited++;
        const scope = { ...tenant, projectId: candidate.projectId }, key = JSON.stringify([scope.organizationId, scope.spaceId, scope.projectId, candidate.runId]);
        if (this.active.has(key)) continue;
        const controller = new AbortController();
        const promise = Promise.resolve().then(() => this.worker.drain(scope, candidate.runId, controller.signal))
          .then(result => { if (result.stop !== "unclaimed") this.state.processed++; }, error => this.failed(error))
          .finally(() => { this.active.delete(key); });
        this.active.set(key, { controller, promise });
      }
      if (visited === page.candidates.length && !page.nextCursor) this.cursors.delete(cursorKey);
    }
    this.state.lastFinishedAt = new Date().toISOString();
  }
  private failed(error: unknown) { this.state.failures++; try { this.onError(error); } catch { /* diagnostic hooks must not strand pending work */ } }
}
