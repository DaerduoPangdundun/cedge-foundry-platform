import { createHash } from "node:crypto";
import type { ActionPreflightTrainingContractDefinition } from "#shared/actions";
import type { PlatformObjectRecord } from "#shared/objects";

type TrainingPartitionContract = Pick<
  ActionPreflightTrainingContractDefinition,
  "allowedLabelValues" | "evidenceSnapshotPropertyId" | "labelPropertyId" | "sourceObjectIdPropertyId"
>;

type DerivedDatasetBinding = NonNullable<
  NonNullable<ActionPreflightTrainingContractDefinition["approvedLabelDataset"]>["derivedDatasets"]
>;

type TrainingPartitionBinding = Pick<
  DerivedDatasetBinding,
  "evaluationPercent" | "featurePropertyIds" | "minimumRecordsPerLabelPerPartition" | "partitionSalt"
>;

export interface ActionTrainingLabelPartitions {
  training: PlatformObjectRecord[];
  evaluation: PlatformObjectRecord[];
  blockers: string[];
}

export function partitionActionTrainingLabels(
  records: readonly PlatformObjectRecord[],
  contract: TrainingPartitionContract,
  binding: TrainingPartitionBinding
): ActionTrainingLabelPartitions {
  const bySource = new Map<string, PlatformObjectRecord[]>();
  for (const record of records) {
    const sourceObjectId = String(record.properties[contract.sourceObjectIdPropertyId] ?? "");
    const sourceRecords = bySource.get(sourceObjectId);
    if (sourceRecords) sourceRecords.push(record);
    else bySource.set(sourceObjectId, [record]);
  }

  const blockers: string[] = [];
  const accepted: PlatformObjectRecord[] = [];
  for (const [sourceObjectId, sourceRecords] of bySource) {
    let latest = sourceRecords[0]!;
    const labelValues = new Set<string>();
    for (const record of sourceRecords) {
      labelValues.add(String(record.properties[contract.labelPropertyId] ?? ""));
      if (compareNewestFirst(record, latest) < 0) latest = record;
    }
    if (labelValues.size !== 1) {
      blockers.push(`label_conflict:${sourceObjectId}`);
      continue;
    }
    accepted.push(latest);
  }

  const byLabel = new Map<string, PlatformObjectRecord[]>();
  for (const record of accepted) {
    const label = String(record.properties[contract.labelPropertyId] ?? "");
    const bucket = byLabel.get(label);
    if (bucket) bucket.push(record);
    else byLabel.set(label, [record]);
  }

  const training: PlatformObjectRecord[] = [];
  const evaluation: PlatformObjectRecord[] = [];
  const minimum = binding.minimumRecordsPerLabelPerPartition;
  for (const label of [...contract.allowedLabelValues].sort()) {
    const ranked = (byLabel.get(label) ?? [])
      .map((record) => ({
        record,
        partitionKey: partitionKey(binding.partitionSalt, sourceObjectId(record, contract))
      }))
      .sort((left, right) =>
        left.partitionKey.localeCompare(right.partitionKey)
        || left.record.objectId.localeCompare(right.record.objectId)
      );
    if (ranked.length < minimum * 2) {
      blockers.push(`partition_coverage:${label}:${ranked.length}/${minimum * 2}`);
      continue;
    }
    const desiredEvaluation = Math.round(ranked.length * binding.evaluationPercent / 100);
    const evaluationCount = Math.max(minimum, Math.min(ranked.length - minimum, desiredEvaluation));
    evaluation.push(...ranked.slice(0, evaluationCount).map(({ record }) => record));
    training.push(...ranked.slice(evaluationCount).map(({ record }) => record));
  }

  for (const record of accepted) {
    const snapshot = record.properties[contract.evidenceSnapshotPropertyId] as
      | { properties?: Record<string, unknown> }
      | undefined;
    const sourceId = sourceObjectId(record, contract);
    for (const propertyId of binding.featurePropertyIds) {
      if (!snapshot?.properties || snapshot.properties[propertyId] === undefined || snapshot.properties[propertyId] === null) {
        blockers.push(`feature_snapshot:${sourceId}:${propertyId}`);
      }
    }
  }

  return { training, evaluation, blockers };
}

function compareNewestFirst(left: PlatformObjectRecord, right: PlatformObjectRecord): number {
  return (right.updatedAt ?? "").localeCompare(left.updatedAt ?? "")
    || right.objectId.localeCompare(left.objectId);
}

function sourceObjectId(record: PlatformObjectRecord, contract: TrainingPartitionContract): string {
  return String(record.properties[contract.sourceObjectIdPropertyId] ?? record.objectId);
}

function partitionKey(salt: string, sourceId: string): string {
  return createHash("sha256").update(`${salt}\0${sourceId}`).digest("hex");
}
