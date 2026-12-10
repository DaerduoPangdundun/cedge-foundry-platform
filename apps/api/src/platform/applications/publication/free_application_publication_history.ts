/** Publication history is a small receipt list, never another source/bridge snapshot. */
export const FREE_APPLICATION_PUBLICATION_HISTORY_LIMIT = 6;
export const FREE_APPLICATION_PUBLICATION_HISTORY_MAX_BYTES = 8 * 1024;
const HISTORY_SCAN_LIMIT = 64;

export interface FreeApplicationPublicationReceipt {
  schemaVersion: 1;
  version: number;
  sourceTransactionId: string;
  artifact: { fileId: string; transactionId: string; sha256: string };
  publishedAt?: string;
  publishedBy?: string;
}

function reference(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 200
    && value.trim() === value && !/[\u0000-\u001f\u007f]/u.test(value)
    && Buffer.byteLength(value, "utf8") <= 512;
}

/** Accepts old complete publications and already compacted receipts, without copying extra keys. */
export function freeApplicationPublicationReceipt(value: unknown): FreeApplicationPublicationReceipt | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.schemaVersion !== 1 || !Number.isSafeInteger(record.version) || Number(record.version) < 1
    || !reference(record.sourceTransactionId) || !record.artifact || typeof record.artifact !== "object" || Array.isArray(record.artifact)) return null;
  const artifact = record.artifact as Record<string, unknown>;
  if (!reference(artifact.fileId) || !reference(artifact.transactionId)
    || typeof artifact.sha256 !== "string" || !/^[a-f0-9]{64}$/u.test(artifact.sha256)) return null;
  const publishedAt = typeof record.publishedAt === "string" && record.publishedAt.length <= 40
    && Number.isFinite(Date.parse(record.publishedAt)) ? record.publishedAt : undefined;
  const publishedBy = reference(record.publishedBy) ? record.publishedBy : undefined;
  return {
    schemaVersion: 1, version: Number(record.version), sourceTransactionId: record.sourceTransactionId,
    artifact: { fileId: artifact.fileId, transactionId: artifact.transactionId, sha256: artifact.sha256 },
    ...(publishedAt ? { publishedAt } : {}), ...(publishedBy ? { publishedBy } : {})
  };
}

/** Keeps the latest six versions in chronological order and enforces a separate serialized byte ceiling. */
export function boundedFreeApplicationPublicationHistory(history: unknown, previous: unknown): FreeApplicationPublicationReceipt[] {
  const receipts = new Map<number, FreeApplicationPublicationReceipt>();
  if (Array.isArray(history)) {
    // Legacy histories can be arbitrarily large. Do not iterate or serialize the complete old array.
    for (let index = Math.max(0, history.length - HISTORY_SCAN_LIMIT); index < history.length; index++) {
      const receipt = freeApplicationPublicationReceipt(history[index]);
      if (receipt) receipts.set(receipt.version, receipt);
    }
  }
  const last = freeApplicationPublicationReceipt(previous);
  if (last) receipts.set(last.version, last);
  const bounded = [...receipts.values()].sort((left, right) => left.version - right.version).slice(-FREE_APPLICATION_PUBLICATION_HISTORY_LIMIT);
  while (bounded.length && Buffer.byteLength(JSON.stringify(bounded), "utf8") > FREE_APPLICATION_PUBLICATION_HISTORY_MAX_BYTES) bounded.shift();
  return bounded;
}
