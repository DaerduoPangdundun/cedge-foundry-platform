import type {
  CanvasSection,
  LayoutDirection,
  ObjectSetVariable,
  Page,
  PlacedWidget,
  WorkshopDataSource,
  WorkshopDraftRecord
} from "../workshopTypes";

export function workshopDraftFingerprint(input: {
  title: string;
  projectId: string;
  purpose: string;
  pages?: Page[];
  canvasSections: CanvasSection[];
  dataSources: WorkshopDataSource[];
  objectVariables: ObjectSetVariable[];
  placedWidgets: PlacedWidget[];
  layoutDirection: LayoutDirection;
  hideDividers: boolean;
}): string {
  return JSON.stringify(input);
}

function draftRecordUpdatedAt(record: WorkshopDraftRecord): string {
  return record.updatedAt || record.createdAt || "";
}

export function mergeWorkshopDraftRecords({
  currentRecords,
  fetchedRecords,
  preserveDraftId,
  preserveUpdatedAfter,
  projectId
}: {
  currentRecords: WorkshopDraftRecord[];
  fetchedRecords: WorkshopDraftRecord[];
  preserveDraftId?: string | null;
  preserveUpdatedAfter?: string | null;
  projectId: string;
}): WorkshopDraftRecord[] {
  const recordsById = new Map<string, WorkshopDraftRecord>();
  for (const record of fetchedRecords) {
    recordsById.set(record.draftId, record);
  }
  for (const record of currentRecords) {
    if (record.projectId !== projectId || recordsById.has(record.draftId)) continue;
    const shouldPreserve =
      Boolean(preserveDraftId && record.draftId === preserveDraftId) ||
      Boolean(preserveUpdatedAfter && draftRecordUpdatedAt(record) >= preserveUpdatedAfter);
    if (shouldPreserve) recordsById.set(record.draftId, record);
  }
  return [...recordsById.values()].sort((left, right) =>
    draftRecordUpdatedAt(right).localeCompare(draftRecordUpdatedAt(left))
  );
}
