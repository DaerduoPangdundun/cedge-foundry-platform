import type { DataConnectionMirroredDatasetRowEventRecord } from "#shared/data-connection";
import { platformDatasetKernelRowEventFromDataConnectionMirror } from "#shared/platform-dataset-kernel";
import { platformDatasetKernelStreamingProjectionRowEventWriteOperation } from "./platform_dataset_kernel_projection_primitive_writer.js";

type MirrorSchema = Pick<DataConnectionMirroredDatasetRowEventRecord, "schemaVersion" | "schemaDigest" | "provenance">;

/** The deletion belongs to the new publication. Keep prior evidence without duplicating the artifact catalog. */
export function mirrorGenerationDeleteSchema(previous: MirrorSchema & { runId: string }, publication?: MirrorSchema) {
  const { runId, schemaVersion, schemaDigest, provenance } = previous;
  if (!publication) return { schemaVersion, schemaDigest, provenance };
  const { schemaGovernance, ...origin } = previous.provenance;
  return {
    schemaVersion: publication.schemaVersion,
    schemaDigest: publication.schemaDigest,
    provenance: publication.provenance,
    deletedRowSchema: {
      runId,
      schemaVersion,
      schemaDigest,
      provenance: { ...origin, ...(schemaGovernance ? { schemaGovernance: compactGovernance(schemaGovernance) } : {}) }
    }
  };
}

function compactGovernance({ artifacts: _artifacts, ...evidence }: NonNullable<MirrorSchema["provenance"]["schemaGovernance"]>) {
  return evidence;
}

/** Keep source-event conversion and physical primitive encoding at the persistence boundary. */
export function platformDatasetKernelMirrorGenerationRowEventWriteOperation(
  event: DataConnectionMirroredDatasetRowEventRecord,
  context: Parameters<typeof platformDatasetKernelStreamingProjectionRowEventWriteOperation>[1],
  options: Parameters<typeof platformDatasetKernelStreamingProjectionRowEventWriteOperation>[2]
) {
  return platformDatasetKernelStreamingProjectionRowEventWriteOperation(
    platformDatasetKernelRowEventFromDataConnectionMirror(event, undefined, context.transactionId), context, options
  );
}
