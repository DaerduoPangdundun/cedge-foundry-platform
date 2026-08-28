import type {
  DataConnectionMaterializationTarget,
  DataConnectionMaterializationTransaction,
  DataConnectionRegistryResponse,
  DataConnectionSync,
  DataConnectionSyncRunRecord
} from "#shared/data-connection";
import { dataConnectionMirrorOutputResourceId } from "./materialization_identity.js";

function cloneTarget(target: DataConnectionMaterializationTarget): DataConnectionMaterializationTarget {
  return { ...target };
}

export function dataConnectionSyncMaterializationTarget(
  registry: Pick<DataConnectionRegistryResponse, "sources" | "sourceTypes">,
  sync: DataConnectionSync
): DataConnectionMaterializationTarget {
  if (sync.materializationTarget) return cloneTarget(sync.materializationTarget);
  const source = registry.sources.find((candidate) => candidate.id === sync.sourceId);
  const sourceType = registry.sourceTypes?.find((candidate) => candidate.id === source?.kind);
  const executableContract = sourceType?.capabilityContracts?.find((contract) =>
    (contract.kind === "batch_sync" || contract.kind === "cdc_sync")
    && contract.availability !== "planned"
    && contract.targetKinds.includes("mirror_dataset")
  );
  return {
    kind: executableContract ? "mirror_dataset" : "connector_snapshot",
    displayName: sync.target
  };
}

export function materializeDataConnectionRegistrySyncs(
  registry: Pick<DataConnectionRegistryResponse, "sources" | "sourceTypes">,
  syncs: DataConnectionSync[]
): DataConnectionSync[] {
  return syncs.map((sync) => ({
    ...sync,
    materializationTarget: dataConnectionSyncMaterializationTarget(registry, sync)
  }));
}

export function dataConnectionRunWithMaterialization(
  registry: Pick<DataConnectionRegistryResponse, "syncs">,
  run: DataConnectionSyncRunRecord,
  timestamp = run.finishedAt
): DataConnectionSyncRunRecord {
  const sync = registry.syncs.find((candidate) => candidate.id === run.syncId);
  const declaredTarget = cloneTarget(
    run.materializationTarget
      ?? sync?.materializationTarget
      ?? { kind: "connector_snapshot", displayName: run.target }
  );
  const targets = dataConnectionRunMaterializationTargets(run, declaredTarget);
  const target = targets[0] ?? declaredTarget;
  const transactionId = `data-connection:materialization:${run.runId}`;
  const versionId = `data-connection:dataset-version:${run.runId}`;
  const stagingExpiresAt = new Date(Date.parse(timestamp) + 24 * 60 * 60 * 1000).toISOString();
  let materialization: DataConnectionMaterializationTransaction;
  if (run.dryRun) {
    materialization = {
      transactionId,
      versionId,
      phase: "dry_run",
      target,
      targets,
      diagnostics: [...run.blockers]
    };
  } else if (run.status === "completed") {
    materialization = {
      transactionId,
      versionId,
      phase: "committed",
      target,
      targets,
      stagingExpiresAt,
      stagedAt: timestamp,
      validatedAt: timestamp,
      committedAt: timestamp,
      diagnostics: []
    };
  } else if (run.status === "blocked") {
    materialization = {
      transactionId,
      versionId,
      phase: "aborted",
      target,
      targets,
      abortedAt: timestamp,
      diagnostics: [...run.blockers]
    };
  } else {
    materialization = {
      transactionId,
      versionId,
      phase: "not_started",
      target,
      targets,
      diagnostics: [...run.blockers]
    };
  }
  return {
    ...run,
    materializationTarget: target,
    materializationTargets: targets,
    materialization
  };
}

function dataConnectionRunMaterializationTargets(
  run: DataConnectionSyncRunRecord,
  declaredTarget: DataConnectionMaterializationTarget
): DataConnectionMaterializationTarget[] {
  if (
    !run.projectId
    || (declaredTarget.kind !== "mirror_dataset" && declaredTarget.kind !== "dataset")
  ) {
    return [cloneTarget(declaredTarget)];
  }
  const artifacts = run.artifacts ?? [];
  const objectTypeIds = Array.from(new Set(
    artifacts.map((artifact) => artifact.entityRef?.trim() || "unscoped")
  ));
  const outputObjectTypeIds = objectTypeIds.length > 1 ? objectTypeIds : [undefined];
  return outputObjectTypeIds.map((outputObjectTypeId) => {
    const resourceId = dataConnectionMirrorOutputResourceId(
      run,
      outputObjectTypeId === "unscoped" ? undefined : outputObjectTypeId
    );
    if (!resourceId) return cloneTarget(declaredTarget);
    return {
      kind: "dataset",
      projectId: run.projectId,
      resourceId,
      displayName: outputObjectTypeId && outputObjectTypeId !== "unscoped"
        ? `${run.target} - ${outputObjectTypeId}`
        : run.target,
      path: `project-dataset://${run.projectId}/${resourceId}`
    };
  });
}
