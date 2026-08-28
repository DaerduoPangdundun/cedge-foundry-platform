export const REQUIRED_STORAGE_READINESS_QUICK_CHECK_IDS = Object.freeze([
  "source-mirror-external-preflight",
  "source-mirror-replay-server",
  "incremental-persistence-semantics",
  "object-store-real-bucket-preflight",
  "materialization-scheduler-server"
]);

export function requiredQuickCheckArgs(flagName = "--require-child-quick-check") {
  return REQUIRED_STORAGE_READINESS_QUICK_CHECK_IDS.flatMap((id) => [flagName, id]);
}
