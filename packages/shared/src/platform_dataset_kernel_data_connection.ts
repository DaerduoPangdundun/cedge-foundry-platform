import type {
  DataConnectionMirroredDatasetRowEventRecord,
  DataConnectionMirroredDatasetRowRecord,
  DataConnectionSourceMirrorRunRecord,
  DataConnectionSourceMirrorGovernanceResponse,
  DataConnectionWriteBackProposalRecord
} from "./data_connection.js";
import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelActiveViewMetadata,
  PlatformDatasetKernelDatasetRef,
  PlatformDatasetKernelActiveViewReadModel,
  PlatformDatasetKernelGovernedDatasetView,
  PlatformDatasetKernelGovernedReadModel,
  PlatformDatasetKernelLineageContract,
  PlatformDatasetKernelMetadata,
  PlatformDatasetKernelMirrorReadModel,
  PlatformDatasetKernelRowEventReadModel,
  PlatformDatasetKernelRowEvent,
  PlatformDatasetKernelSchemaGovernance,
  PlatformDatasetKernelTransactionOperation
} from "./platform_dataset_kernel_core.js";
import {
  platformMirrorKernelGovernanceFromDataConnection
} from "./platform_mirror_kernel_data_connection.js";
import {
  platformDatasetKernelActiveView,
  platformDatasetKernelActiveViewReadModelFromProvider,
  platformDatasetKernelActiveViewMetadataFromProvider,
  platformDatasetKernelGovernedDatasetView,
  platformDatasetKernelGovernedReadModelFromProvider,
  platformDatasetKernelLineageFromDataset,
  platformDatasetKernelLineageFromRowEvents,
  platformDatasetKernelMirrorReadModelFromProvider,
  platformDatasetKernelRowEventFromProvider,
  platformDatasetKernelRowEventReadModelFromProvider,
  platformDatasetKernelSchemaGovernance,
  platformDatasetKernelTransactionFromProvider
} from "./platform_dataset_kernel_runtime.js";
import {
  platformDatasetKernelReadModelFromTransactionProjectionPlan,
  platformDatasetKernelTransactionProjectionPlan,
  type PlatformDatasetKernelTransactionProjectionReadModel
} from "./platform_dataset_kernel_transaction_plan.js";
import {
  createPlatformDatasetKernelFixedCollectionDigestAccumulator,
  platformDatasetKernelFixedCollectionDigest,
  platformDatasetKernelFixedValueDigest
} from "./platform_dataset_kernel_fixed_digest.js";
import type {
  PlatformDatasetKernelFixedCollectionDigestAccumulator,
  PlatformDatasetKernelFixedCollectionDigestState
} from "./platform_dataset_kernel_fixed_digest.js";

export interface PlatformDatasetKernelDataConnectionActiveViewDigestAccumulator {
  readonly rowCount: number;
  add(rowId: string, contentDigest: string): void;
  remove(rowId: string, contentDigest: string): void;
  contentDigest(): string;
  state(): PlatformDatasetKernelFixedCollectionDigestState;
}

export function createPlatformDatasetKernelDataConnectionActiveViewDigestAccumulator(
  initial?: PlatformDatasetKernelFixedCollectionDigestState
): PlatformDatasetKernelDataConnectionActiveViewDigestAccumulator {
  const accumulator = createPlatformDatasetKernelFixedCollectionDigestAccumulator(
    "data-connection-active-view",
    initial
  );
  return dataConnectionActiveViewDigestAccumulator(accumulator);
}

export function platformDatasetKernelLineageFromDataConnectionRows(
  rows: DataConnectionMirroredDatasetRowRecord[],
  activeView: PlatformDatasetKernelActiveView
): PlatformDatasetKernelLineageContract {
  const firstRow = rows[0];
  return platformDatasetKernelLineageFromDataset({
    dataset: activeView.dataset,
    upstream: [{
      provider: "data_connection_mirror" as const,
      sourceId: firstRow?.sourceId ?? activeView.dataset.datasetId,
      ...(firstRow?.sourceInstanceId ? { sourceInstanceId: firstRow.sourceInstanceId } : {}),
      sourceSystem: firstRow?.provenance.sourceSystem ?? "data_connection_mirror",
      ...(firstRow?.mirrorId ? { mirrorId: firstRow.mirrorId } : {}),
      runId: firstRow?.lastRunId ?? activeView.transactionId ?? activeView.generatedAt
    }],
    evidence: [activeView.contentDigest ?? dataConnectionActiveViewContentDigest(rows)]
  });
}

export function platformDatasetKernelReadModelFromDataConnectionRows(
  rows: DataConnectionMirroredDatasetRowRecord[],
  options: Parameters<typeof platformDatasetKernelActiveViewFromDataConnectionRows>[1]
): PlatformDatasetKernelActiveViewReadModel {
  const activeView = platformDatasetKernelActiveViewFromDataConnectionRows(rows, options);
  return platformDatasetKernelActiveViewReadModelFromProvider("data_connection_mirror", {
    generatedAt: options.generatedAt,
    activeView,
    lineage: platformDatasetKernelLineageFromDataConnectionRows(rows, activeView)
  });
}

export function platformDatasetKernelReadModelFromDataConnectionRowEvents(
  events: DataConnectionMirroredDatasetRowEventRecord[],
  options: { generatedAt: string }
): PlatformDatasetKernelRowEventReadModel {
  const rowEvents = events.map((event) => platformDatasetKernelRowEventFromDataConnectionMirror(event));
  return platformDatasetKernelRowEventReadModelFromProvider("data_connection_mirror", {
    generatedAt: options.generatedAt,
    rowEvents,
    lineage: platformDatasetKernelLineageFromRowEvents(rowEvents)
  });
}

export function platformDatasetKernelWriteProjectionFromDataConnectionMirror(
  events: DataConnectionMirroredDatasetRowEventRecord[],
  rows: DataConnectionMirroredDatasetRowRecord[],
  options: { generatedAt: string; mirrorRun?: DataConnectionSourceMirrorRunRecord; transactionId?: string }
): PlatformDatasetKernelTransactionProjectionReadModel | undefined {
  const firstEvent = events[0];
  const mirrorRun = options.mirrorRun;
  if (!firstEvent && !mirrorRun) return undefined;
  const sourceRecord = firstEvent ?? mirrorRun!;
  const schemaGovernance = sourceRecord.provenance.schemaGovernance
    ? platformDatasetKernelSchemaGovernanceFromDataConnectionMirror(
        sourceRecord.provenance.schemaGovernance,
        sourceRecord.schemaVersion
      )
    : firstEvent
      ? platformDatasetKernelSchemaGovernanceFromDataConnectionMirrorEvents(events)
      : undefined;
  const transactionId = options.transactionId ?? (firstEvent ? mirrorWriteTransactionId(events) : mirrorRun!.runId);
  const rowEvents = events.map((event) =>
    platformDatasetKernelRowEventFromDataConnectionMirror(event, schemaGovernance, transactionId)
  );
  const activeView = platformDatasetKernelActiveViewFromDataConnectionRows(rows, {
    generatedAt: options.generatedAt,
    datasetId: sourceRecord.targetDatasetId ?? sourceRecord.mirrorId,
    ...(sourceRecord.projectId ? { projectId: sourceRecord.projectId } : {}),
    ...(sourceRecord.resourceId ? { resourceId: sourceRecord.resourceId } : {}),
    ...(sourceRecord.resourceType ? { resourceType: sourceRecord.resourceType } : {}),
    ...(sourceRecord.targetObjectTypeId ? { objectTypeId: sourceRecord.targetObjectTypeId } : {}),
    transactionId,
    ...(mirrorRun?.finishedAt ? { transactionCommittedAt: mirrorRun.finishedAt } : {}),
    ...(sourceRecord.schemaDigest ? { schemaDigest: sourceRecord.schemaDigest } : {})
  });
  const transaction = platformDatasetKernelTransactionFromProvider("data_connection_mirror", {
    transactionId,
    dataset: activeView.dataset,
    operation: mirrorRunTransactionOperation(mirrorRun?.mode)
      ?? (firstEvent ? mirrorWriteTransactionOperation(events) : "snapshot"),
    status: "committed",
    committedAt: latestMirrorEventTimestamp(events) ?? mirrorRun?.finishedAt ?? options.generatedAt,
    createdAt: earliestMirrorEventTimestamp(events) ?? mirrorRun?.startedAt ?? options.generatedAt,
    actor: "system:data_connection_mirror",
    source: {
      sourceId: sourceRecord.sourceId,
      ...(sourceRecord.sourceInstanceId ? { sourceInstanceId: sourceRecord.sourceInstanceId } : {}),
      sourceSystem: sourceRecord.provenance.sourceSystem,
      mirrorId: sourceRecord.mirrorId,
      runId: firstEvent ? firstEvent.runId : mirrorRun!.runId
    },
    metrics: {
      rowCount: events.length,
      ...(mirrorRun?.bytesMirrored !== undefined ? { byteCount: mirrorRun.bytesMirrored } : {})
    },
    ...(schemaGovernance ? { schemaGovernance } : {})
  });
  return platformDatasetKernelReadModelFromTransactionProjectionPlan(platformDatasetKernelTransactionProjectionPlan({
    provider: "data_connection_mirror",
    generatedAt: options.generatedAt,
    transaction,
    rowEvents,
    activeView,
    ...(schemaGovernance ? { schemaGovernance } : {})
  }));
}

export function platformDatasetKernelReadModelFromDataConnectionWriteBackProposals(
  proposals: DataConnectionWriteBackProposalRecord[],
  options: { generatedAt: string }
): PlatformDatasetKernelActiveViewReadModel {
  const activeView = dataConnectionWriteBackActiveView(proposals, {
    generatedAt: options.generatedAt,
    transactionId: `data-connection-writeback-read:${options.generatedAt}`,
    schemaDigest: dataConnectionWriteBackSchemaGovernance(proposals, options.generatedAt).schemaDigest
      ?? "data-connection-writeback:unknown-schema"
  });
  return platformDatasetKernelActiveViewReadModelFromProvider("data_connection_writeback", {
    generatedAt: options.generatedAt,
    activeView,
    lineage: dataConnectionWriteBackLineage(proposals, activeView.dataset)
  });
}

export function platformDatasetKernelMetadataFromDataConnectionRow(
  row: DataConnectionMirroredDatasetRowRecord,
  options: Omit<Parameters<typeof platformDatasetKernelActiveViewFromDataConnectionRows>[1], "generatedAt"> & {
    generatedAt?: string;
  } = {}
): PlatformDatasetKernelActiveViewMetadata {
  const activeView = platformDatasetKernelActiveViewFromDataConnectionRows([row], {
    generatedAt: options.generatedAt ?? row.updatedAt,
    datasetId: options.datasetId ?? row.targetDatasetId,
    projectId: options.projectId ?? row.projectId,
    resourceId: options.resourceId ?? row.resourceId,
    resourceType: options.resourceType ?? row.resourceType,
    objectTypeId: options.objectTypeId ?? row.targetObjectTypeId,
    ...(options.viewId ? { viewId: options.viewId } : {})
  });
  const schemaGovernance = row.provenance.schemaGovernance
    ? platformDatasetKernelSchemaGovernanceFromDataConnectionMirror(row.provenance.schemaGovernance, row.schemaVersion)
    : undefined;
  return platformDatasetKernelActiveViewMetadataFromProvider("data_connection_mirror", {
    activeView,
    ...(schemaGovernance ? { schemaGovernance } : {}),
    lineage: platformDatasetKernelLineageFromDataConnectionRows([row], activeView)
  });
}

export function platformDatasetKernelRowEventFromDataConnectionMirror(
  event: DataConnectionMirroredDatasetRowEventRecord,
  fallbackSchemaGovernance?: PlatformDatasetKernelSchemaGovernance,
  transactionId = event.runId
): PlatformDatasetKernelRowEvent {
  const schemaGovernance = event.provenance.schemaGovernance
    ? platformDatasetKernelSchemaGovernanceFromDataConnectionMirror(event.provenance.schemaGovernance, event.schemaVersion)
    : fallbackSchemaGovernance;
  const dataset = {
    datasetId: event.targetDatasetId ?? event.mirrorId,
    ...(event.projectId ? { projectId: event.projectId } : {}),
    ...(event.resourceId ? { resourceId: event.resourceId } : {}),
    ...(event.resourceType ? { resourceType: event.resourceType } : {}),
    ...(event.targetObjectTypeId ? { objectTypeId: event.targetObjectTypeId } : {})
  };
  const source = {
    sourceId: event.sourceId,
    ...(event.sourceInstanceId ? { sourceInstanceId: event.sourceInstanceId } : {}),
    sourceSystem: event.provenance.sourceSystem,
    mirrorId: event.mirrorId,
    runId: event.runId
  };

  return platformDatasetKernelRowEventFromProvider("data_connection_mirror", {
    eventId: event.eventId,
    rowId: event.rowId,
    dataset,
    operation: event.operation,
    transactionId,
    sourcePrimaryKey: event.sourcePrimaryKey,
    contentDigest: event.contentDigest,
    payload: event.payload,
    ...(event.searchText ? { searchText: event.searchText } : {}),
    committedAt: event.committedAt,
    ingestedAt: event.ingestedAt,
    ...(event.deletedAt ? { deletedAt: event.deletedAt } : {}),
    diagnostics: event.diagnostics,
    source,
    ...(schemaGovernance ? { schemaGovernance } : {}),
    lineage: platformDatasetKernelLineageFromDataset({
      dataset,
      upstream: [{
        provider: "data_connection_mirror",
        ...source
      }],
      evidence: [`data-connection-row-event:${event.eventId}`]
    })
  });
}

export function platformDatasetKernelReadModelFromDataConnectionMirrorGovernance(
  governance: Pick<DataConnectionSourceMirrorGovernanceResponse, "generatedAt" | "health" | "summary">
): PlatformDatasetKernelMirrorReadModel {
  return platformDatasetKernelMirrorReadModelFromProvider("data_connection_mirror", {
    generatedAt: governance.generatedAt,
    mirror: platformMirrorKernelGovernanceFromDataConnection(governance)
  });
}

export function platformDatasetKernelActiveViewFromDataConnectionRows(
  rows: DataConnectionMirroredDatasetRowRecord[],
  options: {
    generatedAt: string;
    datasetId?: string;
    projectId?: string;
    resourceId?: string;
    resourceType?: string;
    objectTypeId?: string;
    viewId?: string;
    transactionId?: string;
    transactionCommittedAt?: string;
    schemaDigest?: string;
  }
): PlatformDatasetKernelActiveView {
  const latestRow = rows
    .slice()
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0];
  const dataset = platformDatasetKernelDatasetRefFromMirroredRows(rows, options);
  return platformDatasetKernelActiveView({
    dataset,
    viewId: options.viewId ?? platformDatasetKernelActiveViewIdFromDataset(dataset),
    ...(options.transactionId ?? latestRow?.lastRunId ? { transactionId: options.transactionId ?? latestRow?.lastRunId } : {}),
    ...(options.transactionCommittedAt ?? latestRow?.updatedAt
      ? { transactionCommittedAt: options.transactionCommittedAt ?? latestRow?.updatedAt }
      : {}),
    rowCount: rows.filter((row) => row.active).length,
    contentDigest: dataConnectionActiveViewContentDigest(rows),
    ...(options.schemaDigest ?? latestRow?.schemaDigest ? { schemaDigest: options.schemaDigest ?? latestRow?.schemaDigest } : {}),
    generatedAt: options.generatedAt
  });
}

function platformDatasetKernelActiveViewIdFromDataset(dataset: PlatformDatasetKernelDatasetRef): string {
  return [
    "mirror-kernel:active-view",
    dataset.datasetId,
    dataset.objectTypeId
  ].filter(Boolean).join(":");
}

function dataConnectionActiveViewContentDigest(rows: DataConnectionMirroredDatasetRowRecord[]): string {
  const accumulator = createPlatformDatasetKernelDataConnectionActiveViewDigestAccumulator();
  for (const row of rows) {
    if (row.active) accumulator.add(row.rowId, row.contentDigest);
  }
  return accumulator.contentDigest();
}

function* activeDataConnectionRowDigests(
  rows: DataConnectionMirroredDatasetRowRecord[]
): Generator<unknown> {
  for (const row of rows) {
    if (row.active) yield [row.rowId, row.contentDigest];
  }
}

function dataConnectionActiveViewDigestAccumulator(
  accumulator: PlatformDatasetKernelFixedCollectionDigestAccumulator
): PlatformDatasetKernelDataConnectionActiveViewDigestAccumulator {
  return {
    get rowCount(): number {
      return accumulator.count;
    },
    add(rowId, contentDigest): void {
      accumulator.add([rowId, contentDigest]);
    },
    remove(rowId, contentDigest): void {
      accumulator.remove([rowId, contentDigest]);
    },
    contentDigest(): string {
      return accumulator.digest();
    },
    state(): PlatformDatasetKernelFixedCollectionDigestState {
      return accumulator.state();
    }
  };
}

export function platformDatasetKernelGovernedDatasetViewFromDataConnection(
  rows: DataConnectionMirroredDatasetRowRecord[],
  governance: DataConnectionSourceMirrorGovernanceResponse,
  options: {
    generatedAt: string;
    datasetId?: string;
    projectId?: string;
    resourceId?: string;
    resourceType?: string;
    objectTypeId?: string;
    viewId?: string;
  }
): PlatformDatasetKernelGovernedDatasetView {
  const activeView = platformDatasetKernelActiveViewFromDataConnectionRows(rows, options);
  const lineage = platformDatasetKernelLineageFromDataConnectionRows(rows, activeView);
  return platformDatasetKernelGovernedDatasetView({
    activeView,
    mirror: platformMirrorKernelGovernanceFromDataConnection(governance),
    lineage: platformDatasetKernelLineageFromDataset({
      dataset: activeView.dataset,
      upstream: lineage.upstream,
      evidence: [
        `mirror-kernel:governance:${governance.generatedAt}`,
        ...lineage.evidence
      ]
    })
  });
}

export function platformDatasetKernelReadModelFromDataConnectionGovernedDataset(
  rows: DataConnectionMirroredDatasetRowRecord[],
  governance: DataConnectionSourceMirrorGovernanceResponse,
  options: Parameters<typeof platformDatasetKernelGovernedDatasetViewFromDataConnection>[2]
): PlatformDatasetKernelGovernedReadModel {
  const kernel = platformDatasetKernelGovernedDatasetViewFromDataConnection(rows, governance, options);
  return platformDatasetKernelGovernedReadModelFromProvider("data_connection_mirror", {
    generatedAt: options.generatedAt,
    activeView: kernel.activeView,
    mirror: kernel.mirror,
    lineage: kernel.lineage
  });
}

export function platformDatasetKernelSchemaGovernanceFromDataConnectionMirror(
  governance: NonNullable<DataConnectionMirroredDatasetRowRecord["provenance"]["schemaGovernance"]>,
  schemaVersion?: string
): PlatformDatasetKernelSchemaGovernance {
  return platformDatasetKernelSchemaGovernance({
    schemaDigest: governance.schemaDigest,
    ...(schemaVersion ? { schemaVersion } : {}),
    fieldFingerprint: governance.fieldFingerprint,
    reviewState: governance.publication.reviewState,
    changeStatus: governance.change?.status,
    evidence: governance.evidence
  });
}

function platformDatasetKernelSchemaGovernanceFromDataConnectionMirrorEvents(
  events: DataConnectionMirroredDatasetRowEventRecord[]
): PlatformDatasetKernelSchemaGovernance {
  const firstEvent = events[0]!;
  const fieldFingerprint = dataConnectionMirrorEventFieldFingerprint(events);
  return platformDatasetKernelSchemaGovernance({
    schemaDigest: firstEvent.schemaDigest ?? `data-connection-mirror-schema:${firstEvent.targetDatasetId ?? firstEvent.mirrorId}:${fieldFingerprint}`,
    ...(firstEvent.schemaVersion ? { schemaVersion: firstEvent.schemaVersion } : {}),
    fieldFingerprint,
    reviewState: "data_connection_mirror_schema_tracked",
    changeStatus: "unchanged",
    evidence: [
      `data-connection-mirror-schema:${firstEvent.mirrorId}`,
      `data-connection-mirror-source:${firstEvent.sourceId}`,
      `data-connection-mirror-run:${firstEvent.runId}`
    ]
  });
}

function dataConnectionMirrorEventFieldFingerprint(
  events: DataConnectionMirroredDatasetRowEventRecord[]
): string {
  const fields = Array.from(new Set(events.flatMap((event) => Object.keys(event.payload ?? {}))))
    .sort();
  return fields.length ? `fields:${fields.join("|")}` : "fields:none";
}

function dataConnectionWriteBackActiveView(
  proposals: DataConnectionWriteBackProposalRecord[],
  options: {
    generatedAt: string;
    transactionId: string;
    schemaDigest: string;
  }
): PlatformDatasetKernelActiveView {
  const dataset = dataConnectionWriteBackDatasetRef(proposals);
  return platformDatasetKernelActiveView({
    dataset,
    viewId: `data-connection-writeback:active-view:${dataset.datasetId}`,
    transactionId: options.transactionId,
    transactionCommittedAt: options.generatedAt,
    rowCount: proposals.length,
    contentDigest: dataConnectionWriteBackProposalsContentDigest(proposals),
    schemaDigest: options.schemaDigest,
    generatedAt: options.generatedAt
  });
}

function dataConnectionWriteBackSchemaGovernance(
  proposals: DataConnectionWriteBackProposalRecord[],
  transactionId: string
): PlatformDatasetKernelSchemaGovernance {
  const statuses = uniqueSorted(proposals.map((proposal) => proposal.status));
  const actions = uniqueSorted(proposals.map((proposal) => proposal.action));
  const fieldFingerprint = [
    "fields:proposalId|status|approvalRequired|executionMode|projectId|resourceId|sourceTypeId|objectRef|operationId|records|executionAttempts|fieldReconciliations",
    `statuses:${statuses.join("|") || "none"}`,
    `actions:${actions.join("|") || "none"}`
  ].join(";");
  return platformDatasetKernelSchemaGovernance({
    schemaDigest: `data-connection-writeback:${fieldFingerprint}`,
    schemaVersion: "data-connection-writeback.v1",
    fieldFingerprint,
    reviewState: "data_connection_writeback_schema_tracked",
    changeStatus: "unchanged",
    evidence: [
      `data-connection-writeback-schema:${transactionId}`,
      ...statuses.map((status) => `data-connection-writeback-status:${status}`),
      ...actions.map((action) => `data-connection-writeback-action:${action}`)
    ]
  });
}

function dataConnectionWriteBackLineage(
  proposals: DataConnectionWriteBackProposalRecord[],
  dataset: PlatformDatasetKernelDatasetRef,
  transactionId?: string
): PlatformDatasetKernelLineageContract {
  const firstProposal = proposals[0];
  return platformDatasetKernelLineageFromDataset({
    dataset,
    upstream: firstProposal
      ? [dataConnectionWriteBackSourceRef(firstProposal, transactionId ?? firstProposal.operationId)]
      : [{
          provider: "data_connection_writeback",
          sourceId: "data-connection-writeback",
          sourceSystem: "data_connection_writeback",
          runId: transactionId ?? "read"
        }],
    evidence: [dataConnectionWriteBackProposalsContentDigest(proposals)]
  });
}

function dataConnectionWriteBackDatasetRef(
  proposals: DataConnectionWriteBackProposalRecord[]
): PlatformDatasetKernelDatasetRef {
  const firstProposal = proposals[0];
  return {
    datasetId: "data-connection-writeback-proposals",
    ...(firstProposal?.projectId ? { projectId: firstProposal.projectId } : {}),
    ...(firstProposal?.resourceId ? { resourceId: firstProposal.resourceId } : {}),
    ...(firstProposal?.resourceType ? { resourceType: firstProposal.resourceType } : {})
  };
}

function dataConnectionWriteBackSourceRef(
  proposal: DataConnectionWriteBackProposalRecord | undefined,
  transactionId: string
) {
  return {
    provider: "data_connection_writeback" as const,
    sourceId: proposal?.sourceId ?? proposal?.sourceTypeId ?? "data-connection-writeback",
    sourceSystem: "data-connection",
    runId: transactionId
  };
}

function dataConnectionWriteBackProposalsContentDigest(proposals: DataConnectionWriteBackProposalRecord[]): string {
  return platformDatasetKernelFixedCollectionDigest(
    "data-connection-writeback-proposals",
    dataConnectionWriteBackProposalDigests(proposals)
  );
}

function* dataConnectionWriteBackProposalDigests(
  proposals: DataConnectionWriteBackProposalRecord[]
): Generator<string> {
  for (const proposal of proposals) yield dataConnectionWriteBackProposalContentDigest(proposal);
}

function dataConnectionWriteBackProposalContentDigest(proposal: DataConnectionWriteBackProposalRecord): string {
  return platformDatasetKernelFixedValueDigest("data-connection-writeback-proposal", [
    proposal.proposalId,
    proposal.status,
    proposal.operationId,
    proposal.executionOperationId,
    proposal.recordCount,
    proposal.completedCount,
    proposal.blockedCount,
    proposal.records,
    proposal.executionAttempts,
    proposal.fieldReconciliations
  ]);
}

function uniqueSorted(values: string[]): string[] {
  return Array.from(new Set(values.filter(Boolean))).sort();
}

function platformDatasetKernelDatasetRefFromMirroredRows(
  rows: DataConnectionMirroredDatasetRowRecord[],
  options: {
    datasetId?: string;
    projectId?: string;
    resourceId?: string;
    resourceType?: string;
    objectTypeId?: string;
  }
): PlatformDatasetKernelDatasetRef {
  const firstRow = rows[0];
  return {
    datasetId: options.datasetId ?? firstRow?.targetDatasetId ?? firstRow?.mirrorId ?? "data-connection:mirrored-dataset",
    ...(options.projectId ?? firstRow?.projectId ? { projectId: options.projectId ?? firstRow?.projectId } : {}),
    ...(options.resourceId ?? firstRow?.resourceId ? { resourceId: options.resourceId ?? firstRow?.resourceId } : {}),
    ...(options.resourceType ?? firstRow?.resourceType ? { resourceType: options.resourceType ?? firstRow?.resourceType } : {}),
    ...(options.objectTypeId ?? firstRow?.targetObjectTypeId
      ? { objectTypeId: options.objectTypeId ?? firstRow?.targetObjectTypeId }
      : {})
  };
}

function mirrorWriteTransactionId(events: DataConnectionMirroredDatasetRowEventRecord[]): string {
  const firstRunId = events[0]?.runId;
  if (firstRunId && events.every((event) => event.runId === firstRunId)) return firstRunId;
  return platformDatasetKernelFixedCollectionDigest("mirror-write:mixed-run", dataConnectionRunIds(events));
}

function* dataConnectionRunIds(events: DataConnectionMirroredDatasetRowEventRecord[]): Generator<string> {
  for (const event of events) yield event.runId;
}

function mirrorWriteTransactionOperation(
  events: DataConnectionMirroredDatasetRowEventRecord[]
): PlatformDatasetKernelTransactionOperation {
  if (events.every((event) => event.operation === "delete")) return "delete";
  if (events.every((event) => event.operation === "upsert")) return "append";
  return "update";
}

function mirrorRunTransactionOperation(
  mode: DataConnectionSourceMirrorRunRecord["mode"] | undefined
): PlatformDatasetKernelTransactionOperation | undefined {
  if (mode === "snapshot" || mode === "append" || mode === "update") return mode;
  if (mode === "incremental" || mode === "cdc") return "append";
  return undefined;
}

function latestMirrorEventTimestamp(events: DataConnectionMirroredDatasetRowEventRecord[]): string | undefined {
  let latest: string | undefined;
  for (const event of events) {
    if (!latest || event.committedAt > latest) latest = event.committedAt;
  }
  return latest;
}

function earliestMirrorEventTimestamp(events: DataConnectionMirroredDatasetRowEventRecord[]): string | undefined {
  let earliest: string | undefined;
  for (const event of events) {
    if (!earliest || event.committedAt < earliest) earliest = event.committedAt;
  }
  return earliest;
}
