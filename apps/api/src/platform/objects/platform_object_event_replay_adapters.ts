import { createHash } from "node:crypto";
import type {
  PlatformObjectEventReplayAdapterDescriptor,
  PlatformObjectEventReplayStagingProjection
} from "#shared/objects";
import type { PipelineEventReplaySourceDeclaration } from "#shared";

export interface PlatformObjectEventReplayAdapterInput {
  planDigest: string;
  requestedAt: string;
  declaration: PipelineEventReplaySourceDeclaration;
  columns: Array<{ key: string }>;
  rows: string[][];
}

export interface PlatformObjectEventReplayAdapter {
  descriptor: PlatformObjectEventReplayAdapterDescriptor;
  stage(input: PlatformObjectEventReplayAdapterInput): PlatformObjectEventReplayStagingProjection;
  materialize(input: PlatformObjectEventReplayAdapterInput): PlatformObjectEventReplayMaterializedState;
}

export interface PlatformObjectEventReplayMaterializedState {
  upsertRows: Array<Record<string, string>>;
  deletedRows: Array<Record<string, string>>;
  identityDigest: string;
}

const FULL_OBJECT_STATE_ADAPTER: PlatformObjectEventReplayAdapter = {
  descriptor: {
    adapterId: "platform.full-object-state-replay",
    version: "1",
    payloadMode: "full_object_state",
    supportedModes: ["append_events", "change_log"],
    deterministic: true,
    isolatedStagingRequired: true
  },
  stage: stageFullObjectState,
  materialize: materializeFullObjectState
};

const ADAPTERS: readonly PlatformObjectEventReplayAdapter[] = [FULL_OBJECT_STATE_ADAPTER];

export function resolvePlatformObjectEventReplayAdapter(
  declaration: PipelineEventReplaySourceDeclaration
): PlatformObjectEventReplayAdapter | undefined {
  return ADAPTERS.find((adapter) =>
    adapter.descriptor.payloadMode === declaration.payloadMode &&
    adapter.descriptor.supportedModes.includes(declaration.mode)
  );
}

function materializeFullObjectState(
  input: PlatformObjectEventReplayAdapterInput
): PlatformObjectEventReplayMaterializedState {
  const indexes = new Map(input.columns.map((column, index) => [column.key, index]));
  const eventTimeIndex = indexes.get(input.declaration.eventTimeColumnKey);
  const sequenceIndex = input.declaration.sequenceColumnKey
    ? indexes.get(input.declaration.sequenceColumnKey)
    : undefined;
  const operationIndex = input.declaration.operationColumnKey
    ? indexes.get(input.declaration.operationColumnKey)
    : undefined;
  const identityIndexes = input.declaration.objectIdentityColumnKeys.map((key) => indexes.get(key));
  if (eventTimeIndex === undefined || identityIndexes.some((index) => index === undefined)) {
    throw new Error("event replay materialization input no longer matches the approved adapter schema");
  }
  const requestedAtMs = Date.parse(input.requestedAt);
  const eligible = input.rows.map((row, ordinal) => ({ row, ordinal, eventAt: Date.parse(row[eventTimeIndex] ?? "") }))
    .filter((event) => Number.isFinite(event.eventAt) && event.eventAt <= requestedAtMs)
    .sort((left, right) => left.eventAt - right.eventAt || sequenceValue(left.row, sequenceIndex) - sequenceValue(right.row, sequenceIndex) || left.ordinal - right.ordinal);
  const state = new Map<string, string[]>();
  const deleted = new Map<string, string[]>();
  for (const event of eligible) {
    const identity = JSON.stringify(identityIndexes.map((index) => event.row[index!] ?? ""));
    const operation = operationIndex === undefined ? "upsert" : (event.row[operationIndex] ?? "").trim().toLowerCase();
    if (operation === "delete") {
      state.delete(identity);
      deleted.set(identity, event.row);
    } else {
      state.set(identity, event.row);
      deleted.delete(identity);
    }
  }
  const rowRecord = (row: string[]) => Object.fromEntries(
    input.columns.map((column, index) => [column.key, row[index] ?? ""])
  );
  const identities = [...state.keys()].sort();
  return {
    upsertRows: identities.map((identity) => rowRecord(state.get(identity)!)),
    deletedRows: [...deleted.keys()].sort().map((identity) => rowRecord(deleted.get(identity)!)),
    identityDigest: digest(identities)
  };
}

function stageFullObjectState(input: PlatformObjectEventReplayAdapterInput): PlatformObjectEventReplayStagingProjection {
  const indexes = new Map(input.columns.map((column, index) => [column.key, index]));
  const eventTimeIndex = indexes.get(input.declaration.eventTimeColumnKey);
  const sequenceIndex = input.declaration.sequenceColumnKey
    ? indexes.get(input.declaration.sequenceColumnKey)
    : undefined;
  const operationIndex = input.declaration.operationColumnKey
    ? indexes.get(input.declaration.operationColumnKey)
    : undefined;
  const identityIndexes = input.declaration.objectIdentityColumnKeys.map((key) => indexes.get(key));
  if (eventTimeIndex === undefined || identityIndexes.some((index) => index === undefined)) {
    return blockedStaging(input.planDigest, input.rows.length, "adapter_input_schema_changed");
  }
  const requestedAtMs = Date.parse(input.requestedAt);
  const eligible = input.rows.map((row, ordinal) => ({ row, ordinal, eventAt: Date.parse(row[eventTimeIndex] ?? "") }))
    .filter((event) => Number.isFinite(event.eventAt) && event.eventAt <= requestedAtMs)
    .sort((left, right) => left.eventAt - right.eventAt || sequenceValue(left.row, sequenceIndex) - sequenceValue(right.row, sequenceIndex) || left.ordinal - right.ordinal);
  const state = new Map<string, string[]>();
  let upserts = 0;
  let deletes = 0;
  for (const event of eligible) {
    const identity = JSON.stringify(identityIndexes.map((index) => event.row[index!] ?? ""));
    const operation = operationIndex === undefined ? "upsert" : (event.row[operationIndex] ?? "").trim().toLowerCase();
    if (operation === "delete") {
      state.delete(identity);
      deletes += 1;
    } else {
      state.set(identity, event.row);
      upserts += 1;
    }
  }
  const identities = [...state.keys()].sort();
  return {
    kind: "event_replay_staging_projection",
    planDigest: input.planDigest,
    generatedAt: new Date().toISOString(),
    readOnly: true,
    publishExposed: false,
    officialHistoryWritten: false,
    inputEvents: input.rows.length,
    appliedEvents: eligible.length,
    ignoredFutureEvents: input.rows.length - eligible.length,
    stagedObjects: state.size,
    upserts,
    deletes,
    identityDigest: digest(identities),
    blockers: []
  };
}

function sequenceValue(row: string[], index: number | undefined): number {
  if (index === undefined) return 0;
  const numeric = Number(row[index]);
  return Number.isFinite(numeric) ? numeric : 0;
}

function blockedStaging(planDigest: string, inputEvents: number, blocker: string): PlatformObjectEventReplayStagingProjection {
  return {
    kind: "event_replay_staging_projection",
    planDigest,
    generatedAt: new Date().toISOString(),
    readOnly: true,
    publishExposed: false,
    officialHistoryWritten: false,
    inputEvents,
    appliedEvents: 0,
    ignoredFutureEvents: inputEvents,
    stagedObjects: 0,
    upserts: 0,
    deletes: 0,
    identityDigest: digest([]),
    blockers: [blocker]
  };
}

export function digest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
