import {
  platformDatasetKernelMetadata,
  platformDatasetKernelPrimitiveRecordId,
  platformDatasetKernelReadModel,
  PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS,
  PLATFORM_DATASET_KERNEL_VERSION
} from "./platform_dataset_kernel_core.js";
import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelActiveViewMetadata,
  PlatformDatasetKernelActiveViewReadModel,
  PlatformDatasetKernelDatasetRef,
  PlatformDatasetKernelGovernedDatasetView,
  PlatformDatasetKernelGovernedReadModel,
  PlatformDatasetKernelLineageContract,
  PlatformDatasetKernelLineageMetadata,
  PlatformDatasetKernelLineageReadModel,
  PlatformDatasetKernelMetadata,
  PlatformDatasetKernelMirrorReadModel,
  PlatformDatasetKernelProvider,
  PlatformDatasetKernelReadModel,
  PlatformDatasetKernelRowEvent,
  PlatformDatasetKernelRowEventReadModel,
  PlatformDatasetKernelSchemaGovernance,
  PlatformDatasetKernelSourceRef,
  PlatformDatasetKernelTransaction,
  PlatformDatasetKernelTransactionReadModel
} from "./platform_dataset_kernel_core.js";
import {
  platformDatasetKernelProviderAdapterManifests
} from "./platform_dataset_kernel_registry.js";
import {
  uniqueDatasetRefs,
  uniqueSourceRefs,
  uniqueStrings
} from "./platform_dataset_kernel_utils.js";
import { platformDatasetKernelFixedCollectionDigest } from "./platform_dataset_kernel_fixed_digest.js";

type PlatformDatasetKernelProviderList = PlatformDatasetKernelProvider | PlatformDatasetKernelProvider[];

type PlatformDatasetKernelMetadataInput = Omit<PlatformDatasetKernelMetadata, "adapters" | "contractVersion">;

type PlatformDatasetKernelLineageMetadataInput =
  Omit<PlatformDatasetKernelLineageMetadata, "adapters" | "contractVersion">;

type PlatformDatasetKernelActiveViewMetadataInput =
  Omit<PlatformDatasetKernelActiveViewMetadata, "adapters" | "contractVersion">;

type PlatformDatasetKernelReadModelInput = Omit<PlatformDatasetKernelReadModel, "adapters" | "contractVersion">;

type PlatformDatasetKernelProviderSourceInput = Omit<PlatformDatasetKernelSourceRef, "provider">;

type PlatformDatasetKernelDatasetLineageInput = {
  dataset: PlatformDatasetKernelDatasetRef;
  upstream: PlatformDatasetKernelSourceRef[];
  evidence: string[];
};

type PlatformDatasetKernelActiveViewInput = PlatformDatasetKernelActiveView;

type PlatformDatasetKernelSchemaGovernanceInput = PlatformDatasetKernelSchemaGovernance;

type PlatformDatasetKernelTransactionInput =
  Omit<PlatformDatasetKernelTransaction, "kernelVersion" | "source"> & {
    source: PlatformDatasetKernelProviderSourceInput;
  };

type PlatformDatasetKernelRowEventInput =
  Omit<PlatformDatasetKernelRowEvent, "kernelVersion" | "source"> & {
    source: PlatformDatasetKernelProviderSourceInput;
  };

type PlatformDatasetKernelLineageReadModelInput =
  Omit<PlatformDatasetKernelLineageReadModel, "adapters" | "contractVersion">;

type PlatformDatasetKernelActiveViewReadModelInput =
  Omit<PlatformDatasetKernelActiveViewReadModel, "adapters" | "contractVersion">;

type PlatformDatasetKernelTransactionReadModelInput =
  Omit<PlatformDatasetKernelTransactionReadModel, "adapters" | "contractVersion">;

type PlatformDatasetKernelRowEventReadModelInput =
  Omit<PlatformDatasetKernelRowEventReadModel, "adapters" | "contractVersion">;

type PlatformDatasetKernelMirrorReadModelInput =
  Omit<PlatformDatasetKernelMirrorReadModel, "adapters" | "contractVersion">;

type PlatformDatasetKernelGovernedReadModelInput =
  Omit<PlatformDatasetKernelGovernedReadModel, "adapters" | "contractVersion">;

type PlatformDatasetKernelGovernedDatasetViewInput =
  Omit<PlatformDatasetKernelGovernedDatasetView, "kernelVersion">;

export function platformDatasetKernelMetadataFromProvider<T extends PlatformDatasetKernelMetadataInput>(
  providers: PlatformDatasetKernelProviderList,
  metadata: T
): PlatformDatasetKernelMetadata & T {
  return platformDatasetKernelMetadata({
    adapters: platformDatasetKernelProviderAdapterManifests(platformDatasetKernelProviders(providers)),
    ...metadata
  });
}

export function platformDatasetKernelLineageMetadataFromProvider<T extends PlatformDatasetKernelLineageMetadataInput>(
  providers: PlatformDatasetKernelProviderList,
  metadata: T
): PlatformDatasetKernelLineageMetadata & T {
  return platformDatasetKernelMetadataFromProvider(providers, metadata);
}

export function platformDatasetKernelActiveViewMetadataFromProvider<
  T extends PlatformDatasetKernelActiveViewMetadataInput
>(
  providers: PlatformDatasetKernelProviderList,
  metadata: T
): PlatformDatasetKernelActiveViewMetadata & T {
  return platformDatasetKernelMetadataFromProvider(providers, metadata);
}

export function platformDatasetKernelReadModelFromProvider<T extends PlatformDatasetKernelReadModelInput>(
  providers: PlatformDatasetKernelProviderList,
  readModel: T
): PlatformDatasetKernelReadModel & T {
  return platformDatasetKernelReadModel({
    adapters: platformDatasetKernelProviderAdapterManifests(platformDatasetKernelProviders(providers)),
    ...readModel
  });
}

export function platformDatasetKernelActiveView(
  activeView: PlatformDatasetKernelActiveViewInput
): PlatformDatasetKernelActiveView {
  return {
    ...activeView,
    tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.active_view,
    recordId: platformDatasetKernelPrimitiveRecordId("active_view", activeView)
  };
}

export function platformDatasetKernelSchemaGovernance(
  governance: PlatformDatasetKernelSchemaGovernanceInput
): PlatformDatasetKernelSchemaGovernance {
  return {
    ...governance,
    tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.schema_governance,
    recordId: platformDatasetKernelPrimitiveRecordId("schema_governance", governance)
  };
}

export function platformDatasetKernelTransactionFromProvider(
  provider: PlatformDatasetKernelProvider,
  transaction: PlatformDatasetKernelTransactionInput
): PlatformDatasetKernelTransaction {
  return {
    kernelVersion: PLATFORM_DATASET_KERNEL_VERSION,
    ...transaction,
    tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction,
    recordId: platformDatasetKernelPrimitiveRecordId("dataset_transaction", transaction),
    source: {
      provider,
      ...transaction.source
    }
  };
}

export function platformDatasetKernelRowEventFromProvider(
  provider: PlatformDatasetKernelProvider,
  rowEvent: PlatformDatasetKernelRowEventInput
): PlatformDatasetKernelRowEvent {
  return {
    kernelVersion: PLATFORM_DATASET_KERNEL_VERSION,
    ...rowEvent,
    tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.row_event,
    recordId: platformDatasetKernelPrimitiveRecordId("row_event", rowEvent),
    source: {
      provider,
      ...rowEvent.source
    }
  };
}

export function platformDatasetKernelLineageReadModelFromProvider<T extends PlatformDatasetKernelLineageReadModelInput>(
  providers: PlatformDatasetKernelProviderList,
  readModel: T
): PlatformDatasetKernelLineageReadModel & T {
  return platformDatasetKernelReadModelFromProvider(providers, readModel);
}

export function platformDatasetKernelActiveViewReadModelFromProvider<
  T extends PlatformDatasetKernelActiveViewReadModelInput
>(
  providers: PlatformDatasetKernelProviderList,
  readModel: T
): PlatformDatasetKernelActiveViewReadModel & T {
  return platformDatasetKernelReadModelFromProvider(providers, readModel);
}

export function platformDatasetKernelTransactionReadModelFromProvider<
  T extends PlatformDatasetKernelTransactionReadModelInput
>(
  providers: PlatformDatasetKernelProviderList,
  readModel: T
): PlatformDatasetKernelTransactionReadModel & T {
  return platformDatasetKernelReadModelFromProvider(providers, readModel);
}

export function platformDatasetKernelRowEventReadModelFromProvider<
  T extends PlatformDatasetKernelRowEventReadModelInput
>(
  providers: PlatformDatasetKernelProviderList,
  readModel: T
): PlatformDatasetKernelRowEventReadModel & T {
  return platformDatasetKernelReadModelFromProvider(providers, readModel);
}

export function platformDatasetKernelMirrorReadModelFromProvider<T extends PlatformDatasetKernelMirrorReadModelInput>(
  providers: PlatformDatasetKernelProviderList,
  readModel: T
): PlatformDatasetKernelMirrorReadModel & T {
  return platformDatasetKernelReadModelFromProvider(providers, readModel);
}

export function platformDatasetKernelGovernedReadModelFromProvider<
  T extends PlatformDatasetKernelGovernedReadModelInput
>(
  providers: PlatformDatasetKernelProviderList,
  readModel: T
): PlatformDatasetKernelGovernedReadModel & T {
  return platformDatasetKernelReadModelFromProvider(providers, readModel);
}

export function platformDatasetKernelGovernedDatasetView(
  view: PlatformDatasetKernelGovernedDatasetViewInput
): PlatformDatasetKernelGovernedDatasetView {
  return {
    kernelVersion: PLATFORM_DATASET_KERNEL_VERSION,
    ...view
  };
}

export function platformDatasetKernelLineageFromRowEvents(
  rowEvents: PlatformDatasetKernelRowEvent[]
): PlatformDatasetKernelLineageContract {
  const evidence = rowEvents.length
    ? [platformDatasetKernelFixedCollectionDigest(
        "dataset-kernel-row-event-lineage",
        platformDatasetKernelRowEventLineageEvidence(rowEvents)
      )]
    : [];
  return {
    tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.lineage_contract,
    recordId: platformDatasetKernelPrimitiveRecordId("lineage_contract", {
      evidence
    }),
    upstream: uniqueSourceRefs(platformDatasetKernelRowEventSources(rowEvents)),
    downstream: uniqueDatasetRefs(platformDatasetKernelRowEventDatasets(rowEvents)),
    evidence
  };
}

export function platformDatasetKernelLineageFromDataset(
  input: PlatformDatasetKernelDatasetLineageInput
): PlatformDatasetKernelLineageContract {
  return {
    tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.lineage_contract,
    recordId: platformDatasetKernelPrimitiveRecordId("lineage_contract", input),
    upstream: uniqueSourceRefs(input.upstream),
    downstream: [input.dataset],
    evidence: uniqueStrings(input.evidence)
  };
}

export function platformDatasetKernelLineageFromKernelMetadata(
  metadata: Array<Pick<PlatformDatasetKernelMetadata, "lineage"> | undefined>
): PlatformDatasetKernelLineageContract | undefined {
  const lineage = metadata
    .map((item) => item?.lineage)
    .filter((item): item is PlatformDatasetKernelLineageContract => Boolean(item));
  if (!lineage.length) return undefined;
  return {
    tableId: PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.lineage_contract,
    recordId: platformDatasetKernelPrimitiveRecordId("lineage_contract", {
      evidence: uniqueStrings(platformDatasetKernelLineageEvidence(lineage))
    }),
    upstream: uniqueSourceRefs(platformDatasetKernelLineageSources(lineage)),
    downstream: uniqueDatasetRefs(platformDatasetKernelLineageDatasets(lineage)),
    evidence: uniqueStrings(platformDatasetKernelLineageEvidence(lineage))
  };
}

function* platformDatasetKernelRowEventSources(
  rowEvents: PlatformDatasetKernelRowEvent[]
): Generator<PlatformDatasetKernelSourceRef> {
  for (const rowEvent of rowEvents) yield rowEvent.source;
}

function* platformDatasetKernelRowEventDatasets(
  rowEvents: PlatformDatasetKernelRowEvent[]
): Generator<PlatformDatasetKernelDatasetRef> {
  for (const rowEvent of rowEvents) yield rowEvent.dataset;
}

function* platformDatasetKernelRowEventLineageEvidence(
  rowEvents: PlatformDatasetKernelRowEvent[]
): Generator<string> {
  for (const rowEvent of rowEvents) {
    const evidence = rowEvent.lineage?.evidence ?? [`row-event:${rowEvent.eventId}`];
    for (const item of evidence) yield item;
  }
}

function* platformDatasetKernelLineageSources(
  lineage: PlatformDatasetKernelLineageContract[]
): Generator<PlatformDatasetKernelSourceRef> {
  for (const item of lineage) yield* item.upstream;
}

function* platformDatasetKernelLineageDatasets(
  lineage: PlatformDatasetKernelLineageContract[]
): Generator<PlatformDatasetKernelDatasetRef> {
  for (const item of lineage) yield* item.downstream;
}

function* platformDatasetKernelLineageEvidence(
  lineage: PlatformDatasetKernelLineageContract[]
): Generator<string> {
  for (const item of lineage) yield* item.evidence;
}

export function platformDatasetKernelLineageReadModelFromKernelMetadata(
  providers: PlatformDatasetKernelProviderList,
  options: {
    generatedAt: string;
    metadata: Array<Pick<PlatformDatasetKernelMetadata, "lineage"> | undefined>;
  }
): PlatformDatasetKernelLineageReadModel | undefined {
  const lineage = platformDatasetKernelLineageFromKernelMetadata(options.metadata);
  if (!lineage) return undefined;
  return platformDatasetKernelLineageReadModelFromProvider(providers, {
    generatedAt: options.generatedAt,
    lineage
  });
}

function platformDatasetKernelProviders(
  providers: PlatformDatasetKernelProviderList
): PlatformDatasetKernelProvider[] {
  return Array.isArray(providers) ? providers : [providers];
}
