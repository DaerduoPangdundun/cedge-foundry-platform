import type {
  ActionAttachmentObjectAccessResolver,
  ActionAttachmentObjectReader,
  ActionAttachmentReconciliationResult,
  ActionAttachmentService
} from "./action_attachment_service.js";
import { logPlatformHttpError } from "../../http/platform_http_observability.js";

export interface ActionAttachmentCleanupSchedulerStatus {
  started: boolean;
  running: boolean;
  intervalMs: number;
  limit: number;
  ticks: number;
  completedTicks: number;
  emptyTicks: number;
  failedTicks: number;
  lastStartedAt?: string;
  lastFinishedAt?: string;
  lastError?: string;
  lastResult?: ActionAttachmentReconciliationResult;
}

export class ActionAttachmentCleanupScheduler {
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  private state: ActionAttachmentCleanupSchedulerStatus;

  constructor(
    private readonly attachments: ActionAttachmentService,
    private readonly objects: ActionAttachmentObjectReader,
    options: { intervalMs: number; limit: number }
  ) {
    this.state = {
      started: false,
      running: false,
      intervalMs: options.intervalMs,
      limit: options.limit,
      ticks: 0,
      completedTicks: 0,
      emptyTicks: 0,
      failedTicks: 0
    };
  }

  attachObjectAccessResolver(resolver: ActionAttachmentObjectAccessResolver): void {
    this.attachments.attachObjectAccessResolver(resolver);
  }

  start(): void {
    if (this.timer) return;
    this.state.started = true;
    this.timer = setInterval(() => {
      void this.tick();
    }, this.state.intervalMs);
    this.timer.unref?.();
    void this.tick();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    this.state.started = false;
  }

  status(): ActionAttachmentCleanupSchedulerStatus {
    return structuredClone(this.state);
  }

  async tick(): Promise<ActionAttachmentReconciliationResult | undefined> {
    if (this.running) return undefined;
    this.running = true;
    this.state.running = true;
    this.state.ticks += 1;
    this.state.lastStartedAt = new Date().toISOString();
    try {
      const result = await this.attachments.reconcileLinkedOrphans(this.objects, this.state.limit);
      this.state.completedTicks += 1;
      if (!result.scanned) this.state.emptyTicks += 1;
      this.state.lastResult = result;
      delete this.state.lastError;
      return result;
    } catch (error) {
      this.state.failedTicks += 1;
      this.state.lastError = error instanceof Error ? error.message : String(error);
      logPlatformHttpError(error, { event: "action_attachment_cleanup_tick_failed" });
      return undefined;
    } finally {
      this.state.lastFinishedAt = new Date().toISOString();
      this.state.running = false;
      this.running = false;
    }
  }
}
