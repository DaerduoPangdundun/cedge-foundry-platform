import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelDatasetRef,
  PlatformDatasetKernelLineageContract,
  PlatformDatasetKernelRowEvent,
  PlatformDatasetKernelSchemaGovernance,
  PlatformDatasetKernelSourceRef,
  PlatformDatasetKernelTransaction
} from "./platform_dataset_kernel_core.js";
import { platformDatasetKernelLineageFromDataset } from "./platform_dataset_kernel_runtime.js";

export interface PlatformDatasetKernelRowEventsRelation {
  collectionValid: boolean;
  entryBlockers: string[];
  relationValid: boolean;
  rowEvents: PlatformDatasetKernelRowEvent[];
}

export interface PlatformDatasetKernelTransactionProjectionRelations {
  activeViewRelationValid: boolean;
  rowEventsRelation: PlatformDatasetKernelRowEventsRelation;
  transactionRelationValid: boolean;
}

export function platformDatasetKernelTransactionProjectionRelations(input: {
  activeView: unknown;
  rowEvents: unknown;
  transaction: unknown;
}): PlatformDatasetKernelTransactionProjectionRelations {
  return {
    activeViewRelationValid: platformDatasetKernelActiveViewRelationReady(input.activeView),
    rowEventsRelation: platformDatasetKernelRowEventsRelation(input.rowEvents),
    transactionRelationValid: platformDatasetKernelTransactionRelationReady(input.transaction)
  };
}

export function platformDatasetKernelTransactionRelationReady(
  transaction: unknown
): transaction is PlatformDatasetKernelTransaction {
  return isPlainRecord(transaction)
    && isPlainRecord(transaction.dataset)
    && isPlainRecord(transaction.source);
}

export function platformDatasetKernelActiveViewRelationReady(
  activeView: unknown
): activeView is PlatformDatasetKernelActiveView {
  return isPlainRecord(activeView) && isPlainRecord(activeView.dataset);
}

export function platformDatasetKernelRowEventRelationEntryReady(
  rowEvent: unknown
): rowEvent is PlatformDatasetKernelRowEvent {
  return isPlainRecord(rowEvent)
    && isPlainRecord(rowEvent.source)
    && isPlainRecord(rowEvent.dataset);
}

export function platformDatasetKernelRowEventsRelation(rowEvents: unknown): PlatformDatasetKernelRowEventsRelation {
  const collectionValid = Array.isArray(rowEvents);
  if (!collectionValid) {
    return {
      collectionValid: false,
      entryBlockers: [],
      relationValid: false,
      rowEvents: []
    };
  }
  const entryBlockers: string[] = [];
  let validRowEvents: PlatformDatasetKernelRowEvent[] | undefined;
  for (let index = 0; index < rowEvents.length; index += 1) {
    const rowEvent = rowEvents[index];
    if (platformDatasetKernelRowEventRelationEntryReady(rowEvent)) {
      if (validRowEvents) validRowEvents.push(rowEvent);
      continue;
    }
    entryBlockers.push(`row_event_invalid:${index}`);
    if (!validRowEvents) {
      validRowEvents = rowEvents.slice(0, index) as PlatformDatasetKernelRowEvent[];
    }
  }
  return {
    collectionValid: true,
    entryBlockers,
    relationValid: !entryBlockers.length,
    rowEvents: validRowEvents ?? rowEvents
  };
}

export function platformDatasetKernelDuplicateRowEventBlockers(rowEvents: PlatformDatasetKernelRowEvent[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const event of rowEvents) {
    if (seen.has(event.eventId)) duplicates.add(event.eventId);
    seen.add(event.eventId);
  }
  return Array.from(duplicates).map((eventId) => `row_event_duplicate:${eventId}`);
}

export function platformDatasetKernelDuplicateRowIdBlockers(rowEvents: PlatformDatasetKernelRowEvent[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const event of rowEvents) {
    if (seen.has(event.rowId)) duplicates.add(event.rowId);
    seen.add(event.rowId);
  }
  return Array.from(duplicates).map((rowId) => `row_event_row_duplicate:${rowId}`);
}

export function platformDatasetKernelDuplicateSourcePrimaryKeyBlockers(
  rowEvents: PlatformDatasetKernelRowEvent[]
): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const event of rowEvents) {
    if (!nonBlankString(event.sourcePrimaryKey)) continue;
    const key = sourcePrimaryKeyIdentity(event);
    if (seen.has(key)) {
      duplicates.add(event.sourcePrimaryKey);
      continue;
    }
    seen.add(key);
  }
  return Array.from(duplicates).map((sourcePrimaryKey) =>
    `row_event_source_primary_key_duplicate:${sourcePrimaryKey}`
  );
}

export function platformDatasetKernelSourceOptionalKeyBlockers(
  source: PlatformDatasetKernelSourceRef,
  sourceInstanceIdBlocker: string,
  mirrorIdBlocker: string
): string[] {
  return [
    ...(source.sourceInstanceId === undefined || nonBlankString(source.sourceInstanceId)
      ? []
      : [sourceInstanceIdBlocker]),
    ...(source.mirrorId === undefined || nonBlankString(source.mirrorId) ? [] : [mirrorIdBlocker])
  ];
}

export function platformDatasetKernelDatasetOptionalKeyBlockers(
  dataset: PlatformDatasetKernelDatasetRef,
  blockers: {
    projectId: string;
    resourceId: string;
    resourceType: string;
    objectTypeId: string;
  }
): string[] {
  return [
    ...(dataset.projectId === undefined || nonBlankString(dataset.projectId) ? [] : [blockers.projectId]),
    ...(dataset.resourceId === undefined || nonBlankString(dataset.resourceId) ? [] : [blockers.resourceId]),
    ...(dataset.resourceType === undefined || nonBlankString(dataset.resourceType) ? [] : [blockers.resourceType]),
    ...(dataset.objectTypeId === undefined || nonBlankString(dataset.objectTypeId) ? [] : [blockers.objectTypeId])
  ];
}

export function platformDatasetKernelRowEventPayloadBlockers(payload: unknown, eventBlockerId: string): string[] {
  return isPlainRecord(payload) ? [] : [`row_event_payload_invalid:${eventBlockerId}`];
}

export function platformDatasetKernelRowEventDiagnosticsBlockers(
  diagnostics: unknown,
  eventBlockerId: string
): string[] {
  if (!Array.isArray(diagnostics)) return [`row_event_diagnostics_invalid:${eventBlockerId}`];
  return diagnostics.flatMap((diagnostic, index) =>
    nonBlankString(diagnostic) ? [] : [`row_event_diagnostic_invalid:${eventBlockerId}:${index}`]
  );
}

export function invalidPlatformDatasetKernelTransactionDataset(): PlatformDatasetKernelDatasetRef {
  return { datasetId: "invalid-transaction" };
}

export function invalidPlatformDatasetKernelTransactionLineage(): PlatformDatasetKernelLineageContract {
  return platformDatasetKernelLineageFromDataset({
    dataset: invalidPlatformDatasetKernelTransactionDataset(),
    upstream: [],
    evidence: ["dataset-transaction:invalid"]
  });
}

export function platformDatasetKernelPlainRelationReady(value: unknown): value is Record<string, unknown> {
  return isPlainRecord(value);
}

export function platformDatasetKernelSchemaGovernanceRelation(
  governance: unknown
): PlatformDatasetKernelSchemaGovernance | undefined {
  if (!isPlainRecord(governance)) return undefined;
  const relation: unknown = governance;
  return relation as PlatformDatasetKernelSchemaGovernance;
}

export function platformDatasetKernelSchemaGovernanceRelationBlockers(
  governance: unknown,
  blocker: string
): string[] {
  return governance === undefined || isPlainRecord(governance) ? [] : [blocker];
}

export function platformDatasetKernelLineageRelation(
  lineage: unknown
): PlatformDatasetKernelLineageContract | undefined {
  if (!isPlainRecord(lineage)) return undefined;
  const relation: unknown = lineage;
  return relation as PlatformDatasetKernelLineageContract;
}

export function platformDatasetKernelLineageRelationBlockers(lineage: unknown, blocker: string): string[] {
  return lineage === undefined || isPlainRecord(lineage) ? [] : [blocker];
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonBlankString(value: unknown): value is string {
  return typeof value === "string" && Boolean(value.trim());
}

function sourcePrimaryKeyIdentity(event: PlatformDatasetKernelRowEvent): string {
  return JSON.stringify([
    event.source.provider,
    event.source.sourceSystem ?? "",
    event.source.sourceId,
    event.sourcePrimaryKey ?? ""
  ]);
}
