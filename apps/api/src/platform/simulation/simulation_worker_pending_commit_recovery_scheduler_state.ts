export interface SimulationWorkerPendingRecoverySchedulerState {
  inProgress: boolean;
  lastCompletedAt?: string;
  lastError?: string;
  lastStartedAt?: string;
  updatedAt: string;
}

export interface SimulationWorkerPendingRecoverySchedulerStateStore {
  getPendingRecoverySchedulerState(): Promise<SimulationWorkerPendingRecoverySchedulerState | undefined>;
  putPendingRecoverySchedulerState(
    state: SimulationWorkerPendingRecoverySchedulerState
  ): Promise<SimulationWorkerPendingRecoverySchedulerState>;
}

export interface CompleteSimulationWorkerPendingRecoverySchedulerStateInput {
  lastCompletedAt: string;
  lastStartedAt?: string;
}

export interface FailSimulationWorkerPendingRecoverySchedulerStateInput {
  error: string;
  failedAt: string;
}

export function startSimulationWorkerPendingRecoverySchedulerState(
  state: SimulationWorkerPendingRecoverySchedulerState | undefined,
  startedAt: string
): SimulationWorkerPendingRecoverySchedulerState {
  return cleanState({
    ...state,
    inProgress: true,
    lastError: undefined,
    lastStartedAt: startedAt,
    updatedAt: startedAt
  });
}

export function completeSimulationWorkerPendingRecoverySchedulerState(
  state: SimulationWorkerPendingRecoverySchedulerState,
  input: CompleteSimulationWorkerPendingRecoverySchedulerStateInput
): SimulationWorkerPendingRecoverySchedulerState {
  return cleanState({
    ...state,
    inProgress: false,
    lastCompletedAt: input.lastCompletedAt,
    lastError: undefined,
    lastStartedAt: input.lastStartedAt ?? state.lastStartedAt,
    updatedAt: input.lastCompletedAt
  });
}

export function failSimulationWorkerPendingRecoverySchedulerState(
  state: SimulationWorkerPendingRecoverySchedulerState,
  input: FailSimulationWorkerPendingRecoverySchedulerStateInput
): SimulationWorkerPendingRecoverySchedulerState {
  return cleanState({
    ...state,
    inProgress: false,
    lastError: input.error,
    updatedAt: input.failedAt
  });
}

export function createMemorySimulationWorkerPendingRecoverySchedulerStateStore(
  initial?: SimulationWorkerPendingRecoverySchedulerState
): SimulationWorkerPendingRecoverySchedulerStateStore {
  let state = initial ? cleanState(initial) : undefined;
  return {
    async getPendingRecoverySchedulerState() {
      return state ? clone(state) : undefined;
    },
    async putPendingRecoverySchedulerState(nextState) {
      state = cleanState(nextState);
      return clone(state);
    }
  };
}

function cleanState(
  state: SimulationWorkerPendingRecoverySchedulerState
): SimulationWorkerPendingRecoverySchedulerState {
  return {
    inProgress: state.inProgress,
    ...(state.lastCompletedAt ? { lastCompletedAt: state.lastCompletedAt } : {}),
    ...(state.lastError ? { lastError: state.lastError } : {}),
    ...(state.lastStartedAt ? { lastStartedAt: state.lastStartedAt } : {}),
    updatedAt: state.updatedAt
  };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
