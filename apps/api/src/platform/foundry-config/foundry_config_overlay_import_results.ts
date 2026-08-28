import type {
  FoundryConfigDraftRecord,
  FoundryConfigOntologyOverlayApprovalRecord,
  FoundryConfigOntologyOverlayArtifactEvaluation,
  FoundryConfigOntologyOverlayImportResult,
  FoundryConfigOntologyOverlayImportSuccessResult
} from "./foundry_config_types.js";
import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelProjectionPublishReceipt,
  PlatformDatasetKernelTransactionProjectionReadModel
} from "#shared/platform-dataset-kernel";

interface FoundryConfigOntologyOverlayImportResultBase {
  artifact?: FoundryConfigOntologyOverlayArtifactEvaluation;
  importedAt: string;
  importedBy: string;
  warnings: string[];
}

export function foundryConfigOntologyOverlayImportValidationFailure({
  artifact,
  errors,
  importedAt,
  importedBy,
  skipped,
  warnings
}: FoundryConfigOntologyOverlayImportResultBase & {
  errors: string[];
  skipped: number;
}): FoundryConfigOntologyOverlayImportResult {
  return {
    ok: false,
    kind: "foundry_config_ontology_overlay_import",
    importedAt,
    importedBy,
    imported: 0,
    skipped,
    artifact,
    errors,
    warnings
  };
}

export function foundryConfigOntologyOverlayImportApprovalFailure({
  approval,
  artifact,
  errors,
  importedAt,
  importedBy,
  skipped,
  warnings
}: FoundryConfigOntologyOverlayImportResultBase & {
  approval?: FoundryConfigOntologyOverlayApprovalRecord;
  errors: string[];
  skipped: number;
}): FoundryConfigOntologyOverlayImportResult {
  return {
    ok: false,
    kind: "foundry_config_ontology_overlay_import",
    importedAt,
    importedBy,
    imported: 0,
    skipped,
    artifact,
    ...(approval ? { approval } : {}),
    errors,
    warnings
  };
}

export function foundryConfigOntologyOverlayImportSkipped({
  approval,
  artifact,
  activeView,
  importedAt,
  importedBy,
  publishReceipt,
  skipped,
  writeProjection,
  warnings
}: FoundryConfigOntologyOverlayImportResultBase & {
  approval?: FoundryConfigOntologyOverlayApprovalRecord;
  activeView: PlatformDatasetKernelActiveView;
  publishReceipt: PlatformDatasetKernelProjectionPublishReceipt;
  skipped: number;
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel;
}): FoundryConfigOntologyOverlayImportSuccessResult {
  return {
    ok: true,
    kind: "foundry_config_ontology_overlay_import",
    importedAt,
    importedBy,
    imported: 0,
    skipped,
    artifact,
    ...(approval ? { approval } : {}),
    writeProjection,
    publishReceipt,
    activeView,
    errors: [],
    warnings
  };
}

export function foundryConfigOntologyOverlayImportSuccess({
  approval,
  artifact,
  activeView,
  imported,
  importedAt,
  importedBy,
  latest,
  publishReceipt,
  skipped,
  writeProjection,
  warnings
}: FoundryConfigOntologyOverlayImportResultBase & {
  approval?: FoundryConfigOntologyOverlayApprovalRecord;
  activeView: PlatformDatasetKernelActiveView;
  imported: number;
  latest?: FoundryConfigDraftRecord;
  publishReceipt: PlatformDatasetKernelProjectionPublishReceipt;
  skipped: number;
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel;
}): FoundryConfigOntologyOverlayImportSuccessResult {
  return {
    ok: true,
    kind: "foundry_config_ontology_overlay_import",
    importedAt,
    importedBy,
    imported,
    skipped,
    artifact,
    ...(approval ? { approval } : {}),
    writeProjection,
    publishReceipt,
    activeView,
    errors: [],
    warnings,
    ...latestPublishedFields(latest)
  };
}

function latestPublishedFields(latest?: FoundryConfigDraftRecord): Pick<
  FoundryConfigOntologyOverlayImportResult,
  "latestPublishedAt" | "latestPublishedVersion"
> {
  return {
    ...(latest?.publishedAt ? { latestPublishedAt: latest.publishedAt } : {}),
    ...(latest?.publishedVersion ? { latestPublishedVersion: latest.publishedVersion } : {})
  };
}
