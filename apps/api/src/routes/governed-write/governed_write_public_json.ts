import {sendJson} from "../../http/http.js";

/** Native persisted admission proofs are server-only; they never become public Action payloads. */
export function publicGovernedWriteValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(publicGovernedWriteValue);
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const nativeRecord = typeof record.proposalId === "string" && (record.mode === "write_proposed" || typeof record.outboxId === "string");
    return Object.fromEntries(Object.entries(record).filter(([key]) => !nativeRecord || !["pluginRuntimeAuthority","nativeSourceAdmission","evidenceOriginAdmission","actionDefinitionSha256"].includes(key))
      .map(([key, entry]) => [key, publicGovernedWriteValue(entry)]));
  }
  return value;
}
export function sendGovernedWriteJson(response: Parameters<typeof sendJson>[0], value: unknown, status = 200) {
  sendJson(response, publicGovernedWriteValue(value), status);
}
