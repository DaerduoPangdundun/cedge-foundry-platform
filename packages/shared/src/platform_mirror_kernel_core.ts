import type {
  PlatformKernelCatalogCapabilitySummary,
  PlatformKernelCatalogCoverage
} from "./platform_kernel_catalog.js";

export const PLATFORM_MIRROR_KERNEL_VERSION = "2026-06-22";
export const PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_ID_PREFIX = "platform_storage_kernel.primitive";

export type PlatformMirrorKernelProvider = "data_connection_source_mirror";

export type PlatformMirrorKernelContractPrimitive =
  | "source_mirror"
  | "checkpoint"
  | "schema_governance"
  | "governance_snapshot";

export type PlatformMirrorKernelPrimitiveTableId =
  `${typeof PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_ID_PREFIX}.${PlatformMirrorKernelContractPrimitive}`;

export type PlatformMirrorKernelPrimitiveTableIdIndex = Record<
  PlatformMirrorKernelContractPrimitive,
  PlatformMirrorKernelPrimitiveTableId
>;

export const PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_IDS: PlatformMirrorKernelPrimitiveTableIdIndex = {
  source_mirror: "platform_storage_kernel.primitive.source_mirror",
  checkpoint: "platform_storage_kernel.primitive.checkpoint",
  schema_governance: "platform_storage_kernel.primitive.schema_governance",
  governance_snapshot: "platform_storage_kernel.primitive.governance_snapshot"
};

export type PlatformMirrorKernelProviderCapability = PlatformMirrorKernelContractPrimitive;

export type PlatformMirrorKernelHealthStatus = "healthy" | "attention" | "critical";

export interface PlatformMirrorKernelContract {
  kind: "platform_mirror_kernel_contract";
  version: typeof PLATFORM_MIRROR_KERNEL_VERSION;
  owns: PlatformMirrorKernelContractPrimitive[];
  providers: PlatformMirrorKernelProvider[];
}

export interface PlatformMirrorKernelProviderAdapterManifest {
  provider: PlatformMirrorKernelProvider;
  module: string;
  label: string;
  capabilities: PlatformMirrorKernelProviderCapability[];
}

export interface PlatformMirrorKernelProviderRegistry {
  kind: "platform_mirror_kernel_provider_registry";
  version: typeof PLATFORM_MIRROR_KERNEL_VERSION;
  adapters: PlatformMirrorKernelProviderAdapterManifest[];
}

export type PlatformMirrorKernelCapabilityIndex = Record<
  PlatformMirrorKernelProviderCapability,
  PlatformMirrorKernelProvider[]
>;

export interface PlatformMirrorKernel {
  kind: "platform_mirror_kernel";
  version: typeof PLATFORM_MIRROR_KERNEL_VERSION;
  contract: PlatformMirrorKernelContract;
  providerRegistry: PlatformMirrorKernelProviderRegistry;
  capabilityIndex: PlatformMirrorKernelCapabilityIndex;
}

export type PlatformMirrorKernelCapabilitySummary = PlatformKernelCatalogCapabilitySummary<
  PlatformMirrorKernelProviderCapability,
  PlatformMirrorKernelProvider
>;

export type PlatformMirrorKernelCatalogCoverage = PlatformKernelCatalogCoverage<
  PlatformMirrorKernelProvider,
  PlatformMirrorKernelContractPrimitive
>;

export interface PlatformMirrorKernelCatalog {
  kind: "platform_mirror_kernel_catalog";
  version: typeof PLATFORM_MIRROR_KERNEL_VERSION;
  kernel: PlatformMirrorKernel;
  providerCount: number;
  capabilityCount: number;
  coverage: PlatformMirrorKernelCatalogCoverage;
  capabilities: PlatformMirrorKernelCapabilitySummary[];
}

export interface PlatformMirrorKernelGovernanceSnapshot {
  kernelVersion: typeof PLATFORM_MIRROR_KERNEL_VERSION;
  tableId?: PlatformMirrorKernelPrimitiveTableId;
  recordId?: string;
  primitiveTableIds?: PlatformMirrorKernelPrimitiveTableId[];
  provider: PlatformMirrorKernelProvider;
  adapters?: PlatformMirrorKernelProviderAdapterManifest[];
  generatedAt: string;
  health: {
    status: PlatformMirrorKernelHealthStatus;
    staleAfterSeconds: number;
    reasons: string[];
  };
  mirrors: {
    tableId?: PlatformMirrorKernelPrimitiveTableId;
    recordId?: string;
    total: number;
    healthy: number;
    lagging: number;
    failed: number;
    paused: number;
    stale: number;
  };
  checkpoints: {
    tableId?: PlatformMirrorKernelPrimitiveTableId;
    recordId?: string;
    total: number;
    ready: number;
    running: number;
    replayRequired: number;
    blocked: number;
    paused: number;
    due: number;
    retryDue: number;
    retryWaiting: number;
    circuitOpen: number;
    activeLeases: number;
    expiredLeases: number;
    maxConsecutiveFailures: number;
  };
  schemaGovernance: {
    tableId?: PlatformMirrorKernelPrimitiveTableId;
    recordId?: string;
    snapshots: number;
    changedSnapshots: number;
    reviews: number;
    pendingReviews: number;
    changedReviews: number;
  };
}

export const PLATFORM_MIRROR_KERNEL_CONTRACT: PlatformMirrorKernelContract = {
  kind: "platform_mirror_kernel_contract",
  version: PLATFORM_MIRROR_KERNEL_VERSION,
  owns: ["source_mirror", "checkpoint", "schema_governance", "governance_snapshot"],
  providers: ["data_connection_source_mirror"]
};

export function platformMirrorKernelPrimitiveTableId(
  primitive: PlatformMirrorKernelContractPrimitive
): PlatformMirrorKernelPrimitiveTableId {
  return PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_IDS[primitive];
}

export function platformMirrorKernelPrimitiveRecordId(
  primitive: PlatformMirrorKernelContractPrimitive,
  value: object
): string {
  const tableId = platformMirrorKernelPrimitiveTableId(primitive);
  const record = value as Record<string, unknown>;
  const key = stringMirrorRecordKey(record.generatedAt ?? record.provider ?? primitive);
  return `${tableId}:${key}`;
}

function stringMirrorRecordKey(value: unknown): string {
  if (typeof value === "string" && value.length) return value;
  if (value && typeof value === "object") return JSON.stringify(value);
  return "unknown";
}
