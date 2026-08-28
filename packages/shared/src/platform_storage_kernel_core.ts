import { PLATFORM_DATASET_KERNEL_CONTRACT } from "./platform_dataset_kernel_core.js";
import type {
  PlatformDatasetKernel,
  PlatformDatasetKernelContractPrimitive,
  PlatformDatasetKernelProvider
} from "./platform_dataset_kernel_core.js";
import { PLATFORM_MIRROR_KERNEL_CONTRACT } from "./platform_mirror_kernel_core.js";
import type {
  PlatformMirrorKernel,
  PlatformMirrorKernelContractPrimitive,
  PlatformMirrorKernelProvider
} from "./platform_mirror_kernel_core.js";

export const PLATFORM_STORAGE_KERNEL_VERSION = "2026-06-22";
export const PLATFORM_STORAGE_KERNEL_MEMBERS = ["dataset", "mirror"] as const;

export type PlatformStorageKernelMember = typeof PLATFORM_STORAGE_KERNEL_MEMBERS[number];
export type PlatformStorageKernelContractPrimitive =
  | PlatformDatasetKernelContractPrimitive
  | PlatformMirrorKernelContractPrimitive;
export type PlatformStorageKernelProvider =
  | PlatformDatasetKernelProvider
  | PlatformMirrorKernelProvider;
export type PlatformStorageKernelCapability = PlatformStorageKernelContractPrimitive;
export type PlatformStorageKernelCapabilityIndex = Record<
  PlatformStorageKernelCapability,
  PlatformStorageKernelProvider[]
>;

export type PlatformStorageKernelProviderPrimitiveRelationId =
  `${PlatformStorageKernelMember}.${PlatformStorageKernelProvider}.${PlatformStorageKernelCapability}`;

export interface PlatformStorageKernelProviderPrimitiveRelation {
  id: PlatformStorageKernelProviderPrimitiveRelationId;
  member: PlatformStorageKernelMember;
  provider: PlatformStorageKernelProvider;
  primitive: PlatformStorageKernelCapability;
}

export type PlatformStorageKernelProviderPrimitiveRelationIndex = Record<
  PlatformStorageKernelProviderPrimitiveRelationId,
  PlatformStorageKernelProviderPrimitiveRelation
>;

export interface PlatformStorageKernelProviderPrimitiveRelationIntegrity {
  status: "ready" | "invalid";
  duplicateIds: PlatformStorageKernelProviderPrimitiveRelationId[];
  idMismatches: PlatformStorageKernelProviderPrimitiveRelationId[];
  missingIndexedIds: PlatformStorageKernelProviderPrimitiveRelationId[];
  orphanMembers: PlatformStorageKernelMember[];
  orphanProviders: PlatformStorageKernelProvider[];
  orphanPrimitives: PlatformStorageKernelCapability[];
}

export interface PlatformStorageKernelPrimitiveOwnership {
  capability: PlatformStorageKernelCapability;
  memberCount: number;
  members: PlatformStorageKernelMember[];
  providerCount: number;
  providers: PlatformStorageKernelProvider[];
}

export type PlatformStorageKernelPrimitiveIndex = Record<
  PlatformStorageKernelCapability,
  PlatformStorageKernelPrimitiveOwnership
>;

export interface PlatformStorageKernelProviderOwnership {
  provider: PlatformStorageKernelProvider;
  member: PlatformStorageKernelMember;
  primitiveCount: number;
  primitives: PlatformStorageKernelCapability[];
}

export type PlatformStorageKernelProviderIndex = Record<
  PlatformStorageKernelProvider,
  PlatformStorageKernelProviderOwnership
>;

export interface PlatformStorageKernelMemberOwnership {
  member: PlatformStorageKernelMember;
  kind: PlatformStorageKernelMemberContract["kind"];
  version: PlatformStorageKernelMemberContract["version"];
  primitiveCount: number;
  providerCount: number;
  primitives: PlatformStorageKernelCapability[];
  providers: PlatformStorageKernelProvider[];
}

export type PlatformStorageKernelMemberIndex = Record<
  PlatformStorageKernelMember,
  PlatformStorageKernelMemberOwnership
>;

export interface PlatformStorageKernelMemberContract {
  member: PlatformStorageKernelMember;
  kind: PlatformDatasetKernel["contract"]["kind"] | PlatformMirrorKernel["contract"]["kind"];
  version: PlatformDatasetKernel["contract"]["version"] | PlatformMirrorKernel["contract"]["version"];
  owns: PlatformStorageKernelContractPrimitive[];
  providers: PlatformStorageKernelProvider[];
}

export interface PlatformStorageKernelContract {
  kind: "platform_storage_kernel_contract";
  version: typeof PLATFORM_STORAGE_KERNEL_VERSION;
  owns: PlatformStorageKernelContractPrimitive[];
  providers: PlatformStorageKernelProvider[];
  members: PlatformStorageKernelMemberContract[];
}

export const PLATFORM_STORAGE_KERNEL_CONTRACT: PlatformStorageKernelContract = {
  kind: "platform_storage_kernel_contract",
  version: PLATFORM_STORAGE_KERNEL_VERSION,
  owns: uniqueStorageKernelValues([
    ...PLATFORM_DATASET_KERNEL_CONTRACT.owns,
    ...PLATFORM_MIRROR_KERNEL_CONTRACT.owns
  ]),
  providers: uniqueStorageKernelValues([
    ...PLATFORM_DATASET_KERNEL_CONTRACT.providers,
    ...PLATFORM_MIRROR_KERNEL_CONTRACT.providers
  ]),
  members: [{
    member: "dataset",
    kind: PLATFORM_DATASET_KERNEL_CONTRACT.kind,
    version: PLATFORM_DATASET_KERNEL_CONTRACT.version,
    owns: [...PLATFORM_DATASET_KERNEL_CONTRACT.owns],
    providers: [...PLATFORM_DATASET_KERNEL_CONTRACT.providers]
  }, {
    member: "mirror",
    kind: PLATFORM_MIRROR_KERNEL_CONTRACT.kind,
    version: PLATFORM_MIRROR_KERNEL_CONTRACT.version,
    owns: [...PLATFORM_MIRROR_KERNEL_CONTRACT.owns],
    providers: [...PLATFORM_MIRROR_KERNEL_CONTRACT.providers]
  }]
};

export interface PlatformStorageKernel {
  kind: "platform_storage_kernel";
  version: typeof PLATFORM_STORAGE_KERNEL_VERSION;
  contract: PlatformStorageKernelContract;
  members: readonly PlatformStorageKernelMember[];
  dataset: PlatformDatasetKernel;
  mirror: PlatformMirrorKernel;
  providerPrimitiveRelations: PlatformStorageKernelProviderPrimitiveRelation[];
  providerPrimitiveRelationIndex: PlatformStorageKernelProviderPrimitiveRelationIndex;
  providerPrimitiveRelationIntegrity: PlatformStorageKernelProviderPrimitiveRelationIntegrity;
  capabilityIndex: PlatformStorageKernelCapabilityIndex;
  primitiveIndex: PlatformStorageKernelPrimitiveIndex;
  providerIndex: PlatformStorageKernelProviderIndex;
  memberIndex: PlatformStorageKernelMemberIndex;
}

function uniqueStorageKernelValues<Value extends string>(values: readonly Value[]): Value[] {
  return [...new Set(values)];
}
