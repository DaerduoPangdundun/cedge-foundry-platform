import type {
  PipelineColorGroupDefinition,
  PipelineNodeViewColor,
  PipelineNodeViewState
} from "../core/pipelineTypes";
import { pipelineNodeViewColors } from "../core/pipelineTypes";

export function normalizePipelineColorGroups(
  groups: readonly PipelineColorGroupDefinition[] | null | undefined
): PipelineColorGroupDefinition[] {
  const seenColors = new Set<PipelineNodeViewColor>();
  return (groups ?? []).flatMap((group): PipelineColorGroupDefinition[] => {
    const name = group.name.trim();
    if (!name || !pipelineNodeViewColors.includes(group.color) || seenColors.has(group.color)) return [];
    seenColors.add(group.color);
    return [{ color: group.color, name }];
  });
}

export function effectivePipelineColorGroups(
  groups: readonly PipelineColorGroupDefinition[] | null | undefined,
  nodeViewStates: Readonly<Record<string, PipelineNodeViewState>>,
  defaultName: (color: PipelineNodeViewColor) => string
): PipelineColorGroupDefinition[] {
  const normalized = normalizePipelineColorGroups(groups);
  const definedColors = new Set(normalized.map((group) => group.color));
  const inferred = pipelineNodeViewColors.flatMap((color): PipelineColorGroupDefinition[] =>
    definedColors.has(color) || !Object.values(nodeViewStates).some((state) => state.color === color)
      ? []
      : [{ color, name: defaultName(color) }]);
  return [...normalized, ...inferred];
}

export function nextPipelineColorGroupColor(
  groups: readonly PipelineColorGroupDefinition[]
): PipelineNodeViewColor | null {
  const usedColors = new Set(groups.map((group) => group.color));
  return pipelineNodeViewColors.find((color) => !usedColors.has(color)) ?? null;
}

export function replacePipelineColorGroup(
  groups: readonly PipelineColorGroupDefinition[],
  previousColor: PipelineNodeViewColor | null,
  nextGroup: PipelineColorGroupDefinition
): PipelineColorGroupDefinition[] {
  const normalizedName = nextGroup.name.trim();
  if (!normalizedName) return [...groups];
  const withoutPrevious = groups.filter((group) => group.color !== previousColor);
  if (withoutPrevious.some((group) => group.color === nextGroup.color)) return [...groups];
  return normalizePipelineColorGroups([
    ...withoutPrevious,
    { color: nextGroup.color, name: normalizedName }
  ]);
}

export function recolorPipelineNodeViewStates(
  states: Readonly<Record<string, PipelineNodeViewState>>,
  previousColor: PipelineNodeViewColor,
  nextColor: PipelineNodeViewColor | null
): Record<string, PipelineNodeViewState> {
  return Object.fromEntries(Object.entries(states).flatMap(([nodeId, state]) => {
    if (state.color !== previousColor) return [[nodeId, state] as const];
    const nextState = { ...state, color: nextColor ?? undefined };
    return Object.values(nextState).some((value) => value !== undefined)
      ? [[nodeId, nextState] as const]
      : [];
  }));
}
