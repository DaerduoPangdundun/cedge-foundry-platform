import type { MachineryProcessLogBinding } from "#shared/machinery";
import type { PlatformObjectFilterExpression } from "#shared/objects";
import type { MachineryProcessDefinition } from "#shared/machinery";
import type { PlatformObjectSavedSetMembershipExpression, PlatformObjectSavedSetMembershipRetention } from "../core/runtime/services/platform_runtime_object_services.js";

/** Missing logs, explicit partial coverage, and broken segments cannot prove conformance. */
export function incompleteMachineryHistoryMembership(
  definition: MachineryProcessDefinition,
  mapRetention: (processObjectId: string, retention: PlatformObjectSavedSetMembershipRetention) => PlatformObjectSavedSetMembershipExpression,
): PlatformObjectSavedSetMembershipExpression {
  if (definition.mining.source === "process") return { kind: "empty" };
  const operands = definition.logBindings.flatMap(binding => {
    if (!binding.fields.historyComplete) return [];
    const process = definition.processObjects.find(item => item.id === binding.processObjectId);
    if (!process) throw new Error(`Unknown Machinery process '${binding.processObjectId}'.`);
    return [mapRetention(process.id, {
      kind: "process_history", afterTraversal: 0, processObjectTypeId: process.objectTypeId,
      logObjectTypeId: binding.logObjectTypeId, result: "incomplete",
      fields: { processId: binding.fields.processId, historyComplete: binding.fields.historyComplete,
        ...(binding.fields.historySegmentId ? { historySegmentId: binding.fields.historySegmentId } : {}) },
    })];
  });
  return operands.length === 0 ? { kind: "empty" } : operands.length === 1 ? operands[0]! : { kind: "union", operands };
}

export function machineryDurationProperty(binding: MachineryProcessLogBinding, selection?: { kind: string }): string | undefined {
  return selection?.kind === "transition" ? binding.fields.durationMillis : binding.fields.stateDurationMillis ?? binding.fields.durationMillis;
}

/** Unknown or false completeness never contributes to whole-lifetime metrics.
 * Interval durations remain usable inside a continuous observed segment. */
export function completeMachineryHistoryFilter(
  binding: MachineryProcessLogBinding,
  filter?: PlatformObjectFilterExpression
): PlatformObjectFilterExpression | undefined {
  if (!binding.fields.historyComplete) return filter;
  const complete: PlatformObjectFilterExpression = {
    kind: "property", propertyId: binding.fields.historyComplete, operator: "equals", value: true
  };
  return filter ? { kind: "group", operator: "and", clauses: [complete, filter] } : complete;
}
