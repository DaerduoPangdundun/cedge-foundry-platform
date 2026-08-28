import type {
  DataConnectionConnectorSyncPlan,
  DataConnectionSourceMirrorMode,
  DataConnectionSync,
  DataConnectionSyncRunRequest,
  DataConnectionSyncTransactionType
} from "#shared/data-connection";

const DATA_CONNECTION_SYNC_TRANSACTION_TYPES = new Set<DataConnectionSyncTransactionType>([
  "snapshot",
  "append",
  "update"
]);

export function normalizeDataConnectionSyncTransactionType(
  value: unknown
): DataConnectionSyncTransactionType | undefined {
  const normalized = String(value ?? "").trim().toLowerCase();
  return DATA_CONNECTION_SYNC_TRANSACTION_TYPES.has(normalized as DataConnectionSyncTransactionType)
    ? normalized as DataConnectionSyncTransactionType
    : undefined;
}

export function dataConnectionSyncTransactionType({
  plan,
  request,
  sync
}: {
  plan?: Pick<DataConnectionConnectorSyncPlan, "transactionType"> | null;
  request?: Pick<DataConnectionSyncRunRequest, "transactionType"> | null;
  sync?: Pick<DataConnectionSync, "transactionType"> | null;
}): DataConnectionSyncTransactionType {
  return normalizeDataConnectionSyncTransactionType(plan?.transactionType)
    ?? normalizeDataConnectionSyncTransactionType(request?.transactionType)
    ?? normalizeDataConnectionSyncTransactionType(sync?.transactionType)
    ?? "snapshot";
}

export function dataConnectionSourceMirrorModeForTransactionType(
  transactionType: DataConnectionSyncTransactionType
): DataConnectionSourceMirrorMode {
  return transactionType;
}
