import type { PlatformOperationNativeCommand, PlatformOperationNativeCommandReceipt } from "#shared/platform-operations";

/** Only the owning native domain can produce the receipt; callers cannot supply authority in its fields. */
export function isPlatformOperationNativeCommandReceipt(value: unknown, expected: PlatformOperationNativeCommand): value is PlatformOperationNativeCommandReceipt {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const receipt = (value as Record<string, unknown>).command;
  if (!receipt || typeof receipt !== "object" || Array.isArray(receipt)) return false;
  const record = receipt as Record<string, unknown>;
  return Object.keys(record).length === 5 && Object.keys(record).every(key => ["provider", "action", "receiptId", "status", "occurredAt"].includes(key))
    && record.provider === expected.provider && record.action === expected.action && expected.statuses.includes(record.status as string)
    && typeof record.receiptId === "string" && record.receiptId === record.receiptId.trim() && record.receiptId.length > 0 && record.receiptId.length <= 256
    && !/[\u0000-\u001f\u007f]/u.test(record.receiptId)
    && typeof record.occurredAt === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(record.occurredAt)
    && Number.isFinite(Date.parse(record.occurredAt));
}
