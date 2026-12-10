import type { PlatformWriteExecutionOptions, PlatformWriteExecutionService } from "../../core/runtime/platform_runtime_services.js";

export type WriteOutboxScope = { organizationId: string; spaceId: string; projectId: string };

const MAX_CONCURRENT_PROJECTS = 4;

type ProjectWork = (scope: WriteOutboxScope, signal: AbortSignal) => Promise<void>;
type WorkKind = "outbox" | "automation";

export function writeOutboxScopes(value: string | undefined): WriteOutboxScope[] {
  if (!value?.trim()) return [];
  const parsed: unknown = JSON.parse(value);
  if (!Array.isArray(parsed) || parsed.length > 100) throw new Error("Write outbox scopes must be an array of at most 100 projects");
  const seen = new Set<string>();
  return parsed.map(item => {
    if (!item || typeof item !== "object" || Array.isArray(item)
      || Object.keys(item).some(key => !["organizationId", "spaceId", "projectId"].includes(key))) throw new Error("Invalid write outbox scope");
    const scope = item as WriteOutboxScope;
    for (const key of ["organizationId", "spaceId", "projectId"] as const) {
      if (typeof scope[key] !== "string" || !scope[key].trim() || scope[key] !== scope[key].trim()) throw new Error(`Write outbox scope requires ${key}`);
    }
    const identity = JSON.stringify([scope.organizationId, scope.spaceId, scope.projectId]);
    if (seen.has(identity)) throw new Error("Duplicate write outbox scope");
    seen.add(identity);
    return { ...scope };
  });
}

/** Polls durable writes independently of the automations that enqueue new work. */
export class WriteOutboxScheduler {
  private timer?: ReturnType<typeof setInterval>;
  private active?: Promise<void>;
  private controller?: AbortController;
  private readonly pools: ProjectWorkPool[];
  private state = { ticks: 0, failures: 0, processed: 0, lastFinishedAt: "" };
  constructor(
    executions: PlatformWriteExecutionService,
    private readonly scopes: WriteOutboxScope[],
    resolvePrincipal: NonNullable<PlatformWriteExecutionOptions["resolvePrincipal"]>,
    onError: (error: unknown, context: { scope: WriteOutboxScope; kind: WorkKind }) => void,
    private readonly intervalMs = 5000,
    runAutomation?: ProjectWork,
  ) {
    const drainOutbox = executions.drainOutbox?.bind(executions);
    if (!drainOutbox) throw new Error("Write outbox execution service is unavailable");
    if (!Number.isFinite(intervalMs) || intervalMs < 1000) throw new Error("Write outbox interval must be at least 1000ms");
    this.scopes = writeOutboxScopes(JSON.stringify(scopes));
    const pool = (kind: WorkKind, work: ProjectWork) => new ProjectWorkPool(async (scope, signal) => {
      try {
        await work(scope, signal);
      } catch (error) {
        if (!signal.aborted || error !== signal.reason) {
          this.state.failures++;
          onError(error, { scope, kind });
        }
      } finally {
        this.state.lastFinishedAt = new Date().toISOString();
      }
    });
    this.pools = [pool("outbox", async (scope, signal) => {
      const result = await drainOutbox({ limit: 20 }, scope, { signal, resolvePrincipal });
      this.state.processed += result.summary.processed;
    })];
    if (runAutomation) this.pools.push(pool("automation", runAutomation));
  }
  start(): void {
    if (this.timer || !this.scopes.length || this.controller?.signal.aborted) return;
    this.timer = setInterval(() => this.scheduleProjects(), this.intervalMs);
    this.timer.unref?.();
    this.scheduleProjects();
  }
  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    const controller = this.controller;
    controller?.abort();
    for (const pool of this.pools) pool.cancelQueued();
    await Promise.allSettled(this.pools.flatMap(pool => pool.pending()));
    if (this.controller === controller) this.controller = undefined;
  }
  status() { return { ...this.state, started: Boolean(this.timer), running: this.pools.some(pool => pool.hasWork()), projects: this.scopes.length }; }
  tick(): Promise<void> {
    if (this.active) return this.active;
    this.scheduleProjects();
    this.active = Promise.all(this.pools.flatMap(pool => pool.pending())).then(() => undefined).finally(() => { this.active = undefined; });
    return this.active;
  }
  private scheduleProjects(): void {
    const signal = (this.controller ??= new AbortController()).signal;
    if (signal.aborted) return;
    this.state.ticks++;
    for (const pool of this.pools) pool.schedule(this.scopes, signal);
  }
}

type QueuedProject = {
  scope: WriteOutboxScope;
  promise: Promise<void>;
  resolve: () => void;
  reject: (reason: unknown) => void;
};

class ProjectWorkPool {
  private readonly projectWork = new Map<WriteOutboxScope, Promise<void>>();
  private readonly queued: QueuedProject[] = [];
  private running = 0;

  constructor(private readonly run: ProjectWork) {}

  pending(): Promise<void>[] { return [...this.projectWork.values()]; }
  hasWork(): boolean { return this.projectWork.size > 0; }

  cancelQueued(): void {
    for (const project of this.queued.splice(0)) {
      this.projectWork.delete(project.scope);
      project.resolve();
    }
  }

  schedule(scopes: readonly WriteOutboxScope[], signal: AbortSignal): void {
    for (const scope of scopes) {
      if (this.projectWork.has(scope)) continue;
      let resolve!: QueuedProject["resolve"];
      let reject!: QueuedProject["reject"];
      const promise = new Promise<void>((resolvePromise, rejectPromise) => {
        resolve = resolvePromise;
        reject = rejectPromise;
      });
      const project: QueuedProject = { scope, promise, resolve, reject };
      this.projectWork.set(scope, project.promise);
      this.queued.push(project);
      // Timer-driven callers do not await a batch. Explicit tick callers still see failures.
      void project.promise.catch(() => undefined);
    }
    this.startQueuedProjects(signal);
  }
  private startQueuedProjects(signal: AbortSignal): void {
    while (!signal.aborted && this.running < MAX_CONCURRENT_PROJECTS && this.queued.length) {
      const project = this.queued.shift()!;
      this.running++;
      void this.run(project.scope, AbortSignal.any([signal])).finally(() => {
        this.projectWork.delete(project.scope);
        this.running--;
        this.startQueuedProjects(signal);
      }).then(project.resolve, project.reject);
    }
  }
}
