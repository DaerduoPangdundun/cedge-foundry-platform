import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelActiveViewReadModel,
  PlatformDatasetKernelContractPrimitive,
  PlatformDatasetKernelDatasetRef,
  PlatformDatasetKernelLineageContract,
  PlatformDatasetKernelProvider,
  PlatformDatasetKernelPrimitiveTableId,
  PlatformDatasetKernelRowEvent,
  PlatformDatasetKernelRowEventReadModel,
  PlatformDatasetKernelSchemaGovernance,
  PlatformDatasetKernelTransaction,
  PlatformDatasetKernelTransactionReadModel
} from "./platform_dataset_kernel_core.js";
import {
  PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS,
  PLATFORM_DATASET_KERNEL_VERSION
} from "./platform_dataset_kernel_core.js";
import { platformDatasetKernelReadModelFromProvider } from "./platform_dataset_kernel_runtime.js";
import { platformDatasetKernelFixedCollectionDigest } from "./platform_dataset_kernel_fixed_digest.js";
import {
  platformDatasetKernelProjectionProviderBlockers as projectionProviderBlockers,
  platformDatasetKernelTransactionOperationBlockers as transactionOperationBlockers,
  platformDatasetKernelTransactionStatusBlockers as transactionStatusBlockers
} from "./platform_dataset_kernel_transaction_domains.js";
import {
  platformDatasetKernelActiveViewBlockers as activeViewBlockers
} from "./platform_dataset_kernel_transaction_active_view.js";
import { platformDatasetKernelTransactionIdentityBlockers as transactionIdentityBlockers } from "./platform_dataset_kernel_transaction_identity.js";
import { platformDatasetKernelRowEventsBlockers as rowEventsBlockers } from "./platform_dataset_kernel_transaction_row_events.js";
import { platformDatasetKernelTransactionSourceBlockers as transactionSourceBlockers } from "./platform_dataset_kernel_transaction_source.js";
import { platformDatasetKernelTransactionMetricsBlockers as transactionMetricsBlockers } from "./platform_dataset_kernel_transaction_metrics.js";
import {
  platformDatasetKernelProjectionPlanGeneratedAtBlockers as projectionPlanGeneratedAtBlockers,
  platformDatasetKernelProjectionPlanTimeBlockers as projectionPlanTimeBlockers,
  platformDatasetKernelTransactionTimeBlockers as transactionTimeBlockers
} from "./platform_dataset_kernel_transaction_temporal.js";
import {
  platformDatasetKernelLineageBlockers,
  platformDatasetKernelProjectionLineage
} from "./platform_dataset_kernel_transaction_lineage.js";
import {
  platformDatasetKernelSchemaGovernanceBlockers
} from "./platform_dataset_kernel_transaction_schema_governance.js";
import {
  type PlatformDatasetKernelTransactionProjectionRelations,
  invalidPlatformDatasetKernelTransactionDataset,
  invalidPlatformDatasetKernelTransactionLineage,
  platformDatasetKernelDatasetOptionalKeyBlockers as datasetOptionalKeyBlockers,
  platformDatasetKernelTransactionProjectionRelations
} from "./platform_dataset_kernel_transaction_relations.js";

export type PlatformDatasetKernelTransactionProjectionPlanStatus = "ready" | "blocked";
export type PlatformDatasetKernelTransactionCommitDecision = "commit" | "reject";

export interface PlatformDatasetKernelTransactionCommitContract {
  kind: "platform_dataset_kernel_transaction_commit_contract";
  contractVersion: typeof PLATFORM_DATASET_KERNEL_VERSION;
  provider: PlatformDatasetKernelProvider;
  dataset: PlatformDatasetKernelDatasetRef;
  transactionId: string;
  decision: PlatformDatasetKernelTransactionCommitDecision;
  blockers: string[];
  primitiveTableIds: PlatformDatasetKernelPrimitiveTableId[];
  requiredPrimitives: Array<{
    primitive: PlatformDatasetKernelContractPrimitive;
    tableId: PlatformDatasetKernelPrimitiveTableId;
    recordId?: string;
  }>;
  rowEventCount: number;
  rowEventRecordIdsDigest?: string;
  activeView: {
    viewId: string;
    transactionId?: string;
    recordId?: string;
  };
  schemaGovernance?: {
    schemaDigest?: string;
    recordId?: string;
  };
  lineage: {
    upstreamCount: number;
    downstreamCount: number;
    recordId?: string;
  };
}

export interface PlatformDatasetKernelTransactionProjectionPlan {
  kind: "platform_dataset_kernel_transaction_projection_plan";
  contractVersion: typeof PLATFORM_DATASET_KERNEL_VERSION;
  provider: PlatformDatasetKernelProvider;
  generatedAt: string;
  dataset: PlatformDatasetKernelDatasetRef;
  transaction: PlatformDatasetKernelTransaction;
  rowEvents: PlatformDatasetKernelRowEvent[];
  activeView: PlatformDatasetKernelActiveView;
  schemaGovernance?: PlatformDatasetKernelSchemaGovernance;
  lineage: PlatformDatasetKernelLineageContract;
  status: PlatformDatasetKernelTransactionProjectionPlanStatus;
  blockers: string[];
  commitContract: PlatformDatasetKernelTransactionCommitContract;
}

export type PlatformDatasetKernelTransactionProjectionReadModel =
  PlatformDatasetKernelActiveViewReadModel
  & PlatformDatasetKernelTransactionReadModel
  & PlatformDatasetKernelRowEventReadModel
  & {
    projectionPlan: Pick<
      PlatformDatasetKernelTransactionProjectionPlan,
      "kind" | "provider" | "status" | "blockers" | "commitContract"
    >;
  };

export interface PlatformDatasetKernelStreamingRowEventSummary {
  count: number;
  recordIdsDigest?: string;
}

export type PlatformDatasetKernelStreamingTransactionProjectionReadModel =
  Omit<PlatformDatasetKernelTransactionProjectionReadModel, "rowEvents" | "projectionPlan">
  & {
    rowEventSummary: PlatformDatasetKernelStreamingRowEventSummary;
    projectionPlan: Pick<
      PlatformDatasetKernelTransactionProjectionPlan,
      "kind" | "provider" | "status" | "blockers" | "commitContract"
    > & { streaming: true };
  };

export function platformDatasetKernelTransactionProjectionPlan(
  input: Omit<PlatformDatasetKernelTransactionProjectionPlan, "kind" | "contractVersion" | "dataset" | "lineage" | "status" | "blockers" | "commitContract"> & {
    lineage?: PlatformDatasetKernelLineageContract;
  }
): PlatformDatasetKernelTransactionProjectionPlan {
  const relations = platformDatasetKernelTransactionProjectionRelations(input);
  const lineage = input.lineage
    ?? (relations.transactionRelationValid
      ? platformDatasetKernelProjectionLineage({ ...input, rowEvents: relations.rowEventsRelation.rowEvents })
      : invalidPlatformDatasetKernelTransactionLineage());
  const blockers = platformDatasetKernelTransactionProjectionBlockers({
    ...input,
    rowEvents: relations.rowEventsRelation.rowEvents,
    lineage
  }, {
    relations
  });
  const dataset = relations.transactionRelationValid
    ? input.transaction.dataset
    : invalidPlatformDatasetKernelTransactionDataset();
  const status = blockers.length ? "blocked" : "ready";
  return {
    kind: "platform_dataset_kernel_transaction_projection_plan",
    contractVersion: PLATFORM_DATASET_KERNEL_VERSION,
    ...input,
    rowEvents: relations.rowEventsRelation.rowEvents,
    dataset,
    lineage,
    status,
    blockers,
    commitContract: platformDatasetKernelTransactionCommitContract({
      provider: input.provider,
      dataset,
      transaction: input.transaction,
      rowEvents: relations.rowEventsRelation.rowEvents,
      activeView: input.activeView,
      schemaGovernance: input.schemaGovernance,
      lineage,
      status,
      blockers
    })
  };
}

export function platformDatasetKernelReadModelFromTransactionProjectionPlan(
  plan: PlatformDatasetKernelTransactionProjectionPlan
): PlatformDatasetKernelTransactionProjectionReadModel {
  return platformDatasetKernelReadModelFromProvider(plan.provider, {
    generatedAt: plan.generatedAt,
    dataset: plan.dataset,
    transactions: [plan.transaction],
    rowEvents: plan.rowEvents,
    activeView: plan.activeView,
    ...(plan.schemaGovernance ? { schemaGovernance: plan.schemaGovernance } : {}),
    lineage: plan.lineage,
    projectionPlan: {
      kind: plan.kind,
      provider: plan.provider,
      status: plan.status,
      blockers: plan.blockers,
      commitContract: plan.commitContract
    }
  });
}

export function platformDatasetKernelStreamingTransactionProjection(
  input: {
    provider: PlatformDatasetKernelProvider;
    generatedAt: string;
    transaction: PlatformDatasetKernelTransaction;
    activeView: PlatformDatasetKernelActiveView;
    rowEventSummary: PlatformDatasetKernelStreamingRowEventSummary;
    schemaGovernance?: PlatformDatasetKernelSchemaGovernance;
    lineage: PlatformDatasetKernelLineageContract;
  }
): PlatformDatasetKernelStreamingTransactionProjectionReadModel {
  const relations = platformDatasetKernelTransactionProjectionRelations({
    transaction: input.transaction,
    activeView: input.activeView,
    rowEvents: []
  });
  const summaryBlockers = platformDatasetKernelStreamingRowEventSummaryBlockers(input.rowEventSummary);
  const blockers = [
    ...platformDatasetKernelTransactionProjectionBlockers({
      ...input,
      rowEvents: []
    }, {
      relations,
      streamingRowEventCount: input.rowEventSummary.count
    }),
    ...summaryBlockers
  ];
  const status = blockers.length ? "blocked" : "ready";
  const commitContract = platformDatasetKernelTransactionCommitContractFromSummary({
    provider: input.provider,
    dataset: input.transaction.dataset,
    transaction: input.transaction,
    activeView: input.activeView,
    schemaGovernance: input.schemaGovernance,
    lineage: input.lineage,
    status,
    blockers,
    rowEventCount: input.rowEventSummary.count,
    rowEventRecordIdsDigest: input.rowEventSummary.recordIdsDigest
  });
  return platformDatasetKernelReadModelFromProvider(input.provider, {
    generatedAt: input.generatedAt,
    dataset: input.transaction.dataset,
    transactions: [input.transaction],
    activeView: input.activeView,
    ...(input.schemaGovernance ? { schemaGovernance: input.schemaGovernance } : {}),
    lineage: input.lineage,
    rowEventSummary: input.rowEventSummary,
    projectionPlan: {
      kind: "platform_dataset_kernel_transaction_projection_plan",
      provider: input.provider,
      status,
      blockers,
      commitContract,
      streaming: true as const
    }
  });
}

function platformDatasetKernelTransactionCommitContract(input: Pick<
  PlatformDatasetKernelTransactionProjectionPlan,
  "provider" | "dataset" | "transaction" | "rowEvents" | "activeView" | "schemaGovernance" | "lineage" | "status" | "blockers"
>): PlatformDatasetKernelTransactionCommitContract {
  return platformDatasetKernelTransactionCommitContractFromSummary({
    provider: input.provider,
    dataset: input.dataset,
    transaction: input.transaction,
    activeView: input.activeView,
    schemaGovernance: input.schemaGovernance,
    lineage: input.lineage,
    status: input.status,
    blockers: input.blockers,
    rowEventCount: input.rowEvents.length,
    ...(input.rowEvents.length ? {
      rowEventRecordIdsDigest: platformDatasetKernelFixedCollectionDigest(
        "dataset-kernel-row-event-record-ids",
        platformDatasetKernelRowEventRecordIds(input.rowEvents)
      )
    } : {})
  });
}

function platformDatasetKernelTransactionCommitContractFromSummary(input: {
  provider: PlatformDatasetKernelProvider;
  dataset: PlatformDatasetKernelDatasetRef;
  transaction: PlatformDatasetKernelTransaction;
  activeView: PlatformDatasetKernelActiveView;
  schemaGovernance?: PlatformDatasetKernelSchemaGovernance;
  lineage: PlatformDatasetKernelLineageContract;
  status: PlatformDatasetKernelTransactionProjectionPlanStatus;
  blockers: string[];
  rowEventCount: number;
  rowEventRecordIdsDigest?: string;
}): PlatformDatasetKernelTransactionCommitContract {
  const requiredPrimitives: PlatformDatasetKernelTransactionCommitContract["requiredPrimitives"] = [
    {
      primitive: "dataset_transaction",
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
      ...(input.transaction.recordId !== undefined ? { recordId: input.transaction.recordId } : {})
    },
    ...(input.rowEventCount ? [{
      primitive: "row_event" as const,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.row_event,
    }] : []),
    {
      primitive: "active_view",
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.active_view,
      ...(input.activeView.recordId !== undefined ? { recordId: input.activeView.recordId } : {})
    },
    ...(input.schemaGovernance ? [{
      primitive: "schema_governance" as const,
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.schema_governance,
      ...(input.schemaGovernance.recordId !== undefined ? { recordId: input.schemaGovernance.recordId } : {})
    }] : []),
    {
      primitive: "lineage_contract",
      tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.lineage_contract,
      ...(input.lineage.recordId !== undefined ? { recordId: input.lineage.recordId } : {})
    }
  ];
  return {
    kind: "platform_dataset_kernel_transaction_commit_contract",
    contractVersion: PLATFORM_DATASET_KERNEL_VERSION,
    provider: input.provider,
    dataset: input.dataset,
    transactionId: input.transaction.transactionId,
    decision: input.status === "ready" ? "commit" : "reject",
    blockers: input.blockers,
    primitiveTableIds: [...new Set(requiredPrimitives.map((primitive) => primitive.tableId))],
    requiredPrimitives,
    rowEventCount: input.rowEventCount,
    ...(input.rowEventRecordIdsDigest ? { rowEventRecordIdsDigest: input.rowEventRecordIdsDigest } : {}),
    activeView: {
      viewId: input.activeView.viewId,
      ...(input.activeView.transactionId !== undefined ? { transactionId: input.activeView.transactionId } : {}),
      ...(input.activeView.recordId !== undefined ? { recordId: input.activeView.recordId } : {})
    },
    ...(input.schemaGovernance ? {
      schemaGovernance: {
        ...(input.schemaGovernance.schemaDigest !== undefined ? { schemaDigest: input.schemaGovernance.schemaDigest } : {}),
        ...(input.schemaGovernance.recordId !== undefined ? { recordId: input.schemaGovernance.recordId } : {})
      }
    } : {}),
    lineage: {
      upstreamCount: Array.isArray(input.lineage.upstream) ? input.lineage.upstream.length : 0,
      downstreamCount: Array.isArray(input.lineage.downstream) ? input.lineage.downstream.length : 0,
      ...(input.lineage.recordId !== undefined ? { recordId: input.lineage.recordId } : {})
    }
  };
}

function* platformDatasetKernelRowEventRecordIds(
  rowEvents: PlatformDatasetKernelRowEvent[]
): Generator<string> {
  for (const rowEvent of rowEvents) {
    yield rowEvent.recordId ?? rowEvent.eventId;
  }
}

function platformDatasetKernelTransactionProjectionBlockers(
  input: Pick<
    PlatformDatasetKernelTransactionProjectionPlan,
    "provider" | "generatedAt" | "transaction" | "rowEvents" | "activeView" | "schemaGovernance" | "lineage"
  >,
  options: {
    relations?: PlatformDatasetKernelTransactionProjectionRelations;
    streamingRowEventCount?: number;
  } = {}
): string[] {
  const relations = options.relations ?? {
    activeViewRelationValid: true,
    rowEventsRelation: {
      collectionValid: true,
      entryBlockers: [],
      relationValid: true,
      rowEvents: input.rowEvents
    },
    transactionRelationValid: true
  };
  if (!relations.transactionRelationValid) {
    return [
      ...projectionProviderBlockers(input.provider),
      ...projectionPlanGeneratedAtBlockers(input.generatedAt),
      "transaction_invalid"
    ];
  }
  return [
    ...projectionProviderBlockers(input.provider),
    ...transactionIdentityBlockers(input.transaction),
    ...transactionOperationBlockers(input.transaction.operation),
    ...transactionStatusBlockers(input.transaction.status),
    ...transactionTimeBlockers(input),
    ...transactionMetricsBlockers(input, {
      rowEventsRelationValid: relations.rowEventsRelation.relationValid,
      ...(options.streamingRowEventCount !== undefined
        ? { expectedRowEventCount: options.streamingRowEventCount }
        : {})
    }),
    ...transactionSourceBlockers(input),
    ...activeViewBlockers(input, { activeViewRelationValid: relations.activeViewRelationValid }),
    ...projectionPlanTimeBlockers(input, { activeViewRelationValid: relations.activeViewRelationValid }),
    ...(options.streamingRowEventCount === undefined ? rowEventsBlockers(input, relations.rowEventsRelation) : []),
    ...platformDatasetKernelSchemaGovernanceBlockers(input, { activeViewRelationValid: relations.activeViewRelationValid }),
    ...platformDatasetKernelLineageBlockers(input)
  ];
}

function platformDatasetKernelStreamingRowEventSummaryBlockers(
  summary: PlatformDatasetKernelStreamingRowEventSummary
): string[] {
  if (!Number.isSafeInteger(summary.count) || summary.count < 0) return ["row_event_summary_count_invalid"];
  if (summary.count > 0 && (!summary.recordIdsDigest || !summary.recordIdsDigest.trim())) {
    return ["row_event_summary_record_ids_digest_missing"];
  }
  if (summary.count === 0 && summary.recordIdsDigest !== undefined) {
    return ["row_event_summary_record_ids_digest_unexpected"];
  }
  return [];
}
