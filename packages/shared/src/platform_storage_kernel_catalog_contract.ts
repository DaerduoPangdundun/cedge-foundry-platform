import type { PlatformDatasetKernelCatalog } from "./platform_dataset_kernel_core.js";
import type { PlatformKernelCatalogCoverageStatus } from "./platform_kernel_catalog.js";
import type { PlatformMirrorKernelCatalog } from "./platform_mirror_kernel_core.js";
import {
  PLATFORM_STORAGE_KERNEL_VERSION
} from "./platform_storage_kernel_core.js";
import type {
  PlatformStorageKernelCapability,
  PlatformStorageKernelMember,
  PlatformStorageKernelProvider
} from "./platform_storage_kernel_core.js";

export const PLATFORM_STORAGE_KERNEL_CATALOG_VERSION = PLATFORM_STORAGE_KERNEL_VERSION;
export const PLATFORM_STORAGE_KERNEL_CATALOG_ID = "platform_storage_kernel_catalog";
export const PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS_TABLE_ID =
  "platform_storage_kernel.provider_primitive_relations";
export const PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX_TABLE_ID =
  "platform_storage_kernel.provider_primitive_relation_index";
export const PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INTEGRITY_TABLE_ID =
  "platform_storage_kernel.provider_primitive_relation_integrity";
export const PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_TABLE_ID =
  "platform_storage_kernel.primitive_projection_integrity";
export const PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_INTEGRITY_INDEX_TABLE_ID =
  "platform_storage_kernel.primitive_projection_integrity_index";
export const PLATFORM_STORAGE_KERNEL_PRIMITIVE_PROJECTION_RECORD_INDEX_TABLE_ID =
  "platform_storage_kernel.primitive_projection_record_index";
export const PLATFORM_STORAGE_KERNEL_PRIMITIVE_TABLE_ID_PREFIX = "platform_storage_kernel.primitive";

export type PlatformStorageKernelCatalogMember = PlatformStorageKernelMember;
export type PlatformStorageKernelCatalogCapabilityId =
  | typeof PLATFORM_STORAGE_KERNEL_CATALOG_ID
  | `${typeof PLATFORM_STORAGE_KERNEL_CATALOG_ID}.${PlatformStorageKernelCatalogMember}`
  | `${typeof PLATFORM_STORAGE_KERNEL_CATALOG_ID}.primitive.${PlatformStorageKernelCapability}`;
export type PlatformStorageKernelCatalogCapabilityScope = "platform" | "catalog" | "primitive";
export type PlatformStorageKernelPrimitiveTableId =
  `${typeof PLATFORM_STORAGE_KERNEL_PRIMITIVE_TABLE_ID_PREFIX}.${PlatformStorageKernelCapability}`;
export type PlatformStorageKernelPrimitiveTableColumnType = "string" | "enum" | "json";

export interface PlatformStorageKernelCatalogCoverageGap {
  catalog: PlatformStorageKernelCatalogMember;
  missingProviders: string[];
  extraProviders: string[];
  uncoveredContractPrimitives: string[];
}

export interface PlatformStorageKernelCatalogCoverage {
  status: PlatformKernelCatalogCoverageStatus;
  partialCatalogs: PlatformStorageKernelCatalogMember[];
  gaps: PlatformStorageKernelCatalogCoverageGap[];
}

export interface PlatformStorageKernelPrimitiveTableColumn {
  id: string;
  type: PlatformStorageKernelPrimitiveTableColumnType;
  required: boolean;
  allowedValues?: string[];
}

export interface PlatformStorageKernelPrimitiveTableMaterialization {
  mode: "read_model_projection";
  recordPath: string;
  memberRecordPaths: Partial<Record<PlatformStorageKernelCatalogMember, string>>;
}

export interface PlatformStorageKernelPrimitiveTable {
  id: PlatformStorageKernelPrimitiveTableId;
  kind: "platform_storage_kernel_primitive_table";
  primitive: PlatformStorageKernelCapability;
  primaryKey: "recordId";
  columnCount: number;
  columns: PlatformStorageKernelPrimitiveTableColumn[];
  materialization: PlatformStorageKernelPrimitiveTableMaterialization;
  memberCount: number;
  members: PlatformStorageKernelCatalogMember[];
  providerCount: number;
  providers: PlatformStorageKernelProvider[];
  missingProviders: PlatformStorageKernelProvider[];
  providerMemberCount: number;
  providerMembers: Partial<Record<PlatformStorageKernelProvider, PlatformStorageKernelCatalogMember>>;
  status: PlatformKernelCatalogCoverageStatus;
}

export interface PlatformStorageKernelCatalogSummary {
  id: PlatformStorageKernelCatalogCapabilityId;
  catalog: PlatformStorageKernelCatalogMember;
  kind: PlatformDatasetKernelCatalog["kind"] | PlatformMirrorKernelCatalog["kind"];
  version: PlatformDatasetKernelCatalog["version"] | PlatformMirrorKernelCatalog["version"];
  status: PlatformKernelCatalogCoverageStatus;
  providerCount: number;
  capabilityCount: number;
}

export interface PlatformStorageKernelCatalogCapabilitySummary {
  id: PlatformStorageKernelCatalogCapabilityId;
  scope: PlatformStorageKernelCatalogCapabilityScope;
  catalog?: PlatformStorageKernelCatalogMember;
  capability?: PlatformStorageKernelCapability;
  memberCount?: number;
  members?: PlatformStorageKernelCatalogMember[];
  status: PlatformKernelCatalogCoverageStatus;
  providerCount: number;
  capabilityCount: number;
  providers?: PlatformStorageKernelProvider[];
  missingProviders?: PlatformStorageKernelProvider[];
}
