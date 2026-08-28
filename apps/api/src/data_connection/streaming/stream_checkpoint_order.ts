import type { DataConnectionContinuousCheckpointKind } from "#shared/data-connection";

export function compareDataConnectionSourceCheckpoints(
  kind: DataConnectionContinuousCheckpointKind,
  left: string,
  right: string
): -1 | 0 | 1 {
  const leftPosition = checkpointPosition(kind, left);
  const rightPosition = checkpointPosition(kind, right);
  if (Array.isArray(leftPosition) && Array.isArray(rightPosition)) {
    for (let index = 0; index < Math.max(leftPosition.length, rightPosition.length); index += 1) {
      const comparison = compareBigInt(leftPosition[index] ?? 0n, rightPosition[index] ?? 0n);
      if (comparison !== 0) return comparison;
    }
    return 0;
  }
  if (typeof leftPosition === "bigint" && typeof rightPosition === "bigint") {
    return compareBigInt(leftPosition, rightPosition);
  }
  throw new Error(`checkpoint kind ${kind} does not publish a comparable durable source position`);
}

function checkpointPosition(
  kind: DataConnectionContinuousCheckpointKind,
  value: string
): bigint | bigint[] {
  const checkpoint = value.trim();
  if (!checkpoint) throw new Error(`${kind} checkpoint is empty`);
  switch (kind) {
    case "postgres_lsn": {
      const match = /^([0-9a-f]+)\/([0-9a-f]+)$/iu.exec(checkpoint);
      if (!match) throw new Error(`invalid PostgreSQL LSN checkpoint: ${checkpoint}`);
      return (BigInt(`0x${match[1]}`) << 32n) + BigInt(`0x${match[2]}`);
    }
    case "redis_stream_id": {
      const match = /^(\d+)-(\d+)$/u.exec(checkpoint);
      if (!match) throw new Error(`invalid Redis Stream checkpoint: ${checkpoint}`);
      return [BigInt(match[1]!), BigInt(match[2]!)];
    }
    case "kafka_offset":
    case "kinesis_sequence":
    case "edge_sequence":
      if (!/^\d+$/u.test(checkpoint)) throw new Error(`invalid ${kind} checkpoint: ${checkpoint}`);
      return BigInt(checkpoint);
    case "pubsub_ack_id":
      throw new Error("Pub/Sub acknowledgement ids are opaque and cannot be used as monotonic durable checkpoints");
  }
}

function compareBigInt(left: bigint, right: bigint): -1 | 0 | 1 {
  return left < right ? -1 : left > right ? 1 : 0;
}
