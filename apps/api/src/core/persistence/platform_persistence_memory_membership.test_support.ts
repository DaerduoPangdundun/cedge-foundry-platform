import type { PlatformObjectRecord, PlatformSavedObjectSetRecord } from "#shared/objects";
import type { PlatformObjectIndexObjectListOptions, PlatformObjectIndexSavedSetMembershipExpression } from "../../platform/objects/index/platform_object_index_persistence.js";
import { recordsBySavedObjectSetMembershipExpression } from "../../platform/objects/platform_object_service.js";

/** Test persistence evaluates current membership against authorized rows before
 * paging or aggregation. Ignoring this option can make a security test pass on
 * a query that would actually return every target row. */
export function memoryMembershipMatcher(
  records: PlatformObjectRecord[], options: PlatformObjectIndexObjectListOptions,
  getSaved: (id: string) => PlatformSavedObjectSetRecord | undefined,
  matchesQuery: (record: PlatformObjectRecord, query: PlatformObjectIndexObjectListOptions) => boolean,
): (record: PlatformObjectRecord) => boolean {
  const membership = options.savedSetMembershipExpression ?? (options.savedSetMembership ? {
    expression: { kind: "scope" as const, scope: options.savedSetMembership },
    targetIdentity: options.savedSetMembership.targetIdentity,
  } : undefined);
  if (!membership) return () => true;
  const savedById = new Map<string, PlatformSavedObjectSetRecord>();
  const collect = (node: PlatformObjectIndexSavedSetMembershipExpression): void => {
    if (node.kind === "empty") return;
    if (node.kind === "scope") {
      const saved = getSaved(node.scope.sourceObjectSetId);
      if (!saved) throw new Error("Membership source Saved ObjectSet is missing");
      const query = node.scope.currentSourceQuery;
      if (!query || query.objectTypeId !== node.scope.sourceObjectTypeId || query.query?.trim())
        throw new Error("Memory membership requires a matching live source query");
      savedById.set(saved.objectSetId, { ...saved,
        objectIds: records.filter(record => record.objectTypeId === query.objectTypeId && matchesQuery(record, query))
          .map(record => record.objectId) });
    } else if (node.kind === "difference") { collect(node.base); collect(node.subtract); }
    else node.operands.forEach(collect);
  };
  collect(membership.expression);
  const selected = recordsBySavedObjectSetMembershipExpression(records, savedById, {
    membership: membership.expression, targetIdentity: membership.targetIdentity,
    query: { objectTypeId: options.objectTypeId! },
  });
  const ids = new Set(selected.map(record => `${record.objectTypeId}:${record.objectId}`));
  return record => ids.has(`${record.objectTypeId}:${record.objectId}`);
}
