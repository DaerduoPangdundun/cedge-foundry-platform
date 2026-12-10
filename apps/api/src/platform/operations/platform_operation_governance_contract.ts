import type { PlatformOperationDefinition, PlatformOperationGovernanceReceipt } from "#shared/platform-operations";
import { PLATFORM_OPERATION_GOVERNANCE_STATUSES } from "#shared/platform-operations";

export function isPlatformOperationGovernanceReceipt(value: unknown, expected: NonNullable<PlatformOperationDefinition["governance"]>): value is PlatformOperationGovernanceReceipt {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const receipt = (value as Record<string, unknown>).governance;
  if (!receipt || typeof receipt !== "object" || Array.isArray(receipt)) return false;
  const record = receipt as Record<string, unknown>;
  return Object.keys(record).length === 5 && Object.keys(record).every(key => ["provider", "action", "receiptId", "status", "occurredAt"].includes(key))
    && record.provider === expected.provider && record.action === expected.action
    && (PLATFORM_OPERATION_GOVERNANCE_STATUSES[expected.action] as readonly unknown[]).includes(record.status)
    && typeof record.receiptId === "string" && record.receiptId.trim() === record.receiptId && record.receiptId.length > 0
    && record.receiptId.length <= 256 && !/[\u0000-\u001f\u007f]/u.test(record.receiptId)
    && typeof record.occurredAt === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(record.occurredAt)
    && Number.isFinite(Date.parse(record.occurredAt));
}
