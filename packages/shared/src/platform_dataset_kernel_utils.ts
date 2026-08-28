import type {
  PlatformDatasetKernelDatasetRef,
  PlatformDatasetKernelSourceRef
} from "./platform_dataset_kernel_core.js";

export function uniqueSourceRefs(refs: Iterable<PlatformDatasetKernelSourceRef>): PlatformDatasetKernelSourceRef[] {
  const uniqueRefs = new Map<string, PlatformDatasetKernelSourceRef>();
  for (const ref of refs) {
    uniqueRefs.set([
      ref.provider,
      ref.sourceId,
      ref.sourceInstanceId ?? "",
      ref.mirrorId ?? "",
      ref.runId ?? ""
    ].join(":"), ref);
  }
  return Array.from(uniqueRefs.values());
}

export function uniqueDatasetRefs(refs: Iterable<PlatformDatasetKernelDatasetRef>): PlatformDatasetKernelDatasetRef[] {
  const uniqueRefs = new Map<string, PlatformDatasetKernelDatasetRef>();
  for (const ref of refs) {
    uniqueRefs.set([
      ref.datasetId,
      ref.projectId ?? "",
      ref.resourceId ?? "",
      ref.resourceType ?? "",
      ref.objectTypeId ?? ""
    ].join(":"), ref);
  }
  return Array.from(uniqueRefs.values());
}

export function uniqueStrings(values: Iterable<string>): string[] {
  return Array.from(new Set(values));
}
