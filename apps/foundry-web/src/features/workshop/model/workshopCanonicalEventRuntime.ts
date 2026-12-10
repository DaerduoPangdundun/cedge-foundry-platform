import {
  executeWorkshopEventPlan,
  workshopEventIdsForTrigger,
  type WorkshopCompiledModule,
  type WorkshopEventTrigger,
  type WorkshopRuntimeState
} from "#shared/workshop";

export interface WorkshopCanonicalEventExecution {
  state: WorkshopRuntimeState;
  touchedVariableIds: readonly string[];
  refreshRequested: boolean;
  unsupportedCommands: readonly string[];
}

/**
 * Applies a canonical Workshop event trigger to the lightweight preview state.
 * The preview owns object-set loading separately, so this adapter only returns
 * the state/commands that the React host can safely project into that runtime.
 */
export function executeWorkshopCanonicalEvent({
  compiled,
  currentPageId,
  runtimeValues,
  state: initialState,
  trigger
}: {
  compiled: WorkshopCompiledModule;
  currentPageId: string;
  runtimeValues: Readonly<Record<string, unknown>>;
  state: WorkshopRuntimeState;
  trigger: WorkshopEventTrigger;
}): WorkshopCanonicalEventExecution {
  const eventIds = workshopEventIdsForTrigger(compiled.module, trigger);
  if (!eventIds.length) {
    const state = cloneRuntimeState(initialState);
    state.activePageId = currentPageId;
    return {
      state,
      touchedVariableIds: [],
      refreshRequested: false,
      unsupportedCommands: []
    };
  }
  let state = cloneRuntimeState(initialState);
  state.activePageId = currentPageId;
  for (const variable of compiled.module.variables) {
    const value = runtimeValues[variable.id];
    if (value === undefined) continue;
    const current = state.variables[variable.id] ?? { status: "idle" as const, revision: 0 };
    state.variables[variable.id] = { ...current, status: "ready", value };
  }
  const touchedVariableIds = new Set<string>();
  let refreshRequested = false;
  const unsupportedCommands = new Set<string>();
  for (const eventId of eventIds) {
    const plan = compiled.eventPlans[eventId];
    for (const effect of plan?.effects ?? []) {
      if (effect.kind === "set_variable") touchedVariableIds.add(effect.targetVariableId);
      if (effect.kind === "reset_variable") touchedVariableIds.add(effect.variableId);
    }
    const result = executeWorkshopEventPlan(compiled, state, eventId);
    state = result.state;
    for (const command of result.commands) {
      if (command.kind === "refresh_data") refreshRequested = true;
      else if (command.kind !== "recompute_variable") unsupportedCommands.add(command.kind);
    }
  }
  return {
    state,
    touchedVariableIds: [...touchedVariableIds],
    refreshRequested,
    unsupportedCommands: [...unsupportedCommands]
  };
}

function cloneRuntimeState(state: WorkshopRuntimeState): WorkshopRuntimeState {
  return {
    activePageId: state.activePageId,
    overlayVisibility: { ...state.overlayVisibility },
    variables: Object.fromEntries(Object.entries(state.variables).map(([id, variable]) => [
      id,
      { ...variable }
    ])),
    refreshRevision: state.refreshRevision
  };
}
