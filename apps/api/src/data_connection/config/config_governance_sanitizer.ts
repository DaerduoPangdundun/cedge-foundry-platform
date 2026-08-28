import type { DataConnectionGovernanceConfig } from "./config_types.js";
import { REAL_WRITE_ENV_FLAG } from "../../core/runtime/runtime_env.js";

const legacyStorageRoot = ".platform";

function safeText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function safeList(values: unknown): string[] | undefined {
  if (!Array.isArray(values)) return undefined;
  const cleaned = Array.from(new Set(values.map(safeText).filter((value): value is string => Boolean(value))));
  return cleaned.length ? cleaned : undefined;
}

export function sanitizeDataConnectionGovernanceConfig(
  governance: DataConnectionGovernanceConfig | undefined
): DataConnectionGovernanceConfig | undefined {
  if (!governance) return undefined;
  return {
    ...(safeText(governance.credentialStorage) ? { credentialStorage: sanitizeGovernanceText(safeText(governance.credentialStorage) ?? "") } : {}),
    ...(safeText(governance.writebackPolicy) ? { writebackPolicy: sanitizeGovernanceText(safeText(governance.writebackPolicy) ?? "") } : {}),
    ...(safeList(governance.audit) ? { audit: safeList(governance.audit) } : {})
  };
}

function sanitizeGovernanceText(value: string): string {
  return value
    .replaceAll(legacyStorageRoot, "platform storage")
    .replaceAll(REAL_WRITE_ENV_FLAG, "real-write approval flag");
}
