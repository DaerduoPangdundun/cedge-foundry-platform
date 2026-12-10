import type {PlatformAuthService} from "../../platform/identity/platform_auth.js";
import type { PlatformNotepadAiJobPersistenceScope } from "./platform_notepad_ai_job_persistence.js";
import type { PlatformNotepadAiJobWorker, PlatformNotepadAiJobWorkerResult } from "./platform_notepad_ai_job_worker.js";
import type { PlatformNotepadAiPrincipalResolver } from "./platform_notepad_ai_job_access.js";

export interface PlatformNotepadAiJobScheduler {
  attachModelAuthorityCredentialResolver?(resolver:NonNullable<PlatformAuthService["resolveModelAuthorityCredential"]>):void;
  attachObjectSecurityPrincipalResolver?(resolver: PlatformNotepadAiPrincipalResolver): void;
  start(): void;
  stop(): void;
  runOnce(): Promise<PlatformNotepadAiJobWorkerResult>;
  status(): {
    started: boolean;
    running: boolean;
    intervalMs: number;
    leaseMs: number;
    ticks: number;
    completedTicks: number;
    emptyTicks: number;
    failedTicks: number;
    lastStartedAt?: string;
    lastFinishedAt?: string;
    lastError?: string;
  };
}

export function createPlatformNotepadAiJobScheduler(options: {
  worker: PlatformNotepadAiJobWorker;
  scope: PlatformNotepadAiJobPersistenceScope;
  workerId: string;
  intervalMs: number;
  leaseMs: number;
  logger?: Pick<Console, "warn">;
  setTimer?: (callback: () => void, ms: number) => { unref?: () => void };
  clearTimer?: (timer: { unref?: () => void }) => void;
}): PlatformNotepadAiJobScheduler {
  const intervalMs = Math.max(1_000, Math.min(options.intervalMs, 3_600_000));
  const leaseMs = Math.max(5_000, Math.min(options.leaseMs, 600_000));
  const setTimer = options.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
  const clearTimer = options.clearTimer ?? ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
  const logger = options.logger ?? console;
  let started = false;
  let running = false;
  let timer: { unref?: () => void } | undefined;
  let ticks = 0;
  let completedTicks = 0;
  let emptyTicks = 0;
  let failedTicks = 0;
  let lastStartedAt: string | undefined;
  let lastFinishedAt: string | undefined;
  let lastError: string | undefined;

  async function runOnce(): Promise<PlatformNotepadAiJobWorkerResult> {
    if (running) return { status: "idle" };
    running = true;
    ticks += 1;
    lastStartedAt = new Date().toISOString();
    try {
      const result = await options.worker.runOnce({ scope: options.scope, workerId: options.workerId, leaseMs });
      if (result.status === "idle") {
        emptyTicks += 1;
        lastError = undefined;
      } else if (result.status === "failed" || result.status === "leaseLost") {
        failedTicks += 1;
        lastError = result.job?.error ?? `Notepad AI job worker returned ${result.status}.`;
      } else {
        completedTicks += 1;
        lastError = undefined;
      }
      return result;
    } catch (error) {
      failedTicks += 1;
      lastError = error instanceof Error ? error.message : String(error);
      logger.warn(`[notepad-ai-job-scheduler] ${lastError}`);
      throw error;
    } finally {
      lastFinishedAt = new Date().toISOString();
      running = false;
    }
  }

  function scheduleNext(): void {
    if (!started || timer) return;
    timer = setTimer(() => {
      timer = undefined;
      void runOnce().catch(() => undefined).finally(scheduleNext);
    }, intervalMs);
    timer.unref?.();
  }

  return {
    attachModelAuthorityCredentialResolver:(resolver:NonNullable<PlatformAuthService["resolveModelAuthorityCredential"]>)=>{if(!options.worker.attachModelAuthorityCredentialResolver)throw new Error("Notepad canonical resolver port is unavailable");options.worker.attachModelAuthorityCredentialResolver(resolver);},
    attachObjectSecurityPrincipalResolver: (resolver) => {
      if (!options.worker.attachObjectSecurityPrincipalResolver) {
        throw new Error("Notepad AI job principal refresh is unavailable");
      }
      options.worker.attachObjectSecurityPrincipalResolver(resolver);
    },
    start: () => { if (!started) { started = true; scheduleNext(); } },
    stop: () => { started = false; if (timer) { clearTimer(timer); timer = undefined; } },
    runOnce,
    status: () => ({
      started,
      running,
      intervalMs,
      leaseMs,
      ticks,
      completedTicks,
      emptyTicks,
      failedTicks,
      ...(lastStartedAt ? { lastStartedAt } : {}),
      ...(lastFinishedAt ? { lastFinishedAt } : {}),
      ...(lastError ? { lastError } : {})
    })
  };
}
