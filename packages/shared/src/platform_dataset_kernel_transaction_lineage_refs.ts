import type {
  PlatformDatasetKernelDatasetRef,
  PlatformDatasetKernelLineageContract,
  PlatformDatasetKernelSourceRef
} from "./platform_dataset_kernel_core.js";
import { platformDatasetKernelDuplicateIndexBlockers as duplicateIndexBlockers } from "./platform_dataset_kernel_transaction_proofs.js";
import {
  platformDatasetKernelDatasetOptionalKeyBlockers as datasetOptionalKeyBlockers,
  platformDatasetKernelSourceOptionalKeyBlockers as sourceOptionalKeyBlockers
} from "./platform_dataset_kernel_transaction_relations.js";
import { platformDatasetKernelNonBlankString as nonBlankString } from "./platform_dataset_kernel_transaction_values.js";

export function platformDatasetKernelLineageRefDuplicateBlockers(
  lineage: PlatformDatasetKernelLineageContract
): string[] {
  return platformDatasetKernelLineageRefDuplicateBlockersFor(
    lineage,
    "lineage_upstream_duplicate",
    "lineage_downstream_duplicate"
  );
}

export function platformDatasetKernelLineageRefDuplicateBlockersFor(
  lineage: PlatformDatasetKernelLineageContract,
  upstreamBlocker: string,
  downstreamBlocker: string
): string[] {
  return [
    ...duplicateIndexBlockers(
      platformDatasetKernelLineageUpstreamRefs(lineage).map(lineageSourceIdentity),
      upstreamBlocker
    ),
    ...duplicateIndexBlockers(
      platformDatasetKernelLineageDownstreamRefs(lineage).map(lineageDatasetIdentity),
      downstreamBlocker
    )
  ];
}

export function platformDatasetKernelLineageRefIdentityBlockers(
  lineage: PlatformDatasetKernelLineageContract
): string[] {
  return platformDatasetKernelLineageRefIdentityBlockersFor(lineage, {
    upstreamProvider: "lineage_upstream_provider_missing",
    upstreamSourceId: "lineage_upstream_source_id_missing",
    upstreamSourceSystem: "lineage_upstream_source_system_missing",
    upstreamSourceInstanceId: "lineage_upstream_source_instance_id_invalid",
    upstreamMirrorId: "lineage_upstream_mirror_id_invalid",
    upstreamRunId: "lineage_upstream_run_id_missing",
    downstreamDatasetId: "lineage_downstream_dataset_id_missing",
    downstreamProjectId: "lineage_downstream_project_id_invalid",
    downstreamResourceId: "lineage_downstream_resource_id_invalid",
    downstreamResourceType: "lineage_downstream_resource_type_invalid",
    downstreamObjectTypeId: "lineage_downstream_object_type_id_invalid"
  });
}

export function platformDatasetKernelLineageRefIdentityBlockersFor(
  lineage: PlatformDatasetKernelLineageContract,
  blockers: {
    upstreamProvider: string;
    upstreamSourceId: string;
    upstreamSourceSystem: string;
    upstreamSourceInstanceId: string;
    upstreamMirrorId: string;
    upstreamRunId: string;
    downstreamDatasetId: string;
    downstreamProjectId: string;
    downstreamResourceId: string;
    downstreamResourceType: string;
    downstreamObjectTypeId: string;
  }
): string[] {
  return [
    ...platformDatasetKernelLineageUpstreamRefs(lineage).flatMap((source, index) => [
      ...(nonBlankString(source.provider) ? [] : [`${blockers.upstreamProvider}:${index}`]),
      ...(nonBlankString(source.sourceId) ? [] : [`${blockers.upstreamSourceId}:${index}`]),
      ...(nonBlankString(source.sourceSystem) ? [] : [`${blockers.upstreamSourceSystem}:${index}`]),
      ...sourceOptionalKeyBlockers(
        source,
        `${blockers.upstreamSourceInstanceId}:${index}`,
        `${blockers.upstreamMirrorId}:${index}`
      ),
      ...(nonBlankString(source.runId) ? [] : [`${blockers.upstreamRunId}:${index}`])
    ]),
    ...platformDatasetKernelLineageDownstreamRefs(lineage).flatMap((dataset, index) => [
      ...(nonBlankString(dataset.datasetId) ? [] : [`${blockers.downstreamDatasetId}:${index}`]),
      ...datasetOptionalKeyBlockers(dataset, {
        projectId: `${blockers.downstreamProjectId}:${index}`,
        resourceId: `${blockers.downstreamResourceId}:${index}`,
        resourceType: `${blockers.downstreamResourceType}:${index}`,
        objectTypeId: `${blockers.downstreamObjectTypeId}:${index}`
      })
    ])
  ];
}

export function platformDatasetKernelLineageRefCollectionBlockers(
  lineage: PlatformDatasetKernelLineageContract,
  upstreamBlocker: string,
  downstreamBlocker: string
): string[] {
  return [
    ...(Array.isArray(lineage.upstream) ? [] : [upstreamBlocker]),
    ...(Array.isArray(lineage.downstream) ? [] : [downstreamBlocker])
  ];
}

export function platformDatasetKernelLineageRefCollectionsReady(
  lineage: PlatformDatasetKernelLineageContract
): boolean {
  return Array.isArray(lineage.upstream) && Array.isArray(lineage.downstream);
}

export function platformDatasetKernelLineageUpstreamRefs(
  lineage: PlatformDatasetKernelLineageContract
): PlatformDatasetKernelSourceRef[] {
  return Array.isArray(lineage.upstream) ? lineage.upstream : [];
}

export function platformDatasetKernelLineageDownstreamRefs(
  lineage: PlatformDatasetKernelLineageContract
): PlatformDatasetKernelDatasetRef[] {
  return Array.isArray(lineage.downstream) ? lineage.downstream : [];
}

export function platformDatasetKernelDatasetHasIdentity(dataset: PlatformDatasetKernelDatasetRef): boolean {
  return nonBlankString(dataset.datasetId)
    && (dataset.projectId === undefined || nonBlankString(dataset.projectId))
    && (dataset.resourceId === undefined || nonBlankString(dataset.resourceId))
    && (dataset.resourceType === undefined || nonBlankString(dataset.resourceType))
    && (dataset.objectTypeId === undefined || nonBlankString(dataset.objectTypeId));
}

export function platformDatasetKernelSourceHasIdentity(source: PlatformDatasetKernelSourceRef): boolean {
  return nonBlankString(source.provider)
    && nonBlankString(source.sourceId)
    && nonBlankString(source.sourceSystem)
    && (source.sourceInstanceId === undefined || nonBlankString(source.sourceInstanceId))
    && (source.mirrorId === undefined || nonBlankString(source.mirrorId))
    && nonBlankString(source.runId);
}

export function platformDatasetKernelSourceCoversSource(
  left: PlatformDatasetKernelSourceRef,
  right: PlatformDatasetKernelSourceRef
): boolean {
  return left.provider === right.provider
    && left.sourceId === right.sourceId
    && (!right.sourceSystem || left.sourceSystem === right.sourceSystem)
    && (!right.sourceInstanceId || left.sourceInstanceId === right.sourceInstanceId)
    && (!right.mirrorId || left.mirrorId === right.mirrorId)
    && (!right.runId || left.runId === right.runId);
}

export function platformDatasetKernelLineageIncludesDataset(
  lineage: PlatformDatasetKernelLineageContract,
  dataset: PlatformDatasetKernelDatasetRef
): boolean {
  return platformDatasetKernelLineageDownstreamRefs(lineage).some((downstream) =>
    platformDatasetKernelSameDataset(downstream, dataset)
  );
}

export function platformDatasetKernelSameSource(
  left: PlatformDatasetKernelSourceRef,
  right: PlatformDatasetKernelSourceRef
): boolean {
  return left.provider === right.provider
    && left.sourceId === right.sourceId
    && left.sourceSystem === right.sourceSystem
    && left.sourceInstanceId === right.sourceInstanceId
    && left.mirrorId === right.mirrorId
    && left.runId === right.runId;
}

export function platformDatasetKernelSameDataset(
  left: PlatformDatasetKernelDatasetRef,
  right: PlatformDatasetKernelDatasetRef
): boolean {
  return left.datasetId === right.datasetId
    && left.projectId === right.projectId
    && left.resourceId === right.resourceId
    && left.resourceType === right.resourceType
    && left.objectTypeId === right.objectTypeId;
}

function lineageSourceIdentity(source: PlatformDatasetKernelSourceRef): string {
  return JSON.stringify([
    source.provider,
    source.sourceId,
    source.sourceSystem ?? "",
    source.sourceInstanceId ?? "",
    source.mirrorId ?? "",
    source.runId ?? ""
  ]);
}

function lineageDatasetIdentity(dataset: PlatformDatasetKernelDatasetRef): string {
  return JSON.stringify([
    dataset.datasetId,
    dataset.projectId ?? "",
    dataset.resourceId ?? "",
    dataset.resourceType ?? "",
    dataset.objectTypeId ?? ""
  ]);
}
