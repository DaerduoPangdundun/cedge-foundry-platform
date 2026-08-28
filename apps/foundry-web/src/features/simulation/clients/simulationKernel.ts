export interface SimulationKernelState<TData extends object = Record<string, unknown>> {
  data: TData;
  tickIndex: number;
}

export interface SimulationKernelEvent {
  kind: string;
  message: string;
  tickIndex: number;
}

export interface SimulationKernelMetric {
  key: string;
  tickIndex: number;
  value: number;
}

export interface SimulationKernelRuleContext<TData extends object = Record<string, unknown>> {
  metrics: SimulationKernelMetric[];
  state: SimulationKernelState<TData>;
}

export interface SimulationKernelRuleResult<TData extends object = Record<string, unknown>> {
  events?: SimulationKernelEvent[];
  metrics?: SimulationKernelMetric[];
  state: SimulationKernelState<TData>;
}

export interface SimulationKernelRule<TData extends object = Record<string, unknown>> {
  apply: (
    state: SimulationKernelState<TData>,
    context: SimulationKernelRuleContext<TData>
  ) => SimulationKernelRuleResult<TData>;
  kind: string;
}

export interface SimulationKernelTickResult<TData extends object = Record<string, unknown>> {
  events: SimulationKernelEvent[];
  metrics: SimulationKernelMetric[];
  state: SimulationKernelState<TData>;
}

export interface SimulationKernelRunResult<TData extends object = Record<string, unknown>> {
  events: SimulationKernelEvent[];
  finalState: SimulationKernelState<TData>;
  metrics: SimulationKernelMetric[];
  tickCount: number;
  ticks: SimulationKernelTickResult<TData>[];
}

export function createSimulationKernelState<TData extends object>(
  data: TData,
  tickIndex = 0
): SimulationKernelState<TData> {
  return {
    data,
    tickIndex
  };
}

export function runSimulationKernelTick<TData extends object>(
  state: SimulationKernelState<TData>,
  rules: Array<SimulationKernelRule<TData>>
): SimulationKernelTickResult<TData> {
  const tickIndex = state.tickIndex + 1;
  let currentState: SimulationKernelState<TData> = {
    data: state.data,
    tickIndex
  };
  const events: SimulationKernelEvent[] = [];
  const metrics: SimulationKernelMetric[] = [];
  for (const rule of rules) {
    const result = rule.apply(currentState, { metrics, state: currentState });
    currentState = result.state;
    events.push(...(result.events ?? []));
    metrics.push(...(result.metrics ?? []));
  }
  return {
    events,
    metrics,
    state: currentState
  };
}

export function runSimulationKernel<TData extends object>(
  initialState: SimulationKernelState<TData>,
  rules: Array<SimulationKernelRule<TData>>,
  tickCount: number
): SimulationKernelRunResult<TData> {
  const ticks: Array<SimulationKernelTickResult<TData>> = [];
  let state = initialState;
  for (let index = 0; index < tickCount; index += 1) {
    const tick = runSimulationKernelTick(state, rules);
    ticks.push(tick);
    state = tick.state;
  }
  return {
    events: ticks.flatMap((tick) => tick.events),
    finalState: state,
    metrics: ticks.flatMap((tick) => tick.metrics),
    tickCount,
    ticks
  };
}

export function simulationKernelMetric(
  key: string,
  value: number,
  tickIndex: number
): SimulationKernelMetric {
  return {
    key,
    tickIndex,
    value
  };
}

export function simulationKernelEvent(
  kind: string,
  message: string,
  tickIndex: number
): SimulationKernelEvent {
  return {
    kind,
    message,
    tickIndex
  };
}
