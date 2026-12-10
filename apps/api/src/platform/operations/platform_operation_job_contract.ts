import { PLATFORM_OPERATION_JOB_STATUSES, type PlatformOperationJobAdmission, type PlatformOperationJobStatus } from "#shared/platform-operations";

const JOB_FIELDS = new Set(["provider", "jobId", "status", "attempt", "createdAt", "updatedAt", "cancellationRequestedAt", "cancellationCompletedAt"]);
const timestamp = (value: unknown): value is string => typeof value === "string"
  && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));

/** Domain output may add declared business fields, but its public job reference is an allowlist. */
export function isPlatformOperationJobAdmission(value: unknown, provider: string): value is PlatformOperationJobAdmission {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const job = (value as Record<string, unknown>).job;
  if (!job || typeof job !== "object" || Array.isArray(job)) return false;
  const record = job as Record<string, unknown>;
  if (Object.keys(record).some((key) => !JOB_FIELDS.has(key)) || record.provider !== provider
    || typeof record.jobId !== "string" || !record.jobId.trim() || record.jobId !== record.jobId.trim()
    || record.jobId.length > 256 || /[\u0000-\u001f\u007f]/u.test(record.jobId)
    || !PLATFORM_OPERATION_JOB_STATUSES.includes(record.status as PlatformOperationJobStatus)
    || !Number.isSafeInteger(record.attempt) || (record.attempt as number) < 0
    || !timestamp(record.createdAt) || !timestamp(record.updatedAt) || Date.parse(record.updatedAt) < Date.parse(record.createdAt)) return false;
  for (const field of ["cancellationRequestedAt", "cancellationCompletedAt"] as const) {
    const date = record[field];
    if (date !== undefined && (!timestamp(date) || Date.parse(date) < Date.parse(record.createdAt) || Date.parse(date) > Date.parse(record.updatedAt))) return false;
  }
  return record.cancellationCompletedAt === undefined || record.status === "canceled"
    && timestamp(record.cancellationRequestedAt) && Date.parse(record.cancellationCompletedAt as string) >= Date.parse(record.cancellationRequestedAt);
}
