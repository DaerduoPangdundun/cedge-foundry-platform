import { envValue } from "../../../core/runtime/runtime_env.js";

export function objectIndexRebuildPreflightMemberLimit(): number {
  const parsed = Number(envValue("PLATFORM_OBJECT_INDEX_REBUILD_PREFLIGHT_MEMBER_LIMIT"));
  if (!Number.isFinite(parsed)) return 5_000;
  return Math.max(100, Math.min(Math.floor(parsed), 50_000));
}
