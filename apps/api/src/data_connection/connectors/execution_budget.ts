export interface DataConnectionConnectorExecutionBudget {
  maxSyncs?: number;
  maxConnectorCalls?: number;
  maxWallClockMs?: number;
}

export interface DataConnectionConnectorBudgetRuntime {
  signal?: AbortSignal;
  exceeded(message: string): Error;
  consumeConnectorCall(): Error | undefined;
  dispose(): void;
}

function positiveInteger(value: unknown): number | undefined {
  const numeric = Math.trunc(Number(value));
  return Number.isFinite(numeric) && numeric > 0 ? numeric : undefined;
}

function nonNegativeInteger(value: unknown): number | undefined {
  const numeric = Math.trunc(Number(value));
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : undefined;
}

export function connectorBudgetExceededError(message: string): Error {
  const error = new Error(message);
  error.name = "DataConnectionConnectorBudgetExceededError";
  return error;
}

export function connectorBudgetBlocker(error: Error): string {
  return error.message || "Data Connection connector execution budget was exceeded.";
}

export function maxConnectorSyncs(
  budget: DataConnectionConnectorExecutionBudget | undefined
): number | undefined {
  return nonNegativeInteger(budget?.maxSyncs);
}

export function createDataConnectionConnectorBudgetRuntime(
  budget: DataConnectionConnectorExecutionBudget | undefined,
  signal?: AbortSignal
): DataConnectionConnectorBudgetRuntime {
  const maxConnectorCalls = nonNegativeInteger(budget?.maxConnectorCalls);
  const maxWallClockMs = positiveInteger(budget?.maxWallClockMs);
  let connectorCalls = 0;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let abortFromCaller: (() => void) | undefined;
  let controller: AbortController | undefined;
  let runtimeSignal = signal;

  if (maxWallClockMs !== undefined) {
    controller = new AbortController();
    runtimeSignal = controller.signal;
    abortFromCaller = () => controller?.abort(signal?.reason);
    if (signal?.aborted) {
      controller.abort(signal.reason);
    } else {
      signal?.addEventListener("abort", abortFromCaller, { once: true });
      timeout = setTimeout(() => {
        controller?.abort(connectorBudgetExceededError(
          `Data Connection connector wall-clock budget exceeded after ${maxWallClockMs}ms.`
        ));
      }, maxWallClockMs);
    }
  }

  return {
    signal: runtimeSignal,
    exceeded: connectorBudgetExceededError,
    consumeConnectorCall() {
      connectorCalls += 1;
      if (maxConnectorCalls !== undefined && connectorCalls > maxConnectorCalls) {
        return connectorBudgetExceededError(
          `Data Connection connector call budget exceeded: ${connectorCalls}/${maxConnectorCalls}.`
        );
      }
      return undefined;
    },
    dispose() {
      if (timeout) clearTimeout(timeout);
      if (abortFromCaller) signal?.removeEventListener("abort", abortFromCaller);
    }
  };
}
