import {
  platformMirrorKernelPrimitiveRecordId,
  PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_IDS,
  PLATFORM_MIRROR_KERNEL_VERSION
} from "./platform_mirror_kernel_core.js";
import type {
  PlatformMirrorKernelGovernanceSnapshot,
  PlatformMirrorKernelProvider
} from "./platform_mirror_kernel_core.js";
import {
  platformMirrorKernelProviderAdapterManifests
} from "./platform_mirror_kernel_registry.js";

type PlatformMirrorKernelGovernanceSnapshotInput =
  Omit<PlatformMirrorKernelGovernanceSnapshot, "adapters" | "kernelVersion" | "primitiveTableIds" | "provider" | "tableId">;

export function platformMirrorKernelGovernanceSnapshotFromProvider(
  provider: PlatformMirrorKernelProvider,
  snapshot: PlatformMirrorKernelGovernanceSnapshotInput
): PlatformMirrorKernelGovernanceSnapshot {
  return {
    kernelVersion: PLATFORM_MIRROR_KERNEL_VERSION,
    tableId: PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_IDS.governance_snapshot,
    recordId: platformMirrorKernelPrimitiveRecordId("governance_snapshot", {
      provider,
      generatedAt: snapshot.generatedAt
    }),
    primitiveTableIds: [
      PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_IDS.source_mirror,
      PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_IDS.checkpoint,
      PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_IDS.schema_governance,
      PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_IDS.governance_snapshot
    ],
    provider,
    adapters: platformMirrorKernelProviderAdapterManifests([provider]),
    ...snapshot,
    mirrors: {
      ...snapshot.mirrors,
      tableId: PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_IDS.source_mirror,
      recordId: platformMirrorKernelPrimitiveRecordId("source_mirror", {
        provider,
        generatedAt: snapshot.generatedAt
      })
    },
    checkpoints: {
      ...snapshot.checkpoints,
      tableId: PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_IDS.checkpoint,
      recordId: platformMirrorKernelPrimitiveRecordId("checkpoint", {
        provider,
        generatedAt: snapshot.generatedAt
      })
    },
    schemaGovernance: {
      ...snapshot.schemaGovernance,
      tableId: PLATFORM_MIRROR_KERNEL_PRIMITIVE_TABLE_IDS.schema_governance,
      recordId: platformMirrorKernelPrimitiveRecordId("schema_governance", {
        provider,
        generatedAt: snapshot.generatedAt
      })
    }
  };
}
