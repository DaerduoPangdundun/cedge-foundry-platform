import type { SqlStudioColumn, SqlStudioValue } from "#shared/sql-studio";

export type SqlDistributionWindowName =
  | "percent_rank"
  | "cume_dist"
  | "ntile";

export interface SqlDistributionWindowInput {
  name: SqlDistributionWindowName;
  position: number;
  peerStarts: number[];
  partitionSize: number;
  buckets: number;
}

export function sqlDistributionWindowValue(
  input: SqlDistributionWindowInput
): SqlStudioValue {
  if (input.name === "percent_rank") {
    if (input.partitionSize <= 1) return 0;
    const rank = (input.peerStarts[input.position] ?? input.position) + 1;
    return (rank - 1) / (input.partitionSize - 1);
  }
  if (input.name === "cume_dist") {
    return (lastPeerPosition(input.peerStarts, input.position) + 1) / input.partitionSize;
  }
  return ntileBucket(input.position, input.partitionSize, input.buckets);
}

export function sqlDistributionWindowOutputType(
  name: SqlDistributionWindowName
): SqlStudioColumn["type"] {
  return name === "ntile" ? "long" : "double";
}

function ntileBucket(position: number, partitionSize: number, buckets: number): number {
  const smallerBucketSize = Math.floor(partitionSize / buckets);
  const largerBucketCount = partitionSize % buckets;
  const largerBucketSize = smallerBucketSize + 1;
  const largerRows = largerBucketCount * largerBucketSize;
  if (position < largerRows) return Math.floor(position / largerBucketSize) + 1;
  return largerBucketCount
    + Math.floor((position - largerRows) / smallerBucketSize)
    + 1;
}

function lastPeerPosition(peerStarts: number[], position: number): number {
  const start = peerStarts[position] ?? position;
  let end = position;
  while (end + 1 < peerStarts.length && peerStarts[end + 1] === start) end += 1;
  return end;
}
