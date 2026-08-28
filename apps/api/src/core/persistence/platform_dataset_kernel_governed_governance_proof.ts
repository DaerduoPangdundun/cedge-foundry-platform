import type {
  PlatformDatasetKernelLineageContract,
  PlatformDatasetKernelSchemaGovernance
} from "#shared/platform-dataset-kernel";
import {
  PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS
} from "#shared/platform-dataset-kernel";
import type {
  PlatformDatasetKernelGovernedActiveViewReadStatus
} from "./platform_dataset_kernel_governed_read_status.js";

export function platformDatasetKernelGovernedGovernanceProofStatus(input: {
  lineage: PlatformDatasetKernelLineageContract | undefined;
  schemaGovernance: PlatformDatasetKernelSchemaGovernance | undefined;
}): Extract<
  PlatformDatasetKernelGovernedActiveViewReadStatus,
  | "missing_schema_governance"
  | "schema_governance_identity_mismatch"
  | "missing_lineage_contract"
  | "lineage_contract_identity_mismatch"
> | undefined {
  if (!input.schemaGovernance) return "missing_schema_governance";
  if (!platformDatasetKernelSchemaGovernanceHasPrimitiveIdentity(input.schemaGovernance)) {
    return "schema_governance_identity_mismatch";
  }
  if (!input.lineage) return "missing_lineage_contract";
  if (!platformDatasetKernelLineageContractHasPrimitiveIdentity(input.lineage)) {
    return "lineage_contract_identity_mismatch";
  }
  return undefined;
}

function platformDatasetKernelSchemaGovernanceHasPrimitiveIdentity(
  schemaGovernance: PlatformDatasetKernelSchemaGovernance
): boolean {
  return schemaGovernance.tableId === PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.schema_governance &&
    Boolean(schemaGovernance.recordId?.trim()) &&
    Boolean(schemaGovernance.schemaDigest?.trim()) &&
    Boolean(schemaGovernance.schemaVersion?.trim()) &&
    Boolean(schemaGovernance.fieldFingerprint?.trim()) &&
    Boolean(schemaGovernance.reviewState?.trim()) &&
    Boolean(schemaGovernance.changeStatus?.trim()) &&
    platformDatasetKernelEvidenceCloses(schemaGovernance.evidence);
}

function platformDatasetKernelLineageContractHasPrimitiveIdentity(
  lineage: PlatformDatasetKernelLineageContract
): boolean {
  return lineage.tableId === PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.lineage_contract &&
    Boolean(lineage.recordId?.trim()) &&
    Array.isArray(lineage.upstream) &&
    Array.isArray(lineage.downstream) &&
    platformDatasetKernelEvidenceCloses(lineage.evidence);
}

function platformDatasetKernelEvidenceCloses(evidence: string[] | undefined): boolean {
  if (!Array.isArray(evidence) || !evidence.length) return false;
  return evidence.every((item) => typeof item === "string" && Boolean(item.trim())) &&
    new Set(evidence).size === evidence.length;
}
