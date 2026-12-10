import type { NativeCadSdk } from "../../native/nativeCadSdk";
import { parameters, type TaskProgress } from "../domain/workspace";
import type { CadCostResult, CadDrawing } from "../domain/types";
import { record, records, text, unwrapToolResponse } from "../domain/value";

type SegmentDisplayPorts = {
  runTool: NativeCadSdk["runTool"];
  setTaskProgress: (progress: TaskProgress) => void;
};

/** Reads source-bound display evidence for both new tasks and history restoration. */
export async function collectCadSegmentDisplay(
  drawing: CadDrawing,
  first: CadCostResult,
  { runTool, setTaskProgress }: SegmentDisplayPorts,
) {
    const resultIds = [first.resultId], segmentRows = records(first.result.rows); let current = first;
    const total = Number(record(first.result.page).totalRows);
    setTaskProgress({stage: "readingResults", completed: segmentRows.length, total});
    while (record(current.result.page).nextOffset != null) {
      const page = record(current.result.page);
      current = unwrapToolResponse(await runTool("agent.cad", {...parameters(drawing), operation: "query_evidence", table: "spec_segments",
        previewFirst: false, limit: 200, offset: page.nextOffset, expectedSnapshotId: page.snapshotId,
        ...(text(record(first.result.filters).layer) ? {layer: text(record(first.result.filters).layer)} : {})}));
      if (text(record(current.result.page).sourceSha256) !== text(record(first.result.page).sourceSha256)
        || Number(record(current.result.page).offset) !== Number(page.nextOffset)) throw new Error("The segment source changed.");
      segmentRows.push(...records(current.result.rows)); resultIds.push(current.resultId);
      if (segmentRows.length > 2048) throw new Error("Narrow the specialist source scope.");
      setTaskProgress({stage: "readingResults", completed: segmentRows.length, total});
    }
    const geometryResultIds: string[] = [], entityIds = [...new Set(segmentRows.map(row => text(row.targetEntityId)).filter(Boolean))];
    let sourceCount = 0;
    setTaskProgress({stage: "readingSourceGeometry", completed: 0, total: entityIds.length});
    for (let start = 0; start < entityIds.length; start += 200) {
      const selected = entityIds.slice(start, start + 200), allowed = new Set(selected);
      let offset: number | null = 0, snapshot: string | undefined;
      do {
        const response = unwrapToolResponse(await runTool("agent.cad", {...parameters(drawing), operation: "query_evidence", table: "entities", entityIds: selected,
          previewFirst: false, limit: 200, offset, ...(snapshot ? {expectedSnapshotId: snapshot} : {}),
          fieldNames: ["handle", "entityId", "entityType", "layer", "geometryJson", "containerType", "containerName"]}));
        const page = record(response.result.page);
        if (text(page.sourceSha256) !== text(record(first.result.page).sourceSha256) || Number(page.offset) !== offset) throw new Error("The geometry source changed.");
        const sourceRows = records(response.result.rows);
        if (sourceRows.some(row => !allowed.has(text(row.entityId)))) throw new Error("The geometry selection was not applied.");
        geometryResultIds.push(response.resultId); snapshot = text(page.snapshotId); offset = page.nextOffset == null ? null : Number(page.nextOffset);
        if (geometryResultIds.length > 32) throw new Error("Narrow the specialist geometry scope.");
        sourceCount += sourceRows.length; setTaskProgress({stage: "readingSourceGeometry", completed: sourceCount, total: entityIds.length});
      } while (offset !== null);
    }
    return {response: current, segmentRows, resultIds, geometryResultIds};
}
