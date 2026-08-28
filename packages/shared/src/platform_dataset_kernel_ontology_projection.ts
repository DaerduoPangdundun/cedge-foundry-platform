import type {
  OntologyStorageKernelMetadata,
  OntologyStorageReadSurfaceSource
} from "./ontology.js";
import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelDatasetRef,
  PlatformDatasetKernelReadModel,
  PlatformDatasetKernelRowEvent,
  PlatformDatasetKernelSchemaGovernance
} from "./platform_dataset_kernel_core.js";
import {
  platformDatasetKernelActiveView,
  platformDatasetKernelActiveViewReadModelFromProvider,
  platformDatasetKernelLineageFromDataset,
  platformDatasetKernelRowEventFromProvider,
  platformDatasetKernelSchemaGovernance,
  platformDatasetKernelTransactionFromProvider
} from "./platform_dataset_kernel_runtime.js";
import {
  platformDatasetKernelReadModelFromTransactionProjectionPlan,
  platformDatasetKernelTransactionProjectionPlan,
  type PlatformDatasetKernelTransactionProjectionReadModel
} from "./platform_dataset_kernel_transaction_plan.js";
import {
  platformDatasetKernelFixedCollectionDigest,
  platformDatasetKernelFixedValueDigest
} from "./platform_dataset_kernel_fixed_digest.js";
import { platformStorageKernelReadSurfaceContract } from "./platform_storage_kernel.js";

interface OntologyReadSurfaceDescriptor {
  surfaceId: string;
  readerId: string;
}

const ONTOLOGY_READ_SURFACES: Record<OntologyStorageReadSurfaceSource, OntologyReadSurfaceDescriptor> = {
  ontology_registry_projection: {
    surfaceId: "ontology.registry.projection",
    readerId: "ontology.registry.read"
  },
  ontology_object_types_projection: {
    surfaceId: "ontology.object-types.projection",
    readerId: "ontology.object-types.read"
  },
  ontology_object_type_projection: {
    surfaceId: "ontology.object-type.projection",
    readerId: "ontology.object-type.read"
  },
  ontology_links_projection: {
    surfaceId: "ontology.links.projection",
    readerId: "ontology.links.read"
  }
};

export function platformDatasetKernelOntologyStorageMetadata(input: {
  source: OntologyStorageReadSurfaceSource;
  generatedAt: string;
  activeView?: OntologyStorageKernelMetadata["activeView"];
}): OntologyStorageKernelMetadata {
  const descriptor = ONTOLOGY_READ_SURFACES[input.source];
  return {
    readSurface: {
      ...platformStorageKernelReadSurfaceContract({
        ...descriptor,
        generatedAt: input.generatedAt
      }),
      source: input.source
    },
    ...(input.activeView ? { activeView: input.activeView } : {})
  };
}

export function platformDatasetKernelOntologyWithActiveView<T extends {
  generatedAt: string;
  kernel?: PlatformDatasetKernelReadModel;
  storage?: OntologyStorageKernelMetadata;
}>(
  envelope: T,
  activeView: PlatformDatasetKernelActiveView | undefined
): T {
  if (!activeView) return envelope;
  return {
    ...envelope,
    kernel: envelope.kernel
      ? { ...envelope.kernel, activeView }
      : platformDatasetKernelActiveViewReadModelFromProvider("ontology_projection", {
        generatedAt: envelope.generatedAt,
        dataset: activeView.dataset,
        activeView,
        lineage: platformDatasetKernelLineageFromDataset({
          dataset: activeView.dataset,
          upstream: [{
            provider: "ontology_projection",
            sourceId: "ontology-definition.projections",
            sourceSystem: "foundry_config"
          }],
          evidence: [`ontology-projection-active-view:${activeView.viewId}`]
        })
      }),
    ...(envelope.storage ? { storage: { ...envelope.storage, activeView } } : {})
  } as T;
}

export interface PlatformDatasetKernelOntologyProjectionDefinitionInput {
  definitionType: string;
  definitionId: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  resourceName?: string;
  payload: Record<string, unknown>;
}

export interface PlatformDatasetKernelOntologyProjectionReplaceInput {
  draftId: string;
  sourceKind: string;
  title: string;
  publishedVersion: string;
  publishedAt: string;
  updatedAt: string;
  definitions: PlatformDatasetKernelOntologyProjectionDefinitionInput[];
}

export function platformDatasetKernelWriteProjectionFromOntologyProjectionRebuild(options: {
  generatedAt: string;
  snapshotId: string;
  operations: PlatformDatasetKernelOntologyProjectionReplaceInput[];
}): PlatformDatasetKernelTransactionProjectionReadModel {
  const dataset: PlatformDatasetKernelDatasetRef = { datasetId: "ontology-projection" };
  const schemaGovernance = platformDatasetKernelSchemaGovernanceFromOntologyProjectionRebuild(options);
  const transactionSource = {
    sourceId: "ontology-definition.projections",
    sourceSystem: "foundry_config",
    runId: options.snapshotId
  };
  const rowEvents: PlatformDatasetKernelRowEvent[] = [];
  let activeDefinitionCount = 0;
  for (const operation of options.operations) {
    for (const definition of operation.definitions) {
      rowEvents.push(ontologyProjectionDefinitionRowEvent({
        dataset,
        snapshotId: options.snapshotId,
        generatedAt: options.generatedAt,
        operation,
        definition,
        transactionSource,
        schemaGovernance
      }));
      if (!isDeletedOntologyProjectionDefinition(definition)) activeDefinitionCount += 1;
    }
  }
  const contentDigest = ontologyProjectionContentDigest(options.operations);
  const activeView = ontologyProjectionActiveView({
    dataset,
    snapshotId: options.snapshotId,
    generatedAt: options.generatedAt,
    rowCount: activeDefinitionCount,
    contentDigest,
    schemaDigest: schemaGovernance.schemaDigest
  });
  const transaction = platformDatasetKernelTransactionFromProvider("ontology_projection", {
    transactionId: options.snapshotId,
    dataset,
    operation: "snapshot",
    status: "committed",
    committedAt: options.generatedAt,
    createdAt: options.generatedAt,
    actor: "system:ontology_projection",
    source: transactionSource,
    metrics: {
      rowCount: rowEvents.length
    },
    schemaGovernance
  });
  return platformDatasetKernelReadModelFromTransactionProjectionPlan(platformDatasetKernelTransactionProjectionPlan({
    provider: "ontology_projection",
    generatedAt: options.generatedAt,
    transaction,
    rowEvents,
    activeView,
    schemaGovernance,
    lineage: platformDatasetKernelLineageFromDataset({
      dataset,
      upstream: [transaction.source],
      evidence: [`ontology-projection-snapshot:${options.snapshotId}`, contentDigest]
    })
  }));
}

export function platformDatasetKernelSchemaGovernanceFromOntologyProjectionRebuild(options: {
  snapshotId: string;
  operations: PlatformDatasetKernelOntologyProjectionReplaceInput[];
}): PlatformDatasetKernelSchemaGovernance {
  const fieldFingerprint = ontologyProjectionSchemaFingerprint(options.operations);
  return platformDatasetKernelSchemaGovernance({
    schemaDigest: [
      "ontology-projection",
      fieldFingerprint
    ].join(":"),
    schemaVersion: "ontology-projection.v1",
    fieldFingerprint,
    reviewState: "ontology_projection_schema_tracked",
    changeStatus: "unchanged",
    evidence: [
      `ontology-projection-schema:${options.snapshotId}`,
      ...ontologyProjectionSchemaEntries(options.operations).map((entry) =>
        `ontology-projection-shape:${entry}`)
    ]
  });
}

function ontologyProjectionDefinitionRowEvent(options: {
  dataset: PlatformDatasetKernelDatasetRef;
  snapshotId: string;
  generatedAt: string;
  operation: PlatformDatasetKernelOntologyProjectionReplaceInput;
  definition: PlatformDatasetKernelOntologyProjectionDefinitionInput;
  transactionSource: {
    sourceId: string;
    sourceSystem: string;
    runId: string;
  };
  schemaGovernance?: PlatformDatasetKernelSchemaGovernance;
}): PlatformDatasetKernelRowEvent {
  const rowId = ontologyProjectionDefinitionRowId(options.definition);
  const draftSource = {
    sourceId: options.operation.draftId,
    sourceSystem: options.operation.sourceKind,
    runId: options.operation.publishedVersion
  };
  return platformDatasetKernelRowEventFromProvider("ontology_projection", {
    eventId: `ontology-projection:${options.snapshotId}:${rowId}`,
    rowId,
    dataset: options.dataset,
    operation: isDeletedOntologyProjectionDefinition(options.definition) ? "delete" : "upsert",
    transactionId: options.snapshotId,
    sourcePrimaryKey: rowId,
    contentDigest: ontologyProjectionDefinitionContentDigest(options.operation, options.definition),
    payload: {
      draftId: options.operation.draftId,
      sourceKind: options.operation.sourceKind,
      title: options.operation.title,
      publishedVersion: options.operation.publishedVersion,
      publishedAt: options.operation.publishedAt,
      updatedAt: options.operation.updatedAt,
      definition: options.definition
    },
    committedAt: options.generatedAt,
    ...(isDeletedOntologyProjectionDefinition(options.definition) ? { deletedAt: options.generatedAt } : {}),
    diagnostics: [],
    source: options.transactionSource,
    ...(options.schemaGovernance ? { schemaGovernance: options.schemaGovernance } : {}),
    lineage: platformDatasetKernelLineageFromDataset({
      dataset: options.dataset,
      upstream: [{
        provider: "ontology_projection",
        ...options.transactionSource
      }, {
        provider: "ontology_projection",
        ...draftSource
      }],
      evidence: [`ontology-projection-definition:${rowId}`]
    })
  });
}

function ontologyProjectionActiveView(options: {
  dataset: PlatformDatasetKernelDatasetRef;
  snapshotId: string;
  generatedAt: string;
  rowCount: number;
  contentDigest: string;
  schemaDigest?: string;
}): PlatformDatasetKernelActiveView {
  return platformDatasetKernelActiveView({
    dataset: options.dataset,
    viewId: "ontology-projection:active-view",
    transactionId: options.snapshotId,
    transactionCommittedAt: options.generatedAt,
    rowCount: options.rowCount,
    contentDigest: options.contentDigest,
    ...(options.schemaDigest ? { schemaDigest: options.schemaDigest } : {}),
    generatedAt: options.generatedAt
  });
}

function ontologyProjectionDefinitionRowId(
  definition: PlatformDatasetKernelOntologyProjectionDefinitionInput
): string {
  return [
    definition.projectId ?? "global",
    definition.resourceId ?? "resource:any",
    definition.definitionType,
    definition.definitionId
  ].join(":");
}

function isDeletedOntologyProjectionDefinition(
  definition: PlatformDatasetKernelOntologyProjectionDefinitionInput
): boolean {
  return definition.payload.deleted === true || definition.payload.operation === "delete";
}

function ontologyProjectionContentDigest(
  operations: PlatformDatasetKernelOntologyProjectionReplaceInput[]
): string {
  if (!operations.some((operation) => operation.definitions.length)) return "ontology-projection:empty";
  return platformDatasetKernelFixedCollectionDigest(
    "ontology-projection",
    ontologyProjectionDigestEntries(operations)
  );
}

function* ontologyProjectionDigestEntries(
  operations: PlatformDatasetKernelOntologyProjectionReplaceInput[]
): Generator<unknown> {
  for (const operation of operations) {
    for (const definition of operation.definitions) {
      yield [
        operation.draftId,
        operation.publishedVersion,
        ontologyProjectionDefinitionRowId(definition),
        isDeletedOntologyProjectionDefinition(definition) ? "delete" : "upsert"
      ];
    }
  }
}

function ontologyProjectionDefinitionContentDigest(
  operation: PlatformDatasetKernelOntologyProjectionReplaceInput,
  definition: PlatformDatasetKernelOntologyProjectionDefinitionInput
): string {
  return platformDatasetKernelFixedValueDigest("ontology-projection-definition", [
    operation.draftId,
    operation.publishedVersion,
    ontologyProjectionDefinitionRowId(definition),
    isDeletedOntologyProjectionDefinition(definition) ? "delete" : "upsert",
    definition
  ]);
}

function ontologyProjectionSchemaFingerprint(
  operations: PlatformDatasetKernelOntologyProjectionReplaceInput[]
): string {
  const entries = ontologyProjectionSchemaEntries(operations);
  return entries.length ? entries.join("|") : "ontology-projection:empty";
}

function ontologyProjectionSchemaEntries(
  operations: PlatformDatasetKernelOntologyProjectionReplaceInput[]
): string[] {
  const entries = new Set<string>();
  for (const operation of operations) {
    for (const definition of operation.definitions) {
      entries.add([definition.definitionType, definition.resourceType ?? "resource:any"].join(":"));
    }
  }
  return [...entries].sort();
}
