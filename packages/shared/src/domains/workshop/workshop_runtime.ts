import type {
  WorkshopCompiledModule,
  WorkshopCompiledEventPlan
} from "./workshop_compiler.js";
import type {
  WorkshopEventEffect,
  WorkshopEventTrigger,
  WorkshopModule,
  WorkshopVariable
} from "./workshop_module.js";

export type WorkshopRuntimeVariableStatus = "idle" | "ready" | "stale" | "loading" | "error";

export interface WorkshopRuntimeVariableState {
  status: WorkshopRuntimeVariableStatus;
  value?: unknown;
  error?: string;
  revision: number;
}

export interface WorkshopRuntimeState {
  activePageId: string;
  overlayVisibility: Record<string, boolean>;
  variables: Record<string, WorkshopRuntimeVariableState>;
  refreshRevision: number;
}

export type WorkshopRuntimeCommand =
  | { kind: "recompute_variable"; variableId: string }
  | { kind: "refresh_data"; variableIds: string[] }
  | { kind: "execute_action"; actionTypeId: string; parameters: Record<string, unknown> }
  | { kind: "open_resource"; resourceType: string; resourceId?: string }
  | { kind: "open_workshop_module"; moduleId: string; variables: Record<string, unknown> };

export interface WorkshopEventExecutionResult {
  state: WorkshopRuntimeState;
  commands: WorkshopRuntimeCommand[];
}

export function createWorkshopRuntimeState(module: WorkshopModule): WorkshopRuntimeState {
  return {
    activePageId: module.settings.defaultPageId,
    overlayVisibility: Object.fromEntries(module.layout.overlays.map((overlay) => [overlay.id, false])),
    variables: Object.fromEntries(module.variables.map((variable) => [
      variable.id,
      initialVariableState(variable)
    ])),
    refreshRevision: 0
  };
}

export function executeWorkshopEventPlan(
  compiled: WorkshopCompiledModule,
  state: WorkshopRuntimeState,
  eventId: string
): WorkshopEventExecutionResult {
  const plan = compiled.eventPlans[eventId];
  if (!plan) throw new Error(`Workshop event ${eventId} was not compiled.`);
  return applyEffects(compiled, cloneRuntimeState(state), plan);
}

export function workshopEventIdsForTrigger(
  module: WorkshopModule,
  trigger: WorkshopEventTrigger
): string[] {
  return module.events
    .filter((event) => sameTrigger(event.trigger, trigger))
    .map((event) => event.id);
}

export function workshopDemandedVariablesForPage(
  compiled: WorkshopCompiledModule,
  pageId: string
): string[] {
  const demand = compiled.pageDemand[pageId];
  if (!demand) throw new Error(`Workshop page ${pageId} was not compiled.`);
  return demand.filter((variableId) => {
    const variable = compiled.module.variables.find((candidate) => candidate.id === variableId);
    return variable?.settings?.recompute !== "event_only";
  });
}

function applyEffects(
  compiled: WorkshopCompiledModule,
  state: WorkshopRuntimeState,
  plan: WorkshopCompiledEventPlan
): WorkshopEventExecutionResult {
  const commands: WorkshopRuntimeCommand[] = [];
  for (const effect of plan.effects) applyEffect(compiled, state, effect, commands);
  return { state, commands };
}

function applyEffect(
  compiled: WorkshopCompiledModule,
  state: WorkshopRuntimeState,
  effect: WorkshopEventEffect,
  commands: WorkshopRuntimeCommand[]
): void {
  if (effect.kind === "set_variable") {
    const value = effect.sourceVariableId
      ? state.variables[effect.sourceVariableId]?.value
      : effect.value;
    setVariableValue(compiled, state, effect.targetVariableId, value);
    return;
  }
  if (effect.kind === "reset_variable") {
    const variable = compiled.module.variables.find((candidate) => candidate.id === effect.variableId);
    setVariableValue(compiled, state, effect.variableId, initialVariableValue(variable));
    return;
  }
  if (effect.kind === "recompute_variable") {
    markVariableStale(state, effect.variableId);
    commands.push({ kind: "recompute_variable", variableId: effect.variableId });
    return;
  }
  if (effect.kind === "navigate_page") {
    state.activePageId = effect.pageId;
    return;
  }
  if (effect.kind === "set_overlay_visibility") {
    state.overlayVisibility[effect.overlayId] = effect.visible;
    return;
  }
  if (effect.kind === "refresh_data") {
    state.refreshRevision += 1;
    const variableIds = compiled.variableOrder.filter((variableId) => {
      const variable = compiled.module.variables.find((candidate) => candidate.id === variableId);
      return variable?.definition.kind !== "static" && variable?.definition.kind !== "module_input";
    });
    variableIds.forEach((variableId) => markVariableStale(state, variableId));
    commands.push({ kind: "refresh_data", variableIds });
    return;
  }
  if (effect.kind === "execute_action") {
    commands.push({
      kind: "execute_action",
      actionTypeId: effect.actionTypeId,
      parameters: resolveVariableBindings(state, effect.parameterBindings)
    });
    return;
  }
  if (effect.kind === "open_resource") {
    commands.push({
      kind: "open_resource",
      resourceType: effect.resourceType,
      ...(effect.resourceIdVariableId
        ? { resourceId: stringValue(state.variables[effect.resourceIdVariableId]?.value) }
        : effect.resourceId ? { resourceId: effect.resourceId } : {})
    });
    return;
  }
  commands.push({
    kind: "open_workshop_module",
    moduleId: effect.moduleId,
    variables: resolveVariableBindings(state, effect.variableMappings)
  });
}

function setVariableValue(
  compiled: WorkshopCompiledModule,
  state: WorkshopRuntimeState,
  variableId: string,
  value: unknown
): void {
  const current = state.variables[variableId] ?? { status: "idle", revision: 0 };
  state.variables[variableId] = {
    status: "ready",
    value,
    revision: current.revision + 1
  };
  const visited = new Set<string>();
  const invalidateConsumers = (sourceId: string): void => {
    for (const consumerId of compiled.variableConsumers[sourceId] ?? []) {
      if (visited.has(consumerId)) continue;
      visited.add(consumerId);
      markVariableStale(state, consumerId);
      invalidateConsumers(consumerId);
    }
  };
  invalidateConsumers(variableId);
}

function markVariableStale(state: WorkshopRuntimeState, variableId: string): void {
  const current = state.variables[variableId] ?? { status: "idle", revision: 0 };
  state.variables[variableId] = {
    ...current,
    status: "stale",
    error: undefined
  };
}

function initialVariableState(variable: WorkshopVariable): WorkshopRuntimeVariableState {
  const value = initialVariableValue(variable);
  return value === undefined
    ? { status: "idle", revision: 0 }
    : { status: "ready", value, revision: 0 };
}

function initialVariableValue(variable: WorkshopVariable | undefined): unknown {
  if (!variable) return undefined;
  if (variable.definition.kind === "static") return variable.definition.value;
  if (variable.definition.kind === "module_input" || variable.definition.kind === "widget_output") {
    return variable.definition.defaultValue;
  }
  return undefined;
}

function resolveVariableBindings(
  state: WorkshopRuntimeState,
  bindings: Record<string, string>
): Record<string, unknown> {
  return Object.fromEntries(Object.entries(bindings).map(([parameterId, variableId]) => [
    parameterId,
    state.variables[variableId]?.value
  ]));
}

function sameTrigger(left: WorkshopEventTrigger, right: WorkshopEventTrigger): boolean {
  if (left.kind !== right.kind) return false;
  if (left.kind === "module_load" && right.kind === "module_load") return true;
  if (left.kind === "widget" && right.kind === "widget") {
    return left.widgetId === right.widgetId && left.eventId === right.eventId;
  }
  if (left.kind === "variable_change" && right.kind === "variable_change") {
    return left.variableId === right.variableId;
  }
  return left.kind === "overlay_close"
    && right.kind === "overlay_close"
    && left.overlayId === right.overlayId;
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

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}
