import type {PlatformAuthService} from "../../platform/identity/platform_auth.js";
import type {
  NotepadAiJobRecord,
  NotepadAiProgressEvent,
  NotepadAiProposal
} from "#shared/notepad-ai";
import type {
  PlatformNotepadAiJobPersistence,
  PlatformNotepadAiJobPersistenceScope
} from "./platform_notepad_ai_job_persistence.js";
import { retryNotepadAiJob, transitionNotepadAiJob } from "./platform_notepad_ai_job_model.js";
import type { PlatformNotepadAiPrincipalResolver } from "./platform_notepad_ai_job_access.js";

export interface PlatformNotepadAiJobWorkerResult {
  status: "idle" | "succeeded" | "retryScheduled" | "failed" | "canceled" | "leaseLost";
  job?: NotepadAiJobRecord;
}

export interface PlatformNotepadAiJobWorker {
  attachModelAuthorityCredentialResolver?(resolver:NonNullable<PlatformAuthService["resolveModelAuthorityCredential"]>):void;
  attachObjectSecurityPrincipalResolver?(resolver: PlatformNotepadAiPrincipalResolver): void;
  runOnce(input: {
    scope: PlatformNotepadAiJobPersistenceScope;
    workerId: string;
    leaseMs: number;
    now?: () => string;
  }): Promise<PlatformNotepadAiJobWorkerResult>;
}

export function createPlatformNotepadAiJobWorker(options: {
  persistence: PlatformNotepadAiJobPersistence;
  reauthorize(job: NotepadAiJobRecord): Promise<void>;
  beforeGenerate?(job: NotepadAiJobRecord): Promise<void>;
  generateProposal(
    job: NotepadAiJobRecord,
    hooks: { progress(event: NotepadAiProgressEvent): Promise<void> }
  ): Promise<NotepadAiProposal>;
  completeWithProposal(
    job: NotepadAiJobRecord,
    proposal: NotepadAiProposal,
    succeeded: NotepadAiJobRecord,
    expected: { updatedAt: string; leaseToken: string }
  ): Promise<boolean>;
  setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
}): PlatformNotepadAiJobWorker {
  return {
    async runOnce(input) {
      const now = input.now ?? (() => new Date().toISOString());
      let active = await options.persistence.claimNextJob(input.scope, {
        workerId: input.workerId,
        leaseMs: input.leaseMs,
        now: now()
      });
      if (!active) return { status: "idle" };
      const leaseToken = active.leaseToken!;
      const heartbeat = startNotepadAiJobLeaseHeartbeat({
        persistence: options.persistence,
        scope: input.scope,
        job: active,
        workerId: input.workerId,
        leaseToken,
        leaseMs: input.leaseMs,
        now,
        setTimer: options.setTimer,
        clearTimer: options.clearTimer,
        updateActive: (renewed) => { active = renewed; }
      });
      const persistProgress = async (progress: NotepadAiProgressEvent): Promise<void> => {
        await options.reauthorize(active!);
        await heartbeat.mutate(async () => {
          if (heartbeat.lostLease()) throw new NotepadAiJobLeaseLostError(active!.jobId);
          const next = { ...active!, progress, updatedAt: now() };
          const updated = await options.persistence.updateJob(input.scope, next, {
            updatedAt: active!.updatedAt,
            leaseToken
          });
          if (!updated) throw new NotepadAiJobLeaseLostError(active!.jobId);
          active = next;
        });
      };
      try {
        await options.reauthorize(active);
        await options.beforeGenerate?.(active);
        const proposal = await options.generateProposal(active, { progress: persistProgress });
        await heartbeat.stop();
        if (heartbeat.lostLease()) throw new NotepadAiJobLeaseLostError(active.jobId);
        await options.reauthorize(active);
        const current = await options.persistence.getJob(input.scope, active.jobId);
        if (!current || current.leaseToken !== leaseToken || current.cancellationRequestedAt) throw new NotepadAiJobLeaseLostError(active.jobId);
        const succeeded = transitionNotepadAiJob(active, "succeeded", now(), {
          proposalId: proposal.proposalId,
          progress: { phase: "complete", status: "completed", message: "Proposal is ready for review." }
        });
        if (!await options.completeWithProposal(active, proposal, succeeded, {
          updatedAt: active.updatedAt,
          leaseToken
        })) throw new NotepadAiJobLeaseLostError(active.jobId);
        return { status: "succeeded", job: succeeded };
      } catch (error) {
        await heartbeat.stop();
        const current = await options.persistence.getJob(input.scope, active.jobId);
        if (!current || current.status !== "running" || current.leaseToken !== leaseToken) {
          return { status: "leaseLost", ...(current ? { job: current } : {}) };
        }
        if (current.cancellationRequestedAt) {
          const canceled = transitionNotepadAiJob(current, "canceled", now(), {
            progress: { phase: "complete", status: "skipped", message: "Job canceled before proposal completion." }
          });
          const updated = await options.persistence.updateJob(input.scope, canceled, {
            updatedAt: current.updatedAt,
            leaseToken
          });
          return updated ? { status: "canceled", job: canceled } : { status: "leaseLost" };
        }
        const message = error instanceof Error ? error.message : String(error);
        if (current.attempt < (current.maxAttempts ?? 1)) {
          const retry = retryNotepadAiJob(current, now(), message);
          const updated = await options.persistence.updateJob(input.scope, retry, {
            updatedAt: current.updatedAt,
            leaseToken
          });
          return updated ? { status: "retryScheduled", job: retry } : { status: "leaseLost" };
        }
        const failed = transitionNotepadAiJob(current, "failed", now(), {
          error: message,
          progress: { phase: "error", status: "failed", message: "Durable Notepad AI job failed." }
        });
        const updated = await options.persistence.updateJob(input.scope, failed, {
          updatedAt: current.updatedAt,
          leaseToken
        });
        return updated ? { status: "failed", job: failed } : { status: "leaseLost" };
      }
    }
  };
}

interface NotepadAiJobLeaseHeartbeat {
  lostLease(): boolean;
  mutate<T>(task: () => Promise<T>): Promise<T>;
  stop(): Promise<void>;
}

function startNotepadAiJobLeaseHeartbeat(options: {
  persistence: PlatformNotepadAiJobPersistence;
  scope: PlatformNotepadAiJobPersistenceScope;
  job: NotepadAiJobRecord;
  workerId: string;
  leaseToken: string;
  leaseMs: number;
  now: () => string;
  setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
  updateActive(job: NotepadAiJobRecord): void;
}): NotepadAiJobLeaseHeartbeat {
  const leaseMs = Math.max(5_000, Math.min(options.leaseMs, 600_000));
  const heartbeatMs = Math.max(250, Math.min(10_000, Math.floor(leaseMs / 3)));
  const setTimer = options.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
  const clearTimer = options.clearTimer ?? ((timer) => clearTimeout(timer));
  let stopped = false;
  let lost = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let mutationTail: Promise<unknown> = Promise.resolve();

  const mutate = <T>(task: () => Promise<T>): Promise<T> => {
    const result = mutationTail.then(task);
    mutationTail = result.then(() => undefined, () => undefined);
    return result;
  };
  const schedule = (): void => {
    if (stopped || lost) return;
    timer = setTimer(() => {
      timer = undefined;
      void mutate(async () => {
        const renewed = await options.persistence.renewJobLease(options.scope, {
          jobId: options.job.jobId,
          workerId: options.workerId,
          leaseToken: options.leaseToken,
          leaseMs,
          now: options.now()
        });
        if (!renewed) {
          lost = true;
          return;
        }
        options.updateActive(renewed);
      }).catch(() => { lost = true; }).finally(schedule);
    }, heartbeatMs);
  };

  schedule();
  return {
    lostLease: () => lost,
    mutate,
    stop: async () => {
      stopped = true;
      if (timer) {
        clearTimer(timer);
        timer = undefined;
      }
      await mutationTail;
    }
  };
}

export class NotepadAiJobLeaseLostError extends Error {
  constructor(jobId: string) {
    super(`Notepad AI job lease lost: ${jobId}`);
    this.name = "NotepadAiJobLeaseLostError";
  }
}
