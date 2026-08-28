import type { WorkshopMapGeometryKind, WorkshopVariable } from "#shared/workshop";
import type { ObjectType } from "../../../../shared/types";

export type WorkshopObjectSetVariable = WorkshopVariable & {
  type: Extract<WorkshopVariable["type"], { kind: "object_set" }>;
};

export function isWorkshopObjectSetVariable(
  variable: WorkshopVariable
): variable is WorkshopObjectSetVariable {
  return variable.type.kind === "object_set";
}

export function availableWorkshopMapDisplayKinds(
  objectType: ObjectType | undefined,
  objectTypes: readonly ObjectType[]
): WorkshopMapGeometryKind[] {
  const hasPointPosition = Boolean(
    objectType?.spatial?.pointBindings?.length || objectType?.spatial?.trackBindings?.length
  );
  return [
    ...(hasPointPosition ? ["point", "heatmap"] as const : []),
    ...((objectType?.spatial?.pointBindings?.length ?? 0) >= 2 ? ["line-segment"] as const : []),
    ...(objectType?.spatial?.shapeBindings?.length ? ["geoshape"] as const : []),
    ...(objectType?.spatial?.h3Bindings?.length ? ["h3-hexagon"] as const : []),
    ...(objectType?.spatial?.trackBindings?.length ? ["track-line", "track-breadcrumb"] as const : []),
    ...((objectType?.properties ?? []).length
      && objectTypes.some((candidate) => (candidate.spatial?.shapeBindings ?? []).length)
      ? ["choropleth"] as const
      : [])
  ];
}

export function moveWorkshopMapItem<T>(
  items: readonly T[],
  index: number,
  direction: -1 | 1
): T[] {
  const target = index + direction;
  if (target < 0 || target >= items.length) return [...items];
  const next = [...items];
  [next[index], next[target]] = [next[target]!, next[index]!];
  return next;
}

export function nextWorkshopMapId(prefix: string, ids: readonly string[]) {
  const used = new Set(ids);
  let index = used.size + 1;
  while (used.has(`${prefix}-${index}`)) index += 1;
  return `${prefix}-${index}`;
}
