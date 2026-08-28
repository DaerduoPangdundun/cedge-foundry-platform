import type {
  ObjectSetVariable,
  WorkshopRuntimeObjectSetMetadata
} from "../workshopTypes";

/**
 * Projects current Saved ObjectSet metadata into the render model without
 * mutating the persisted Workshop draft. The stable draft binding remains the
 * Saved ObjectSet identity; totals and membership versions are read-time state.
 */
export function workshopVariableWithRuntimeObjectSetMetadata<T extends ObjectSetVariable | null>(
  variable: T,
  metadataByVariableId: WorkshopRuntimeObjectSetMetadata
): T {
  if (!variable) return variable;
  const metadata = metadataByVariableId[variable.id];
  if (!metadata || metadata.state !== "ready") return variable;
  return {
    ...variable,
    objectSetTotal: metadata.total,
    objectSetTotalMode: metadata.totalMode,
    membershipVersion: metadata.membershipVersion,
    objectSetSavedAt: metadata.savedAt
  } as T;
}
