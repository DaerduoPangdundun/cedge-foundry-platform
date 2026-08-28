import type { MachineryRuntimeProcessOutputResponse } from "#shared/machinery";
import type { WorkshopRuntimeObjectSet } from "../workshopTypes";
import { workshopRuntimeObjectFromPlatformRecord } from "./workshopObjectRuntime";

export function mergeMachineryRuntimeObjectSetPage(
  existing: WorkshopRuntimeObjectSet,
  output: MachineryRuntimeProcessOutputResponse,
  requestedCursor: string,
): WorkshopRuntimeObjectSet {
  if (existing.source.kind !== "machinery_process_output"
    || existing.nextCursor !== requestedCursor) return existing;
  const records = new Map(existing.records.map((record) => [
    `${record.objectTypeId}\u0000${record.id}`,
    record,
  ]));
  for (const record of output.items.map(workshopRuntimeObjectFromPlatformRecord)) {
    records.set(`${record.objectTypeId}\u0000${record.id}`, record);
  }
  const { nextCursor: _previousCursor, ...withoutCursor } = existing;
  return {
    ...withoutCursor,
    objectTypeId: output.objectTypeId,
    records: [...records.values()],
    total: output.total,
    totalMode: output.totalMode,
    hasMore: output.page.nextCursor !== null,
    ...(output.page.nextCursor ? { nextCursor: output.page.nextCursor } : {}),
  };
}
