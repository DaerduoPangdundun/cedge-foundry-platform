import {
  platformStorageKernelCatalogReadModel,
  type PlatformStorageKernelCatalogInput,
  type PlatformStorageKernelCatalogReadModel
} from "./platform_storage_kernel_catalog.js";
import type {
  PlatformStorageKernelDatabase
} from "./platform_storage_kernel_database_assembly.js";
import type {
  PlatformStorageKernelDatabaseRelationGraphBaseline,
  PlatformStorageKernelDatabaseRelationGraphDriftAudit
} from "./platform_storage_kernel_database_relation_graph.js";
import type {
  PlatformStorageKernelDatabaseSchemaBaseline,
  PlatformStorageKernelDatabaseSchemaBaselineId,
  PlatformStorageKernelDatabaseSchemaDriftAudit,
  PlatformStorageKernelDatabaseSchemaExpectation
} from "./platform_storage_kernel_database_schema.js";
import type {
  PlatformStorageKernelDatabaseGovernanceAudit,
  PlatformStorageKernelDatabaseGovernanceBaseline,
  PlatformStorageKernelDatabaseGovernanceBaselineDriftAudit,
  PlatformStorageKernelDatabaseGovernanceBaselineId,
  PlatformStorageKernelDatabaseGovernancePromotionGate,
  PlatformStorageKernelDatabaseGovernancePromotionLedgerChainAudit,
  PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpoint,
  PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointDriftAudit,
  PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointReconciliationGate,
  PlatformStorageKernelDatabaseGovernancePromotionLedgerEntry,
  PlatformStorageKernelDatabaseGovernancePromotionManifest
} from "./platform_storage_kernel_database_governance.js";
import {
  platformStorageKernelDatabaseGovernanceAuditFromDatabase,
  platformStorageKernelDatabaseGovernanceBaselineFromDatabase
} from "./platform_storage_kernel_database_governance.js";
import {
  platformStorageKernelDatabaseGovernanceBaselineDriftAuditFromDatabase,
  platformStorageKernelDatabaseGovernancePromotionGateFromDatabase,
  platformStorageKernelDatabaseGovernancePromotionLedgerChainAuditFromEntries,
  platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointFromEntries,
  platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointDriftAuditFromEntries,
  platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointReconciliationGateFromEntries,
  platformStorageKernelDatabaseGovernancePromotionLedgerEntryFromDatabase,
  platformStorageKernelDatabaseGovernancePromotionManifestFromDatabase
} from "./platform_storage_kernel_database_governance.js";
import {
  platformStorageKernelDatabaseRelationGraphDriftAuditFromDatabase
} from "./platform_storage_kernel_database_relation_graph.js";
import {
  platformStorageKernelDatabaseSchemaBaselineFromDatabase,
  platformStorageKernelDatabaseSchemaDriftAuditFromDatabase
} from "./platform_storage_kernel_database_schema.js";

export interface PlatformStorageKernelDatabaseGovernanceAccessInput {
  catalog?: Pick<PlatformStorageKernelCatalogReadModel, "database">;
  catalogInput?: PlatformStorageKernelCatalogInput;
}

export interface PlatformStorageKernelDatabaseSchemaBaselineInput
  extends PlatformStorageKernelDatabaseGovernanceAccessInput {
  baselineId?: PlatformStorageKernelDatabaseSchemaBaselineId;
}

export interface PlatformStorageKernelDatabaseSchemaDriftAuditInput
  extends PlatformStorageKernelDatabaseGovernanceAccessInput {
  expectedSchemaBaseline?: PlatformStorageKernelDatabaseSchemaBaseline;
  expectedSchemas?: readonly PlatformStorageKernelDatabaseSchemaExpectation[];
}

export interface PlatformStorageKernelDatabaseRelationGraphDriftAuditInput
  extends PlatformStorageKernelDatabaseGovernanceAccessInput {
  expectedRelationGraphBaseline?: PlatformStorageKernelDatabaseRelationGraphBaseline;
}

export interface PlatformStorageKernelDatabaseGovernanceAuditInput
  extends PlatformStorageKernelDatabaseGovernanceAccessInput {
  expectedSchemaBaseline?: PlatformStorageKernelDatabaseSchemaBaseline;
  expectedSchemas?: readonly PlatformStorageKernelDatabaseSchemaExpectation[];
  expectedRelationGraphBaseline?: PlatformStorageKernelDatabaseRelationGraphBaseline;
}

export interface PlatformStorageKernelDatabaseGovernanceBaselineInput
  extends PlatformStorageKernelDatabaseGovernanceAccessInput {
  baselineId?: PlatformStorageKernelDatabaseGovernanceBaselineId;
  schemaBaselineId?: PlatformStorageKernelDatabaseSchemaBaselineId;
}

export interface PlatformStorageKernelDatabaseGovernanceBaselineDriftAuditInput
  extends PlatformStorageKernelDatabaseGovernanceAccessInput {
  expectedGovernanceBaseline?: PlatformStorageKernelDatabaseGovernanceBaseline;
}

export interface PlatformStorageKernelDatabaseGovernancePromotionGateInput
  extends PlatformStorageKernelDatabaseGovernanceAuditInput {
  expectedGovernanceBaseline?: PlatformStorageKernelDatabaseGovernanceBaseline;
}

export type PlatformStorageKernelDatabaseGovernancePromotionManifestInput =
  PlatformStorageKernelDatabaseGovernancePromotionGateInput;

export interface PlatformStorageKernelDatabaseGovernancePromotionLedgerEntryInput
  extends PlatformStorageKernelDatabaseGovernancePromotionGateInput {
  sequence?: number;
  previousLedgerDigest?: string;
}

export interface PlatformStorageKernelDatabaseGovernancePromotionLedgerChainAuditInput {
  entries: readonly PlatformStorageKernelDatabaseGovernancePromotionLedgerEntry[];
}

export type PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointInput =
  PlatformStorageKernelDatabaseGovernancePromotionLedgerChainAuditInput;

export interface PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointDriftAuditInput
  extends PlatformStorageKernelDatabaseGovernancePromotionLedgerChainAuditInput {
  expectedCheckpoint?: PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpoint;
}

export type PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointReconciliationGateInput =
  PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointDriftAuditInput;

export function platformStorageKernelDatabaseRelationGraphDriftAudit(
  input: PlatformStorageKernelDatabaseRelationGraphDriftAuditInput = {}
): PlatformStorageKernelDatabaseRelationGraphDriftAudit {
  return platformStorageKernelDatabaseRelationGraphDriftAuditFromDatabase({
    database: platformStorageKernelDatabaseFromInput(input),
    expectedRelationGraphBaseline: input.expectedRelationGraphBaseline
  });
}

export function platformStorageKernelDatabaseSchemaBaseline(
  input: PlatformStorageKernelDatabaseSchemaBaselineInput = {}
): PlatformStorageKernelDatabaseSchemaBaseline {
  return platformStorageKernelDatabaseSchemaBaselineFromDatabase({
    database: platformStorageKernelDatabaseFromInput(input),
    baselineId: input.baselineId
  });
}

export function platformStorageKernelDatabaseSchemaDriftAudit(
  input: PlatformStorageKernelDatabaseSchemaDriftAuditInput = {}
): PlatformStorageKernelDatabaseSchemaDriftAudit {
  const database = platformStorageKernelDatabaseFromInput(input);
  return platformStorageKernelDatabaseSchemaDriftAuditFromDatabase({
    database,
    expectedSchemaBaseline: input.expectedSchemaBaseline,
    expectedSchemas: input.expectedSchemas
  });
}

export function platformStorageKernelDatabaseGovernanceAudit(
  input: PlatformStorageKernelDatabaseGovernanceAuditInput = {}
): PlatformStorageKernelDatabaseGovernanceAudit {
  return platformStorageKernelDatabaseGovernanceAuditFromDatabase({
    database: platformStorageKernelDatabaseFromInput(input),
    expectedSchemaBaseline: input.expectedSchemaBaseline,
    expectedSchemas: input.expectedSchemas,
    expectedRelationGraphBaseline: input.expectedRelationGraphBaseline
  });
}

export function platformStorageKernelDatabaseGovernanceBaseline(
  input: PlatformStorageKernelDatabaseGovernanceBaselineInput = {}
): PlatformStorageKernelDatabaseGovernanceBaseline {
  const database = platformStorageKernelDatabaseFromInput(input);
  return platformStorageKernelDatabaseGovernanceBaselineFromDatabase({
    database,
    schemaBaseline: platformStorageKernelDatabaseSchemaBaselineFromDatabase({
      database,
      baselineId: input.schemaBaselineId
    }),
    baselineId: input.baselineId
  });
}

export function platformStorageKernelDatabaseGovernanceBaselineDriftAudit(
  input: PlatformStorageKernelDatabaseGovernanceBaselineDriftAuditInput = {}
): PlatformStorageKernelDatabaseGovernanceBaselineDriftAudit {
  return platformStorageKernelDatabaseGovernanceBaselineDriftAuditFromDatabase({
    actualGovernanceBaseline: platformStorageKernelDatabaseGovernanceBaseline(input),
    expectedGovernanceBaseline: input.expectedGovernanceBaseline
  });
}

export function platformStorageKernelDatabaseGovernancePromotionGate(
  input: PlatformStorageKernelDatabaseGovernancePromotionGateInput = {}
): PlatformStorageKernelDatabaseGovernancePromotionGate {
  return platformStorageKernelDatabaseGovernancePromotionGateFromDatabase({
    governanceAudit: platformStorageKernelDatabaseGovernanceAudit(input),
    baselineDriftAudit: platformStorageKernelDatabaseGovernanceBaselineDriftAudit(input)
  });
}

export function platformStorageKernelDatabaseGovernancePromotionManifest(
  input: PlatformStorageKernelDatabaseGovernancePromotionManifestInput = {}
): PlatformStorageKernelDatabaseGovernancePromotionManifest {
  return platformStorageKernelDatabaseGovernancePromotionManifestFromDatabase({
    governanceBaseline: platformStorageKernelDatabaseGovernanceBaseline(input),
    promotionGate: platformStorageKernelDatabaseGovernancePromotionGate(input)
  });
}

export function platformStorageKernelDatabaseGovernancePromotionLedgerEntry(
  input: PlatformStorageKernelDatabaseGovernancePromotionLedgerEntryInput = {}
): PlatformStorageKernelDatabaseGovernancePromotionLedgerEntry {
  return platformStorageKernelDatabaseGovernancePromotionLedgerEntryFromDatabase({
    promotionManifest: platformStorageKernelDatabaseGovernancePromotionManifest(input),
    sequence: input.sequence,
    previousLedgerDigest: input.previousLedgerDigest
  });
}

export function platformStorageKernelDatabaseGovernancePromotionLedgerChainAudit(
  input: PlatformStorageKernelDatabaseGovernancePromotionLedgerChainAuditInput
): PlatformStorageKernelDatabaseGovernancePromotionLedgerChainAudit {
  return platformStorageKernelDatabaseGovernancePromotionLedgerChainAuditFromEntries(input);
}

export function platformStorageKernelDatabaseGovernancePromotionLedgerCheckpoint(
  input: PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointInput
): PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpoint {
  return platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointFromEntries(input);
}

export function platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointDriftAudit(
  input: PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointDriftAuditInput
): PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointDriftAudit {
  return platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointDriftAuditFromEntries(input);
}

export function platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointReconciliationGate(
  input: PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointReconciliationGateInput
): PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointReconciliationGate {
  return platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointReconciliationGateFromEntries(input);
}

function platformStorageKernelDatabaseFromInput(
  input: PlatformStorageKernelDatabaseGovernanceAccessInput
): PlatformStorageKernelDatabase {
  return input.catalog?.database ?? platformStorageKernelCatalogReadModel(input.catalogInput).database;
}
