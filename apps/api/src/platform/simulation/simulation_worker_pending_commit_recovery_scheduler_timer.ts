export interface SimulationWorkerPendingRecoverySchedulerTimerTaskHandle {
  cancel(): void;
}

export interface SimulationWorkerPendingRecoverySchedulerTimerDriver {
  scheduleRepeatingTask(
    intervalMs: number,
    task: () => void
  ): SimulationWorkerPendingRecoverySchedulerTimerTaskHandle;
}

export interface RunSimulationWorkerPendingRecoveryStateBackedSchedulerTimerInput {
  now: string;
}

export type RunSimulationWorkerPendingRecoveryStateBackedSchedulerTimer = (
  input: RunSimulationWorkerPendingRecoveryStateBackedSchedulerTimerInput
) => Promise<unknown>;

export interface StartSimulationWorkerPendingRecoverySchedulerTimerInput {
  enabled: boolean;
  intervalMs: number;
  now: () => string;
  stateBackedRunner: RunSimulationWorkerPendingRecoveryStateBackedSchedulerTimer;
  timer: SimulationWorkerPendingRecoverySchedulerTimerDriver;
}

export interface SimulationWorkerPendingRecoverySchedulerTimerStatus {
  inFlight: boolean;
  intervalMs: number;
  lastError?: string;
  lastTickCompletedAt?: string;
  lastTickStartedAt?: string;
  startedAt: string;
  stoppedAt?: string;
}

export interface SimulationWorkerPendingRecoverySchedulerTimerHandle {
  fireForTest(): void;
  status(): SimulationWorkerPendingRecoverySchedulerTimerStatus;
  stop(stoppedAt?: string): SimulationWorkerPendingRecoverySchedulerTimerStatus;
}

let activeHandle: SimulationWorkerPendingRecoverySchedulerTimerHandle | undefined;

export function startSimulationWorkerPendingRecoverySchedulerTimer(
  input: StartSimulationWorkerPendingRecoverySchedulerTimerInput
): SimulationWorkerPendingRecoverySchedulerTimerHandle {
  if (activeHandle && !activeHandle.status().stoppedAt) return activeHandle;

  const handle = createTimerHandle(input);
  activeHandle = handle;
  return handle;
}

export function stopSimulationWorkerPendingRecoverySchedulerTimer(
  handle: SimulationWorkerPendingRecoverySchedulerTimerHandle,
  stoppedAt?: string
): SimulationWorkerPendingRecoverySchedulerTimerStatus {
  return handle.stop(stoppedAt);
}

export function getSimulationWorkerPendingRecoverySchedulerTimerStatus(
  handle: SimulationWorkerPendingRecoverySchedulerTimerHandle
): SimulationWorkerPendingRecoverySchedulerTimerStatus {
  return handle.status();
}

export function resetSimulationWorkerPendingRecoverySchedulerTimerForTest(): void {
  activeHandle = undefined;
}

function createTimerHandle(
  input: StartSimulationWorkerPendingRecoverySchedulerTimerInput
): SimulationWorkerPendingRecoverySchedulerTimerHandle {
  const startedAt = input.now();
  let inFlight = false;
  let lastError: string | undefined;
  let lastTickCompletedAt: string | undefined;
  let lastTickStartedAt: string | undefined;
  let stoppedAt: string | undefined;
  const taskHandle = input.timer.scheduleRepeatingTask(input.intervalMs, fire);

  function status(): SimulationWorkerPendingRecoverySchedulerTimerStatus {
    return cleanStatus({
      inFlight,
      intervalMs: input.intervalMs,
      lastError,
      lastTickCompletedAt,
      lastTickStartedAt,
      startedAt,
      stoppedAt
    });
  }

  function fire(): void {
    if (!input.enabled || stoppedAt || inFlight) return;
    const now = input.now();
    inFlight = true;
    lastError = undefined;
    lastTickStartedAt = now;
    void input.stateBackedRunner({ now })
      .then(() => {
        lastTickCompletedAt = input.now();
      })
      .catch((error: unknown) => {
        lastError = errorMessage(error);
        lastTickCompletedAt = input.now();
      })
      .finally(() => {
        inFlight = false;
      });
  }

  return {
    fireForTest: fire,
    status,
    stop(nextStoppedAt) {
      if (!stoppedAt) {
        stoppedAt = nextStoppedAt ?? input.now();
        taskHandle.cancel();
      }
      return status();
    }
  };
}

function cleanStatus(
  status: SimulationWorkerPendingRecoverySchedulerTimerStatus
): SimulationWorkerPendingRecoverySchedulerTimerStatus {
  return {
    inFlight: status.inFlight,
    intervalMs: status.intervalMs,
    ...(status.lastError ? { lastError: status.lastError } : {}),
    ...(status.lastTickCompletedAt ? { lastTickCompletedAt: status.lastTickCompletedAt } : {}),
    ...(status.lastTickStartedAt ? { lastTickStartedAt: status.lastTickStartedAt } : {}),
    startedAt: status.startedAt,
    ...(status.stoppedAt ? { stoppedAt: status.stoppedAt } : {})
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
