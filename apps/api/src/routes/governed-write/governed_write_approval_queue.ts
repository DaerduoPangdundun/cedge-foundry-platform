import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";

const GOVERNED_APPROVAL_AUTHORITY_CONCURRENCY = 8;

export function mapGovernedApprovalQueue<T, R>(
  proposals: readonly T[],
  resolve: (proposal: T, index: number) => Promise<R>
): Promise<R[]> {
  return mapWithConcurrency(
    proposals,
    GOVERNED_APPROVAL_AUTHORITY_CONCURRENCY,
    resolve
  );
}
