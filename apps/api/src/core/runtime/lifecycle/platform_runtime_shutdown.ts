import { envValue } from "../runtime_env.js";

export const PLATFORM_SHUTDOWN_TIMEOUT_MS_ENV_FLAG = "PLATFORM_SHUTDOWN_TIMEOUT_MS";
export const DEFAULT_PLATFORM_SHUTDOWN_TIMEOUT_MS = 30_000;
const MIN_PLATFORM_SHUTDOWN_TIMEOUT_MS = 1_000;
const MAX_PLATFORM_SHUTDOWN_TIMEOUT_MS = 120_000;

export type PlatformRuntimeLifecycleState = "starting" | "ready" | "draining" | "stopped" | "failed";

export interface PlatformRuntimeReadinessResponse {
  kind: "platform_runtime_readiness";
  ok: boolean;
  state: PlatformRuntimeLifecycleState;
  generatedAt: string;
  startedAt: string;
  readyAt?: string;
  drainingAt?: string;
  stoppedAt?: string;
  signal?: string;
  shutdownTimeoutMs: number;
  shutdownStatus?: "ok" | "failed" | "timed_out";
}

export interface PlatformRuntimeShutdownStep {
  id: string;
  run(): Promise<void> | void;
}

export interface PlatformRuntimeShutdownStepResult {
  id: string;
  status: "completed" | "failed" | "timed_out";
  durationMs: number;
  error?: string;
}

export interface PlatformRuntimeShutdownResult {
  kind: "platform_runtime_shutdown_result";
  ok: boolean;
  status: "ok" | "failed" | "timed_out";
  signal: string;
  startedAt: string;
  completedAt: string;
  timeoutMs: number;
  durationMs: number;
  steps: PlatformRuntimeShutdownStepResult[];
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function platformShutdownTimeoutMs(value = envValue(PLATFORM_SHUTDOWN_TIMEOUT_MS_ENV_FLAG)): number {
  if (value === undefined || value.trim() === "") return DEFAULT_PLATFORM_SHUTDOWN_TIMEOUT_MS;
  if (!/^\d+$/.test(value.trim())) {
    throw new Error(
      `${PLATFORM_SHUTDOWN_TIMEOUT_MS_ENV_FLAG} must be an integer between ${MIN_PLATFORM_SHUTDOWN_TIMEOUT_MS} and ${MAX_PLATFORM_SHUTDOWN_TIMEOUT_MS}`
    );
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < MIN_PLATFORM_SHUTDOWN_TIMEOUT_MS || parsed > MAX_PLATFORM_SHUTDOWN_TIMEOUT_MS) {
    throw new Error(
      `${PLATFORM_SHUTDOWN_TIMEOUT_MS_ENV_FLAG} must be an integer between ${MIN_PLATFORM_SHUTDOWN_TIMEOUT_MS} and ${MAX_PLATFORM_SHUTDOWN_TIMEOUT_MS}`
    );
  }
  return parsed;
}

export class PlatformRuntimeLifecycle {
  private state: PlatformRuntimeLifecycleState = "starting";
  private readonly startedAt: string;
  private readyAt: string | undefined;
  private drainingAt: string | undefined;
  private stoppedAt: string | undefined;
  private signal: string | undefined;
  private shutdownStatus: PlatformRuntimeReadinessResponse["shutdownStatus"];

  constructor(
    private readonly shutdownTimeoutMs: number,
    private readonly now: () => Date = () => new Date()
  ) {
    this.startedAt = this.now().toISOString();
  }

  markReady(): boolean {
    if (this.state !== "starting") return false;
    this.state = "ready";
    this.readyAt = this.now().toISOString();
    return true;
  }

  beginDraining(signal: string): void {
    if (this.state === "draining" || this.state === "stopped" || this.state === "failed") return;
    this.state = "draining";
    this.signal = signal;
    this.drainingAt = this.now().toISOString();
  }

  complete(result: PlatformRuntimeShutdownResult): void {
    this.signal = result.signal;
    this.shutdownStatus = result.status;
    this.state = result.ok ? "stopped" : "failed";
    this.stoppedAt = result.completedAt;
  }

  readiness(): PlatformRuntimeReadinessResponse {
    return {
      kind: "platform_runtime_readiness",
      ok: this.state === "ready",
      state: this.state,
      generatedAt: this.now().toISOString(),
      startedAt: this.startedAt,
      shutdownTimeoutMs: this.shutdownTimeoutMs,
      ...(this.readyAt ? { readyAt: this.readyAt } : {}),
      ...(this.drainingAt ? { drainingAt: this.drainingAt } : {}),
      ...(this.stoppedAt ? { stoppedAt: this.stoppedAt } : {}),
      ...(this.signal ? { signal: this.signal } : {}),
      ...(this.shutdownStatus ? { shutdownStatus: this.shutdownStatus } : {})
    };
  }
}

/** Close admission to independent workers now, before waiting on any one of
 * them. The ordered plan still owns the timeout and reporting of each drain. */
export function beginPlatformRuntimeShutdownSteps(
  steps: readonly PlatformRuntimeShutdownStep[]
): PlatformRuntimeShutdownStep[] {
  return steps.map(step => {
    const drain = (async () => step.run())();
    // A later step can reject while the plan is still awaiting an earlier one.
    void drain.catch(() => undefined);
    return { id: step.id, run: () => drain };
  });
}

export async function runPlatformRuntimeShutdown(input: {
  signal: string;
  steps: PlatformRuntimeShutdownStep[];
  timeoutMs: number;
  now?: () => Date;
}): Promise<PlatformRuntimeShutdownResult> {
  const now = input.now ?? (() => new Date());
  const startedAtDate = now();
  const startedAt = startedAtDate.toISOString();
  const deadline = startedAtDate.getTime() + input.timeoutMs;
  const results: PlatformRuntimeShutdownStepResult[] = [];
  let timedOut = false;

  for (const step of input.steps) {
    const remainingMs = deadline - now().getTime();
    if (remainingMs <= 0) {
      timedOut = true;
      results.push({ id: step.id, status: "timed_out", durationMs: 0 });
      break;
    }
    const stepStartedAt = now().getTime();
    const outcome = await runShutdownStep(step, remainingMs);
    results.push({
      id: step.id,
      status: outcome.status,
      durationMs: Math.max(0, now().getTime() - stepStartedAt),
      ...(outcome.error ? { error: outcome.error } : {})
    });
    if (outcome.status === "timed_out") {
      timedOut = true;
      break;
    }
  }

  const completedAtDate = now();
  const failed = results.some((step) => step.status === "failed");
  const status = timedOut ? "timed_out" : failed ? "failed" : "ok";
  return {
    kind: "platform_runtime_shutdown_result",
    ok: status === "ok",
    status,
    signal: input.signal,
    startedAt,
    completedAt: completedAtDate.toISOString(),
    timeoutMs: input.timeoutMs,
    durationMs: Math.max(0, completedAtDate.getTime() - startedAtDate.getTime()),
    steps: results
  };
}

async function runShutdownStep(
  step: PlatformRuntimeShutdownStep,
  timeoutMs: number
): Promise<{ status: "completed" | "failed" | "timed_out"; error?: string }> {
  return await new Promise((resolve) => {
    let settled = false;
    const timeoutHandle = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve({ status: "timed_out" });
    }, timeoutMs);
    void Promise.resolve()
      .then(() => step.run())
      .then(
        () => {
          if (settled) return;
          settled = true;
          clearTimeout(timeoutHandle);
          resolve({ status: "completed" });
        },
        (error: unknown) => {
          if (settled) return;
          settled = true;
          clearTimeout(timeoutHandle);
          resolve({ status: "failed", error: errorMessage(error) });
        }
      );
  });
}
