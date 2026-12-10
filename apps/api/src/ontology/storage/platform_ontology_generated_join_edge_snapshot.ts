import { PlatformGeneratedJoinTableError } from "../maintenance/platform_ontology_generated_join_table_errors.js";
import type {
  PlatformGeneratedJoinEdgePage,
  PlatformGeneratedJoinEdgePersistence,
  PlatformGeneratedJoinEdgeScope,
  PlatformGeneratedJoinEdgeSnapshot
} from "./platform_ontology_generated_join_edge_persistence.js";

export async function readGeneratedJoinEdgeSnapshot(
  store: Pick<PlatformGeneratedJoinEdgePersistence, "getHead" | "listEdges">,
  scope: PlatformGeneratedJoinEdgeScope,
  maximumRows: number
): Promise<PlatformGeneratedJoinEdgeSnapshot> {
  const head = await store.getHead(scope);
  if (head.rowCount > maximumRows) {
    throw new PlatformGeneratedJoinTableError(`Generated Join Table has ${head.rowCount} rows, exceeding the ${maximumRows} row materialization budget.`, 413);
  }
  const edges: PlatformGeneratedJoinEdgeSnapshot["edges"] = [];
  if (head.rowCount === 0) return { head, edges };

  let after: PlatformGeneratedJoinEdgePage["nextCursor"];
  do {
    const limit = Math.min(1_000, head.rowCount - edges.length);
    const page = await store.listEdges(scope, { limit, ...(after ? { after } : {}) });
    if (page.head.revision !== head.revision || page.head.rowCount !== head.rowCount) {
      throw new PlatformGeneratedJoinTableError("Generated Join Table changed during materialization.", 409);
    }
    if (!page.edges.length || page.edges.length > limit || (page.nextCursor && page.edges.length < limit)) {
      throw new PlatformGeneratedJoinTableError("Generated Join Table returned an inconsistent page.", 503);
    }
    edges.push(...page.edges);
    after = page.nextCursor;
  } while (after && edges.length < head.rowCount);

  if (after || edges.length !== head.rowCount) {
    throw new PlatformGeneratedJoinTableError("Generated Join Table row count differs from its active revision.", 503);
  }
  return { head, edges };
}
