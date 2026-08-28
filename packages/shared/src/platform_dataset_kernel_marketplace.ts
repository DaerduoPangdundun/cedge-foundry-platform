import type { MarketplaceInstallation } from "./marketplace.js";
import type {
  MarketplaceStorageKernelMetadata,
  MarketplaceStorageReadSurfaceSource
} from "./marketplace.js";
import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelDatasetRef,
  PlatformDatasetKernelLineageContract,
  PlatformDatasetKernelLineageReadModel,
  PlatformDatasetKernelRowEvent,
  PlatformDatasetKernelSchemaGovernance,
  PlatformDatasetKernelSourceRef
} from "./platform_dataset_kernel_core.js";
import {
  platformDatasetKernelActiveView,
  platformDatasetKernelLineageFromDataset,
  platformDatasetKernelLineageReadModelFromProvider,
  platformDatasetKernelRowEventFromProvider,
  platformDatasetKernelSchemaGovernance,
  platformDatasetKernelTransactionFromProvider
} from "./platform_dataset_kernel_runtime.js";
import {
  platformDatasetKernelReadModelFromTransactionProjectionPlan,
  platformDatasetKernelTransactionProjectionPlan,
  type PlatformDatasetKernelTransactionProjectionReadModel
} from "./platform_dataset_kernel_transaction_plan.js";
import { platformStorageKernelReadSurfaceContract } from "./platform_storage_kernel.js";
import {
  createPlatformDatasetKernelFixedCollectionDigestAccumulator,
  platformDatasetKernelFixedCollectionDigestStateFromText,
  platformDatasetKernelFixedCollectionDigestStateText,
  platformDatasetKernelFixedValueDigest
} from "./platform_dataset_kernel_fixed_digest.js";
import type {
  PlatformDatasetKernelFixedCollectionDigestAccumulator,
  PlatformDatasetKernelFixedCollectionDigestState
} from "./platform_dataset_kernel_fixed_digest.js";

const MARKETPLACE_INSTALLATION_DATASET: PlatformDatasetKernelDatasetRef = {
  datasetId: "marketplace-installations",
  resourceType: "marketplace_installation"
};

const MARKETPLACE_INSTALLATION_DIGEST_CODE = "mi";

export interface PlatformDatasetKernelMarketplaceInstallationViewSummary {
  rowCount: number;
  contentDigest: string;
}

export interface PlatformDatasetKernelMarketplaceInstallationDigestAccumulator {
  readonly count: number;
  add(installation: MarketplaceInstallation): void;
  addEntry(entry: string): void;
  remove(installation: MarketplaceInstallation): void;
  removeEntry(entry: string): void;
  contentDigest(): string;
}

export function createPlatformDatasetKernelMarketplaceInstallationDigestAccumulator(
  initial?: PlatformDatasetKernelFixedCollectionDigestState
): PlatformDatasetKernelMarketplaceInstallationDigestAccumulator {
  const accumulator = createPlatformDatasetKernelFixedCollectionDigestAccumulator(
    "marketplace-installations",
    initial
  );
  return marketplaceInstallationDigestAccumulator(accumulator);
}

export function createPlatformDatasetKernelMarketplaceInstallationDigestAccumulatorFromContentDigest(
  contentDigest: string
): PlatformDatasetKernelMarketplaceInstallationDigestAccumulator | null {
  const state = platformDatasetKernelFixedCollectionDigestStateFromText(
    MARKETPLACE_INSTALLATION_DIGEST_CODE,
    contentDigest
  );
  return state
    ? createPlatformDatasetKernelMarketplaceInstallationDigestAccumulator(state)
    : null;
}

export function platformDatasetKernelDatasetRefFromMarketplaceInstallations(options: {
  projectId?: string;
} = {}): PlatformDatasetKernelDatasetRef {
  return {
    ...MARKETPLACE_INSTALLATION_DATASET,
    ...(options.projectId ? { projectId: options.projectId } : {})
  };
}

export function platformDatasetKernelReadModelFromMarketplaceInstallations(
  installations: MarketplaceInstallation[],
  options: { generatedAt: string; projectId?: string }
): PlatformDatasetKernelLineageReadModel {
  const dataset = platformDatasetKernelDatasetRefFromMarketplaceInstallations({
    projectId: options.projectId ?? marketplaceInstallationScopedProjectId(installations)
  });
  const lineage = platformDatasetKernelLineageFromMarketplaceInstallations(installations, dataset);
  return platformDatasetKernelLineageReadModelFromProvider("marketplace_installation", {
    generatedAt: options.generatedAt,
    dataset,
    lineage
  });
}

export function platformDatasetKernelMarketplaceStorageMetadata(input: {
  source: MarketplaceStorageReadSurfaceSource;
  generatedAt: string;
  activeView?: MarketplaceStorageKernelMetadata["activeView"];
  kernelRead?: MarketplaceStorageKernelMetadata["kernelRead"];
}): MarketplaceStorageKernelMetadata {
  const descriptor = input.source === "marketplace_catalog"
    ? {
        surfaceId: "marketplace.catalog",
        readerId: "marketplace.catalog"
      }
    : {
        surfaceId: "marketplace.installations",
        readerId: "marketplace.installations"
      };
  return {
    readSurface: {
      ...platformStorageKernelReadSurfaceContract({
        ...descriptor,
        generatedAt: input.generatedAt
      }),
      source: input.source
    },
    ...(input.activeView ? { activeView: input.activeView } : {}),
    ...(input.kernelRead ? { kernelRead: input.kernelRead } : {})
  };
}

export function platformDatasetKernelWriteProjectionFromMarketplaceInstallations(options: {
  generatedAt: string;
  snapshotId: string;
  installations: MarketplaceInstallation[];
  activeViewInstallations?: MarketplaceInstallation[];
  activeViewSummary?: PlatformDatasetKernelMarketplaceInstallationViewSummary;
  projectId?: string;
  actor?: string;
}): PlatformDatasetKernelTransactionProjectionReadModel {
  const activeViewInstallations = options.activeViewInstallations ?? options.installations;
  const activeViewSummary = options.activeViewSummary ?? {
    rowCount: activeViewInstallations.length,
    contentDigest: marketplaceInstallationsContentDigest(activeViewInstallations)
  };
  const dataset = platformDatasetKernelDatasetRefFromMarketplaceInstallations({
    projectId: options.projectId ?? marketplaceInstallationScopedProjectId(activeViewInstallations)
  });
  const schemaGovernance = platformDatasetKernelSchemaGovernanceFromMarketplaceInstallations({
    snapshotId: options.snapshotId,
    installations: activeViewInstallations
  });
  const rowEvents = options.installations.map((installation) =>
    marketplaceInstallationRowEvent(installation, dataset, options.snapshotId, options.generatedAt, schemaGovernance)
  );
  const contentDigest = activeViewSummary.contentDigest;
  const activeView = marketplaceInstallationActiveView({
    dataset,
    snapshotId: options.snapshotId,
    generatedAt: options.generatedAt,
    rowCount: activeViewSummary.rowCount,
    schemaDigest: schemaGovernance.schemaDigest,
    contentDigest
  });
  const transaction = platformDatasetKernelTransactionFromProvider("marketplace_installation", {
    transactionId: options.snapshotId,
    dataset,
    operation: "append",
    status: "committed",
    committedAt: options.generatedAt,
    createdAt: options.generatedAt,
    actor: options.actor ?? "system:marketplace",
    source: {
      sourceId: MARKETPLACE_INSTALLATION_DATASET.datasetId,
      sourceSystem: "marketplace",
      runId: options.snapshotId
    },
    metrics: { rowCount: options.installations.length },
    schemaGovernance
  });
  return platformDatasetKernelReadModelFromTransactionProjectionPlan(platformDatasetKernelTransactionProjectionPlan({
    provider: "marketplace_installation",
    generatedAt: options.generatedAt,
    transaction,
    rowEvents,
    activeView,
    schemaGovernance,
    lineage: platformDatasetKernelLineageFromDataset({
      dataset,
      upstream: [transaction.source],
      evidence: [`marketplace-installation-snapshot:${options.snapshotId}`, contentDigest]
    })
  }));
}

export function platformDatasetKernelLineageFromMarketplaceInstallations(
  installations: MarketplaceInstallation[],
  dataset: PlatformDatasetKernelDatasetRef = platformDatasetKernelDatasetRefFromMarketplaceInstallations({
    projectId: marketplaceInstallationScopedProjectId(installations)
  })
): PlatformDatasetKernelLineageContract {
  const firstInstallation = installations[0];
  return platformDatasetKernelLineageFromDataset({
    dataset,
    upstream: [firstInstallation
      ? marketplaceInstallationSourceRef(firstInstallation, firstInstallation.installationId)
      : {
          provider: "marketplace_installation",
          sourceId: MARKETPLACE_INSTALLATION_DATASET.datasetId,
          sourceSystem: "marketplace",
          runId: "read"
        }],
    evidence: [marketplaceInstallationsContentDigest(installations)]
  });
}

export function platformDatasetKernelSchemaGovernanceFromMarketplaceInstallations(options: {
  snapshotId: string;
  installations: MarketplaceInstallation[];
}): PlatformDatasetKernelSchemaGovernance {
  const scopedProjectId = marketplaceInstallationScopedProjectId(options.installations);
  const fieldFingerprint = platformDatasetKernelFixedValueDigest("marketplace-installation-schema", {
    schemaVersion: "marketplace-installations.v2",
    fields: [
      "installationId",
      "productId",
      "version",
      "projectId",
      "status",
      "installedAt",
      "installedBy",
      "generatedDraftIds",
      "activation"
    ],
    ...(scopedProjectId ? { projectId: scopedProjectId } : {}),
    statusValues: ["installing", "installed", "superseded", "uninstalling", "uninstalled", "failed"],
    activationStatusValues: ["active", "draft_only", "pending_runtime_activation", "failed"]
  });
  return platformDatasetKernelSchemaGovernance({
    schemaDigest: `marketplace-installations:${fieldFingerprint}`,
    schemaVersion: "marketplace-installations.v2",
    fieldFingerprint,
    reviewState: "marketplace_installation_schema_tracked",
    changeStatus: "unchanged",
    evidence: [
      `marketplace-installation-schema:${options.snapshotId}`,
      ...(scopedProjectId ? [`marketplace-installation-project:${scopedProjectId}`] : [])
    ]
  });
}

function marketplaceInstallationRowEvent(
  installation: MarketplaceInstallation,
  dataset: PlatformDatasetKernelDatasetRef,
  snapshotId: string,
  generatedAt: string,
  schemaGovernance: PlatformDatasetKernelSchemaGovernance
): PlatformDatasetKernelRowEvent {
  return platformDatasetKernelRowEventFromProvider("marketplace_installation", {
    eventId: `marketplace-installation:${snapshotId}:${installation.installationId}`,
    rowId: installation.installationId,
    dataset,
    operation: "upsert",
    transactionId: snapshotId,
    sourcePrimaryKey: installation.installationId,
    contentDigest: marketplaceInstallationContentDigest(installation),
    payload: { installation },
    searchText: [
      installation.productName,
      installation.productId,
      installation.projectName,
      installation.status
    ].join(" "),
    committedAt: generatedAt,
    ingestedAt: installation.installedAt,
    diagnostics: [],
    source: {
      sourceId: installation.productId,
      sourceSystem: "marketplace",
      runId: snapshotId
    },
    schemaGovernance,
    lineage: platformDatasetKernelLineageFromDataset({
      dataset,
      upstream: [
        marketplaceInstallationSourceRef(installation, snapshotId),
        ...marketplaceActivationDraftKernelSourceRefs([installation], snapshotId),
        ...marketplaceRuntimePluginSourceRefs([installation], snapshotId)
      ],
      evidence: [
        `marketplace-installation:${installation.installationId}`,
        ...installation.generatedDraftIds.map((draftId) => `foundry-config-draft:${draftId}`),
        ...marketplaceActivationDraftKernelEvidence(installation),
        ...marketplaceRuntimePluginEvidence(installation)
      ]
    })
  });
}

function marketplaceInstallationSourceRef(installation: MarketplaceInstallation, snapshotId: string) {
  return {
    provider: "marketplace_installation" as const,
    sourceId: installation.productId,
    sourceSystem: "marketplace",
    runId: snapshotId
  };
}

function marketplaceActivationDraftKernelSourceRefs(
  installations: MarketplaceInstallation[],
  snapshotId?: string
): PlatformDatasetKernelSourceRef[] {
  const refs = new Map<string, PlatformDatasetKernelSourceRef>();
  for (const installation of installations) {
    for (const draft of installation.activation?.drafts ?? []) {
      const kernel = draft.kernel;
      if (!kernel) continue;
      refs.set(platformDatasetKernelFixedValueDigest("marketplace-kernel-ref", kernel), {
        provider: kernel.provider,
        sourceId: kernel.datasetId,
        sourceInstanceId: draft.draftId,
        sourceSystem: "platform_dataset_kernel",
        runId: kernel.transactionId
      });
    }
  }
  return Array.from(refs.values());
}

function marketplaceRuntimePluginSourceRefs(
  installations: MarketplaceInstallation[],
  snapshotId?: string
): PlatformDatasetKernelSourceRef[] {
  const refs = new Map<string, PlatformDatasetKernelSourceRef>();
  for (const installation of installations) {
    const ref = marketplaceRuntimePluginSourceRef(installation, snapshotId);
    if (ref) refs.set(platformDatasetKernelFixedValueDigest("marketplace-plugin-ref", ref), ref);
  }
  return Array.from(refs.values());
}

function marketplaceRuntimePluginSourceRef(installation: MarketplaceInstallation, snapshotId?: string) {
  const plugin = installation.activation?.runtime.plugin;
  if (!plugin) return undefined;
  return {
    provider: "marketplace_installation" as const,
    sourceId: plugin.pluginId,
    sourceInstanceId: plugin.module,
    sourceSystem: "platform_plugin_registry",
    runId: snapshotId ?? installation.installationId
  };
}

function marketplaceRuntimePluginEvidence(installation: MarketplaceInstallation): string[] {
  const runtime = installation.activation?.runtime;
  const plugin = runtime?.plugin;
  if (!plugin) return [];
  return [
    `runtime-plugin:${plugin.pluginId}`,
    ...(runtime.registrySource ? [`runtime-plugin-registry:${runtime.registrySource}`] : []),
    ...(runtime.configuredPluginIds ?? []).map((pluginId) => `runtime-plugin-configured:${pluginId}`),
    ...(runtime.loadedPluginIds ?? []).map((pluginId) => `runtime-plugin-loaded:${pluginId}`)
  ];
}

function marketplaceActivationDraftKernelEvidence(installation: MarketplaceInstallation): string[] {
  return (installation.activation?.drafts ?? []).flatMap((draft) => {
    const kernel = draft.kernel;
    if (!kernel) return [];
    return [
      `foundry-config-draft-published:${draft.draftId}:${draft.publishedVersion ?? "unknown"}`,
      `dataset-kernel:${kernel.provider}:${kernel.transactionId}`,
      ...(kernel.ledgerTransactionId ? [`dataset-kernel-ledger:${kernel.ledgerTransactionId}`] : []),
      ...(kernel.activeViewTransactionId ? [`dataset-kernel-active-view:${kernel.activeViewTransactionId}`] : [])
    ];
  });
}

function marketplaceInstallationActiveView(options: {
  dataset: PlatformDatasetKernelDatasetRef;
  snapshotId: string;
  generatedAt: string;
  rowCount: number;
  contentDigest: string;
  schemaDigest?: string;
}): PlatformDatasetKernelActiveView {
  return platformDatasetKernelActiveView({
    dataset: options.dataset,
    viewId: "marketplace-installations:active-view",
    transactionId: options.snapshotId,
    transactionCommittedAt: options.generatedAt,
    rowCount: options.rowCount,
    contentDigest: options.contentDigest,
    schemaDigest: options.schemaDigest,
    generatedAt: options.generatedAt
  });
}

function marketplaceInstallationsContentDigest(installations: MarketplaceInstallation[]): string {
  const accumulator = createPlatformDatasetKernelMarketplaceInstallationDigestAccumulator();
  for (const installation of installations) accumulator.add(installation);
  return accumulator.contentDigest();
}

export function platformDatasetKernelMarketplaceInstallationContentDigestEntry(
  installation: MarketplaceInstallation
): string {
  return platformDatasetKernelFixedValueDigest("marketplace-installation", installation);
}

function marketplaceInstallationContentDigest(installation: MarketplaceInstallation): string {
  return platformDatasetKernelMarketplaceInstallationContentDigestEntry(installation);
}

function marketplaceInstallationDigestAccumulator(
  accumulator: PlatformDatasetKernelFixedCollectionDigestAccumulator
): PlatformDatasetKernelMarketplaceInstallationDigestAccumulator {
  return {
    get count(): number {
      return accumulator.count;
    },
    add(installation): void {
      accumulator.add(platformDatasetKernelMarketplaceInstallationContentDigestEntry(installation));
    },
    addEntry(entry): void {
      accumulator.add(entry);
    },
    remove(installation): void {
      accumulator.remove(platformDatasetKernelMarketplaceInstallationContentDigestEntry(installation));
    },
    removeEntry(entry): void {
      accumulator.remove(entry);
    },
    contentDigest(): string {
      return platformDatasetKernelFixedCollectionDigestStateText(
        MARKETPLACE_INSTALLATION_DIGEST_CODE,
        accumulator.state()
      );
    }
  };
}

function marketplaceInstallationScopedProjectId(installations: MarketplaceInstallation[]): string | undefined {
  const projectIds = uniqueSorted(installations.map((installation) => installation.projectId));
  return projectIds.length === 1 ? projectIds[0] : undefined;
}

function uniqueSorted(values: string[]): string[] {
  return Array.from(new Set(values.filter(Boolean))).sort();
}
