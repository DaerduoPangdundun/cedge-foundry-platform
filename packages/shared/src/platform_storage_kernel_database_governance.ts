import type { PlatformKernelCatalogCoverageStatus } from "./platform_kernel_catalog.js";
import type {
  PlatformStorageKernelDatabase,
  PlatformStorageKernelDatabaseTableId
} from "./platform_storage_kernel_database_assembly.js";
import type {
  PlatformStorageKernelDatabaseRelationGraphBaseline,
  PlatformStorageKernelDatabaseRelationGraphBaselineId
} from "./platform_storage_kernel_database_relation_graph.js";
import type {
  PlatformStorageKernelDatabaseSchemaBaseline,
  PlatformStorageKernelDatabaseSchemaBaselineId,
  PlatformStorageKernelDatabaseSchemaExpectation
} from "./platform_storage_kernel_database_schema.js";
import {
  platformStorageKernelDatabaseRelationGraphDriftAuditFromDatabase
} from "./platform_storage_kernel_database_relation_graph.js";
import {
  platformStorageKernelDatabaseSchemaDriftAuditFromDatabase
} from "./platform_storage_kernel_database_schema.js";

export type PlatformStorageKernelDatabaseGovernanceIssueType =
  | "constraint_integrity"
  | "schema_drift"
  | "relation_graph_drift"
  | "dependency_cycle";
export type PlatformStorageKernelDatabaseGovernanceBaselineId =
  "platform_storage_kernel.database.governance_baseline";
export type PlatformStorageKernelDatabaseGovernanceBaselineDriftIssueType =
  "changed_governance";
export type PlatformStorageKernelDatabaseGovernancePromotionDecision =
  | "promote"
  | "block";
export type PlatformStorageKernelDatabaseGovernancePromotionBlockerType =
  | "governance_audit_issue"
  | "governance_baseline_drift";
export type PlatformStorageKernelDatabaseGovernancePromotionManifestId =
  "platform_storage_kernel.database.governance_promotion_manifest";
export type PlatformStorageKernelDatabaseGovernancePromotionLedgerEntryId =
  `${PlatformStorageKernelDatabaseGovernancePromotionManifestId}.ledger.${number}`;
export type PlatformStorageKernelDatabaseGovernancePromotionLedgerChainIssueType =
  | "non_contiguous_sequence"
  | "broken_previous_digest"
  | "broken_chain_digest";
export type PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointId =
  "platform_storage_kernel.database.governance_promotion_ledger_checkpoint";
export type PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointDriftIssueType =
  "changed_checkpoint";
export type PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointReconciliationDecision =
  | "accept"
  | "block";
export type PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointReconciliationBlockerType =
  | "ledger_chain_issue"
  | "checkpoint_drift";

export interface PlatformStorageKernelDatabaseGovernanceIssue {
  issueType: PlatformStorageKernelDatabaseGovernanceIssueType;
  issueCount: number;
  tableIds?: PlatformStorageKernelDatabaseTableId[];
}

export interface PlatformStorageKernelDatabaseGovernanceAudit {
  status: PlatformKernelCatalogCoverageStatus;
  constraintIntegrityStatus: PlatformKernelCatalogCoverageStatus;
  schemaDriftStatus: PlatformKernelCatalogCoverageStatus;
  relationGraphDriftStatus: PlatformKernelCatalogCoverageStatus;
  dependencyCycleCount: number;
  issueCount: number;
  constraintIntegrityIssueCount: number;
  schemaDriftIssueCount: number;
  relationGraphDriftIssueCount: number;
  dependencyCycleIssueCount: number;
  issues: PlatformStorageKernelDatabaseGovernanceIssue[];
}

export interface PlatformStorageKernelDatabaseGovernanceBaseline {
  id: PlatformStorageKernelDatabaseGovernanceBaselineId;
  kind: "platform_storage_kernel_database_governance_baseline";
  databaseId: "platform_storage_kernel.database";
  databaseVersion: string;
  schemaBaselineId: PlatformStorageKernelDatabaseSchemaBaselineId;
  schemaDigest: string;
  relationGraphBaselineId: PlatformStorageKernelDatabaseRelationGraphBaselineId;
  relationGraphDigest: string;
  constraintIntegrityStatus: PlatformKernelCatalogCoverageStatus;
  constraintIntegrityIssueCount: number;
  dependencyCycleCount: number;
  governanceDigest: string;
}

export interface PlatformStorageKernelDatabaseGovernanceBaselineDriftIssue {
  issueType: PlatformStorageKernelDatabaseGovernanceBaselineDriftIssueType;
  expectedDigest: string;
  actualDigest: string;
  expectedSchemaDigest: string;
  actualSchemaDigest: string;
  expectedRelationGraphDigest: string;
  actualRelationGraphDigest: string;
  expectedConstraintIntegrityIssueCount: number;
  actualConstraintIntegrityIssueCount: number;
  expectedDependencyCycleCount: number;
  actualDependencyCycleCount: number;
}

export interface PlatformStorageKernelDatabaseGovernanceBaselineDriftAudit {
  status: PlatformKernelCatalogCoverageStatus;
  baselineId?: PlatformStorageKernelDatabaseGovernanceBaselineId;
  baselineDigest?: string;
  expectedGovernanceDigest: string;
  actualGovernanceDigest: string;
  issueCount: number;
  changedGovernanceCount: number;
  issues: PlatformStorageKernelDatabaseGovernanceBaselineDriftIssue[];
}

export interface PlatformStorageKernelDatabaseGovernancePromotionBlocker {
  blockerType: PlatformStorageKernelDatabaseGovernancePromotionBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelDatabaseGovernancePromotionGate {
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelDatabaseGovernancePromotionDecision;
  governanceStatus: PlatformKernelCatalogCoverageStatus;
  governanceIssueCount: number;
  baselineDriftStatus: PlatformKernelCatalogCoverageStatus;
  baselineDriftIssueCount: number;
  blockerCount: number;
  blockers: PlatformStorageKernelDatabaseGovernancePromotionBlocker[];
}

export interface PlatformStorageKernelDatabaseGovernancePromotionManifest {
  id: PlatformStorageKernelDatabaseGovernancePromotionManifestId;
  kind: "platform_storage_kernel_database_governance_promotion_manifest";
  databaseId: "platform_storage_kernel.database";
  databaseVersion: string;
  governanceBaselineId: PlatformStorageKernelDatabaseGovernanceBaselineId;
  governanceDigest: string;
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelDatabaseGovernancePromotionDecision;
  blockerCount: number;
  blockers: PlatformStorageKernelDatabaseGovernancePromotionBlocker[];
  promotionDigest: string;
}

export interface PlatformStorageKernelDatabaseGovernancePromotionLedgerEntry {
  id: PlatformStorageKernelDatabaseGovernancePromotionLedgerEntryId;
  kind: "platform_storage_kernel_database_governance_promotion_ledger_entry";
  sequence: number;
  manifestId: PlatformStorageKernelDatabaseGovernancePromotionManifestId;
  databaseId: "platform_storage_kernel.database";
  databaseVersion: string;
  governanceBaselineId: PlatformStorageKernelDatabaseGovernanceBaselineId;
  governanceDigest: string;
  promotionDigest: string;
  previousLedgerDigest?: string;
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelDatabaseGovernancePromotionDecision;
  blockerCount: number;
  blockers: PlatformStorageKernelDatabaseGovernancePromotionBlocker[];
  ledgerDigest: string;
  chainDigest: string;
}

export interface PlatformStorageKernelDatabaseGovernancePromotionLedgerChainIssue {
  issueType: PlatformStorageKernelDatabaseGovernancePromotionLedgerChainIssueType;
  entryId: PlatformStorageKernelDatabaseGovernancePromotionLedgerEntryId;
  expectedSequence?: number;
  actualSequence?: number;
  expectedPreviousLedgerDigest?: string;
  actualPreviousLedgerDigest?: string;
  expectedChainDigest?: string;
  actualChainDigest?: string;
}

export interface PlatformStorageKernelDatabaseGovernancePromotionLedgerChainAudit {
  status: PlatformKernelCatalogCoverageStatus;
  entryCount: number;
  issueCount: number;
  nonContiguousSequenceCount: number;
  brokenPreviousDigestCount: number;
  brokenChainDigestCount: number;
  issues: PlatformStorageKernelDatabaseGovernancePromotionLedgerChainIssue[];
}

export interface PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpoint {
  id: PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointId;
  kind: "platform_storage_kernel_database_governance_promotion_ledger_checkpoint";
  status: PlatformKernelCatalogCoverageStatus;
  entryCount: number;
  issueCount: number;
  headEntryId?: PlatformStorageKernelDatabaseGovernancePromotionLedgerEntryId;
  headSequence?: number;
  headLedgerDigest?: string;
  headChainDigest?: string;
  checkpointDigest: string;
}

export interface PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointDriftIssue {
  issueType: PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointDriftIssueType;
  expectedDigest: string;
  actualDigest: string;
  expectedEntryCount: number;
  actualEntryCount: number;
  expectedIssueCount: number;
  actualIssueCount: number;
  expectedHeadChainDigest?: string;
  actualHeadChainDigest?: string;
}

export interface PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointDriftAudit {
  status: PlatformKernelCatalogCoverageStatus;
  checkpointId?: PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointId;
  checkpointDigest?: string;
  expectedCheckpointDigest: string;
  actualCheckpointDigest: string;
  issueCount: number;
  changedCheckpointCount: number;
  issues: PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointDriftIssue[];
}

export interface PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointReconciliationBlocker {
  blockerType: PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointReconciliationBlockerType;
  issueCount: number;
}

export interface PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointReconciliationGate {
  status: PlatformKernelCatalogCoverageStatus;
  decision: PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointReconciliationDecision;
  chainAuditStatus: PlatformKernelCatalogCoverageStatus;
  chainAuditIssueCount: number;
  checkpointDriftStatus: PlatformKernelCatalogCoverageStatus;
  checkpointDriftIssueCount: number;
  blockerCount: number;
  blockers: PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointReconciliationBlocker[];
}

const PLATFORM_STORAGE_KERNEL_DATABASE_GOVERNANCE_BASELINE_ID =
  "platform_storage_kernel.database.governance_baseline";

export function platformStorageKernelDatabaseGovernanceBaselineFromDatabase(input: {
  database: PlatformStorageKernelDatabase;
  schemaBaseline: PlatformStorageKernelDatabaseSchemaBaseline;
  relationGraphBaseline?: PlatformStorageKernelDatabaseRelationGraphBaseline;
  baselineId?: PlatformStorageKernelDatabaseGovernanceBaselineId;
}): PlatformStorageKernelDatabaseGovernanceBaseline {
  const relationGraphBaseline = input.relationGraphBaseline ?? input.database.relationGraphBaseline;
  return {
    id: input.baselineId ?? PLATFORM_STORAGE_KERNEL_DATABASE_GOVERNANCE_BASELINE_ID,
    kind: "platform_storage_kernel_database_governance_baseline",
    databaseId: input.database.id,
    databaseVersion: input.database.version,
    schemaBaselineId: input.schemaBaseline.id,
    schemaDigest: input.schemaBaseline.schemaDigest,
    relationGraphBaselineId: relationGraphBaseline.id,
    relationGraphDigest: relationGraphBaseline.relationGraphDigest,
    constraintIntegrityStatus: input.database.constraintIntegrity.status,
    constraintIntegrityIssueCount: input.database.constraintIntegrity.issueCount,
    dependencyCycleCount: input.database.tableDependencyCycleCount,
    governanceDigest: platformStorageKernelDatabaseGovernanceDigest({
      schemaDigest: input.schemaBaseline.schemaDigest,
      relationGraphDigest: relationGraphBaseline.relationGraphDigest,
      constraintIntegrityStatus: input.database.constraintIntegrity.status,
      constraintIntegrityIssueCount: input.database.constraintIntegrity.issueCount,
      dependencyCycleCount: input.database.tableDependencyCycleCount
    })
  };
}

export function platformStorageKernelDatabaseGovernanceAuditFromDatabase(input: {
  database: PlatformStorageKernelDatabase;
  expectedSchemaBaseline?: PlatformStorageKernelDatabaseSchemaBaseline;
  expectedSchemas?: readonly PlatformStorageKernelDatabaseSchemaExpectation[];
  expectedRelationGraphBaseline?: PlatformStorageKernelDatabaseRelationGraphBaseline;
}): PlatformStorageKernelDatabaseGovernanceAudit {
  const schemaDrift = platformStorageKernelDatabaseSchemaDriftAuditFromDatabase({
    database: input.database,
    expectedSchemaBaseline: input.expectedSchemaBaseline,
    expectedSchemas: input.expectedSchemas
  });
  const relationGraphDrift = platformStorageKernelDatabaseRelationGraphDriftAuditFromDatabase({
    database: input.database,
    expectedRelationGraphBaseline: input.expectedRelationGraphBaseline
  });
  const dependencyCycleIssueCount = input.database.tableDependencyCycleCount > 0 ? 1 : 0;
  const issues = platformStorageKernelDatabaseGovernanceIssues({
    constraintIntegrityIssueCount: input.database.constraintIntegrity.issueCount,
    schemaDriftIssueCount: schemaDrift.issueCount,
    relationGraphDriftIssueCount: relationGraphDrift.issueCount,
    dependencyCycleIssueCount,
    dependencyCycleTableIds: input.database.tableDependencyCycleTableIds
  });
  return {
    status: issues.length ? "partial" : "ready",
    constraintIntegrityStatus: input.database.constraintIntegrity.status,
    schemaDriftStatus: schemaDrift.status,
    relationGraphDriftStatus: relationGraphDrift.status,
    dependencyCycleCount: input.database.tableDependencyCycleCount,
    issueCount: issues.reduce((total, issue) => total + issue.issueCount, 0),
    constraintIntegrityIssueCount: input.database.constraintIntegrity.issueCount,
    schemaDriftIssueCount: schemaDrift.issueCount,
    relationGraphDriftIssueCount: relationGraphDrift.issueCount,
    dependencyCycleIssueCount,
    issues
  };
}

function platformStorageKernelDatabaseGovernanceIssues(input: {
  constraintIntegrityIssueCount: number;
  schemaDriftIssueCount: number;
  relationGraphDriftIssueCount: number;
  dependencyCycleIssueCount: number;
  dependencyCycleTableIds: PlatformStorageKernelDatabase["tableDependencyCycleTableIds"];
}): PlatformStorageKernelDatabaseGovernanceIssue[] {
  return [
    ...(input.constraintIntegrityIssueCount > 0 ? [{
      issueType: "constraint_integrity" as const,
      issueCount: input.constraintIntegrityIssueCount
    }] : []),
    ...(input.schemaDriftIssueCount > 0 ? [{
      issueType: "schema_drift" as const,
      issueCount: input.schemaDriftIssueCount
    }] : []),
    ...(input.relationGraphDriftIssueCount > 0 ? [{
      issueType: "relation_graph_drift" as const,
      issueCount: input.relationGraphDriftIssueCount
    }] : []),
    ...(input.dependencyCycleIssueCount > 0 ? [{
      issueType: "dependency_cycle" as const,
      issueCount: input.dependencyCycleIssueCount,
      tableIds: input.dependencyCycleTableIds
    }] : [])
  ];
}

function platformStorageKernelDatabaseGovernanceDigest(input: {
  schemaDigest: string;
  relationGraphDigest: string;
  constraintIntegrityStatus: string;
  constraintIntegrityIssueCount: number;
  dependencyCycleCount: number;
}): string {
  return [
    input.schemaDigest,
    input.relationGraphDigest,
    input.constraintIntegrityStatus,
    input.constraintIntegrityIssueCount,
    input.dependencyCycleCount
  ].join("||");
}

const PLATFORM_STORAGE_KERNEL_DATABASE_GOVERNANCE_PROMOTION_MANIFEST_ID =
  "platform_storage_kernel.database.governance_promotion_manifest";

export function platformStorageKernelDatabaseGovernanceBaselineDriftAuditFromDatabase(input: {
  actualGovernanceBaseline: PlatformStorageKernelDatabaseGovernanceBaseline;
  expectedGovernanceBaseline?: PlatformStorageKernelDatabaseGovernanceBaseline;
}): PlatformStorageKernelDatabaseGovernanceBaselineDriftAudit {
  const expectedBaseline = input.expectedGovernanceBaseline ?? input.actualGovernanceBaseline;
  const issues = platformStorageKernelDatabaseGovernanceBaselineDriftIssues(
    expectedBaseline,
    input.actualGovernanceBaseline
  );
  return {
    status: issues.length ? "partial" : "ready",
    ...(input.expectedGovernanceBaseline ? {
      baselineId: input.expectedGovernanceBaseline.id,
      baselineDigest: input.expectedGovernanceBaseline.governanceDigest
    } : {}),
    expectedGovernanceDigest: expectedBaseline.governanceDigest,
    actualGovernanceDigest: input.actualGovernanceBaseline.governanceDigest,
    issueCount: issues.length,
    changedGovernanceCount: issues.length,
    issues
  };
}

export function platformStorageKernelDatabaseGovernancePromotionGateFromDatabase(input: {
  governanceAudit: PlatformStorageKernelDatabaseGovernanceAudit;
  baselineDriftAudit: PlatformStorageKernelDatabaseGovernanceBaselineDriftAudit;
}): PlatformStorageKernelDatabaseGovernancePromotionGate {
  const blockers = platformStorageKernelDatabaseGovernancePromotionBlockers(input);
  return {
    status: blockers.length ? "partial" : "ready",
    decision: blockers.length ? "block" : "promote",
    governanceStatus: input.governanceAudit.status,
    governanceIssueCount: input.governanceAudit.issueCount,
    baselineDriftStatus: input.baselineDriftAudit.status,
    baselineDriftIssueCount: input.baselineDriftAudit.issueCount,
    blockerCount: blockers.length,
    blockers
  };
}

export function platformStorageKernelDatabaseGovernancePromotionManifestFromDatabase(input: {
  governanceBaseline: PlatformStorageKernelDatabaseGovernanceBaseline;
  promotionGate: PlatformStorageKernelDatabaseGovernancePromotionGate;
}): PlatformStorageKernelDatabaseGovernancePromotionManifest {
  return {
    id: PLATFORM_STORAGE_KERNEL_DATABASE_GOVERNANCE_PROMOTION_MANIFEST_ID,
    kind: "platform_storage_kernel_database_governance_promotion_manifest",
    databaseId: input.governanceBaseline.databaseId,
    databaseVersion: input.governanceBaseline.databaseVersion,
    governanceBaselineId: input.governanceBaseline.id,
    governanceDigest: input.governanceBaseline.governanceDigest,
    status: input.promotionGate.status,
    decision: input.promotionGate.decision,
    blockerCount: input.promotionGate.blockerCount,
    blockers: input.promotionGate.blockers,
    promotionDigest: platformStorageKernelDatabaseGovernancePromotionManifestDigest(input)
  };
}

function platformStorageKernelDatabaseGovernanceBaselineDriftIssues(
  expectedBaseline: PlatformStorageKernelDatabaseGovernanceBaseline,
  actualBaseline: PlatformStorageKernelDatabaseGovernanceBaseline
): PlatformStorageKernelDatabaseGovernanceBaselineDriftIssue[] {
  if (expectedBaseline.governanceDigest === actualBaseline.governanceDigest) {
    return [];
  }
  return [{
    issueType: "changed_governance",
    expectedDigest: expectedBaseline.governanceDigest,
    actualDigest: actualBaseline.governanceDigest,
    expectedSchemaDigest: expectedBaseline.schemaDigest,
    actualSchemaDigest: actualBaseline.schemaDigest,
    expectedRelationGraphDigest: expectedBaseline.relationGraphDigest,
    actualRelationGraphDigest: actualBaseline.relationGraphDigest,
    expectedConstraintIntegrityIssueCount: expectedBaseline.constraintIntegrityIssueCount,
    actualConstraintIntegrityIssueCount: actualBaseline.constraintIntegrityIssueCount,
    expectedDependencyCycleCount: expectedBaseline.dependencyCycleCount,
    actualDependencyCycleCount: actualBaseline.dependencyCycleCount
  }];
}

function platformStorageKernelDatabaseGovernancePromotionBlockers(input: {
  governanceAudit: PlatformStorageKernelDatabaseGovernanceAudit;
  baselineDriftAudit: PlatformStorageKernelDatabaseGovernanceBaselineDriftAudit;
}): PlatformStorageKernelDatabaseGovernancePromotionBlocker[] {
  return [
    ...(input.governanceAudit.issueCount > 0 ? [{
      blockerType: "governance_audit_issue" as const,
      issueCount: input.governanceAudit.issueCount
    }] : []),
    ...(input.baselineDriftAudit.issueCount > 0 ? [{
      blockerType: "governance_baseline_drift" as const,
      issueCount: input.baselineDriftAudit.issueCount
    }] : [])
  ];
}

function platformStorageKernelDatabaseGovernancePromotionManifestDigest(input: {
  governanceBaseline: PlatformStorageKernelDatabaseGovernanceBaseline;
  promotionGate: PlatformStorageKernelDatabaseGovernancePromotionGate;
}): string {
  return [
    input.governanceBaseline.governanceDigest,
    input.promotionGate.decision,
    input.promotionGate.governanceIssueCount,
    input.promotionGate.baselineDriftIssueCount,
    input.promotionGate.blockerCount,
    ...input.promotionGate.blockers.map((blocker) => `${blocker.blockerType}:${blocker.issueCount}`)
  ].join("||");
}

const PLATFORM_STORAGE_KERNEL_DATABASE_GOVERNANCE_PROMOTION_LEDGER_CHECKPOINT_ID =
  "platform_storage_kernel.database.governance_promotion_ledger_checkpoint";

export function platformStorageKernelDatabaseGovernancePromotionLedgerEntryFromDatabase(input: {
  promotionManifest: PlatformStorageKernelDatabaseGovernancePromotionManifest;
  sequence?: number;
  previousLedgerDigest?: string;
}): PlatformStorageKernelDatabaseGovernancePromotionLedgerEntry {
  const sequence = input.sequence ?? 0;
  const ledgerDigest = platformStorageKernelDatabaseGovernancePromotionLedgerDigest({
    promotionManifest: input.promotionManifest,
    sequence
  });
  return {
    id: `${input.promotionManifest.id}.ledger.${sequence}`,
    kind: "platform_storage_kernel_database_governance_promotion_ledger_entry",
    sequence,
    manifestId: input.promotionManifest.id,
    databaseId: input.promotionManifest.databaseId,
    databaseVersion: input.promotionManifest.databaseVersion,
    governanceBaselineId: input.promotionManifest.governanceBaselineId,
    governanceDigest: input.promotionManifest.governanceDigest,
    promotionDigest: input.promotionManifest.promotionDigest,
    ...(input.previousLedgerDigest ? { previousLedgerDigest: input.previousLedgerDigest } : {}),
    status: input.promotionManifest.status,
    decision: input.promotionManifest.decision,
    blockerCount: input.promotionManifest.blockerCount,
    blockers: input.promotionManifest.blockers,
    ledgerDigest,
    chainDigest: platformStorageKernelDatabaseGovernancePromotionLedgerChainDigest({
      ledgerDigest,
      previousLedgerDigest: input.previousLedgerDigest
    })
  };
}

export function platformStorageKernelDatabaseGovernancePromotionLedgerChainAuditFromEntries(input: {
  entries: readonly PlatformStorageKernelDatabaseGovernancePromotionLedgerEntry[];
}): PlatformStorageKernelDatabaseGovernancePromotionLedgerChainAudit {
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const issues = entries.flatMap((entry, index) =>
    platformStorageKernelDatabaseGovernancePromotionLedgerChainIssues(entry, entries[index - 1], index)
  );
  return {
    status: issues.length ? "partial" : "ready",
    entryCount: entries.length,
    issueCount: issues.length,
    nonContiguousSequenceCount: issues.filter((issue) => issue.issueType === "non_contiguous_sequence").length,
    brokenPreviousDigestCount: issues.filter((issue) => issue.issueType === "broken_previous_digest").length,
    brokenChainDigestCount: issues.filter((issue) => issue.issueType === "broken_chain_digest").length,
    issues
  };
}

export function platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointFromEntries(input: {
  entries: readonly PlatformStorageKernelDatabaseGovernancePromotionLedgerEntry[];
}): PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpoint {
  const entries = [...input.entries].sort((left, right) => left.sequence - right.sequence);
  const headEntry = entries[entries.length - 1];
  const chainAudit = platformStorageKernelDatabaseGovernancePromotionLedgerChainAuditFromEntries({ entries });
  return {
    id: PLATFORM_STORAGE_KERNEL_DATABASE_GOVERNANCE_PROMOTION_LEDGER_CHECKPOINT_ID,
    kind: "platform_storage_kernel_database_governance_promotion_ledger_checkpoint",
    status: chainAudit.status,
    entryCount: chainAudit.entryCount,
    issueCount: chainAudit.issueCount,
    ...(headEntry ? {
      headEntryId: headEntry.id,
      headSequence: headEntry.sequence,
      headLedgerDigest: headEntry.ledgerDigest,
      headChainDigest: headEntry.chainDigest
    } : {}),
    checkpointDigest: platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointDigest({
      chainAudit,
      headEntry
    })
  };
}

export function platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointDriftAuditFromEntries(input: {
  entries: readonly PlatformStorageKernelDatabaseGovernancePromotionLedgerEntry[];
  expectedCheckpoint?: PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpoint;
}): PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointDriftAudit {
  const actualCheckpoint = platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointFromEntries(input);
  const expectedCheckpoint = input.expectedCheckpoint ?? actualCheckpoint;
  const issues = platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointDriftIssues(
    expectedCheckpoint,
    actualCheckpoint
  );
  return {
    status: issues.length ? "partial" : "ready",
    ...(input.expectedCheckpoint ? {
      checkpointId: input.expectedCheckpoint.id,
      checkpointDigest: input.expectedCheckpoint.checkpointDigest
    } : {}),
    expectedCheckpointDigest: expectedCheckpoint.checkpointDigest,
    actualCheckpointDigest: actualCheckpoint.checkpointDigest,
    issueCount: issues.length,
    changedCheckpointCount: issues.length,
    issues
  };
}

export function platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointReconciliationGateFromEntries(input: {
  entries: readonly PlatformStorageKernelDatabaseGovernancePromotionLedgerEntry[];
  expectedCheckpoint?: PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpoint;
}): PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointReconciliationGate {
  const chainAudit = platformStorageKernelDatabaseGovernancePromotionLedgerChainAuditFromEntries(input);
  const checkpointDrift = platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointDriftAuditFromEntries(input);
  const blockers = platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointReconciliationBlockers({
    chainAudit,
    checkpointDrift
  });
  return {
    status: blockers.length ? "partial" : "ready",
    decision: blockers.length ? "block" : "accept",
    chainAuditStatus: chainAudit.status,
    chainAuditIssueCount: chainAudit.issueCount,
    checkpointDriftStatus: checkpointDrift.status,
    checkpointDriftIssueCount: checkpointDrift.issueCount,
    blockerCount: blockers.length,
    blockers
  };
}

function platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointDriftIssues(
  expectedCheckpoint: PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpoint,
  actualCheckpoint: PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpoint
): PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointDriftIssue[] {
  if (expectedCheckpoint.checkpointDigest === actualCheckpoint.checkpointDigest) {
    return [];
  }
  return [{
    issueType: "changed_checkpoint",
    expectedDigest: expectedCheckpoint.checkpointDigest,
    actualDigest: actualCheckpoint.checkpointDigest,
    expectedEntryCount: expectedCheckpoint.entryCount,
    actualEntryCount: actualCheckpoint.entryCount,
    expectedIssueCount: expectedCheckpoint.issueCount,
    actualIssueCount: actualCheckpoint.issueCount,
    expectedHeadChainDigest: expectedCheckpoint.headChainDigest,
    actualHeadChainDigest: actualCheckpoint.headChainDigest
  }];
}

function platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointReconciliationBlockers(input: {
  chainAudit: PlatformStorageKernelDatabaseGovernancePromotionLedgerChainAudit;
  checkpointDrift: PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointDriftAudit;
}): PlatformStorageKernelDatabaseGovernancePromotionLedgerCheckpointReconciliationBlocker[] {
  return [
    ...(input.chainAudit.issueCount > 0 ? [{
      blockerType: "ledger_chain_issue" as const,
      issueCount: input.chainAudit.issueCount
    }] : []),
    ...(input.checkpointDrift.issueCount > 0 ? [{
      blockerType: "checkpoint_drift" as const,
      issueCount: input.checkpointDrift.issueCount
    }] : [])
  ];
}

function platformStorageKernelDatabaseGovernancePromotionLedgerChainIssues(
  entry: PlatformStorageKernelDatabaseGovernancePromotionLedgerEntry,
  previousEntry: PlatformStorageKernelDatabaseGovernancePromotionLedgerEntry | undefined,
  expectedSequence: number
): PlatformStorageKernelDatabaseGovernancePromotionLedgerChainIssue[] {
  const expectedPreviousLedgerDigest = previousEntry?.ledgerDigest;
  const expectedChainDigest = platformStorageKernelDatabaseGovernancePromotionLedgerChainDigest({
    ledgerDigest: entry.ledgerDigest,
    previousLedgerDigest: expectedPreviousLedgerDigest
  });
  return [
    ...(entry.sequence !== expectedSequence ? [{
      issueType: "non_contiguous_sequence" as const,
      entryId: entry.id,
      expectedSequence,
      actualSequence: entry.sequence
    }] : []),
    ...(entry.previousLedgerDigest !== expectedPreviousLedgerDigest ? [{
      issueType: "broken_previous_digest" as const,
      entryId: entry.id,
      expectedPreviousLedgerDigest,
      actualPreviousLedgerDigest: entry.previousLedgerDigest
    }] : []),
    ...(entry.chainDigest !== expectedChainDigest ? [{
      issueType: "broken_chain_digest" as const,
      entryId: entry.id,
      expectedChainDigest,
      actualChainDigest: entry.chainDigest
    }] : [])
  ];
}

function platformStorageKernelDatabaseGovernancePromotionLedgerDigest(input: {
  promotionManifest: PlatformStorageKernelDatabaseGovernancePromotionManifest;
  sequence: number;
}): string {
  return [
    input.sequence,
    input.promotionManifest.promotionDigest,
    input.promotionManifest.decision,
    input.promotionManifest.blockerCount,
    ...input.promotionManifest.blockers.map((blocker) => `${blocker.blockerType}:${blocker.issueCount}`)
  ].join("||");
}

function platformStorageKernelDatabaseGovernancePromotionLedgerChainDigest(input: {
  ledgerDigest: string;
  previousLedgerDigest?: string;
}): string {
  return [
    input.previousLedgerDigest ?? "root",
    input.ledgerDigest
  ].join("||");
}

function platformStorageKernelDatabaseGovernancePromotionLedgerCheckpointDigest(input: {
  chainAudit: PlatformStorageKernelDatabaseGovernancePromotionLedgerChainAudit;
  headEntry?: PlatformStorageKernelDatabaseGovernancePromotionLedgerEntry;
}): string {
  return [
    input.chainAudit.entryCount,
    input.chainAudit.status,
    input.chainAudit.issueCount,
    input.headEntry?.id ?? "none",
    input.headEntry?.chainDigest ?? "root"
  ].join("||");
}
