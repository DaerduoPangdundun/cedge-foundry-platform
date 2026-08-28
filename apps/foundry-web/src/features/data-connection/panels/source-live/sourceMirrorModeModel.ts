import type { DataConnectionSyncTransactionType } from "#shared/data-connection";
import type { I18nApi } from "../../../../i18n";

export function sourceMirrorModeText(i18n: I18nApi, mode: string): string {
  if (mode === "incremental") return `${i18n.t("dataConnection.incrementalUpsert")} (APPEND)`;
  if (mode === "append") return `${i18n.t("dataConnection.syncFlow.append")} (APPEND)`;
  if (mode === "snapshot") return `${i18n.t("dataConnection.syncFlow.snapshot")} (SNAPSHOT)`;
  if (mode === "update") return `${i18n.t("dataConnection.syncFlow.update")} (UPDATE)`;
  if (mode === "cdc") return "CDC";
  return mode;
}

export function connectorTransactionTypeText(
  i18n: I18nApi,
  sourceKind: string,
  transactionType?: DataConnectionSyncTransactionType
): string {
  if (!transactionType) return i18n.t("common.notReported");
  if (transactionType !== "append") return sourceMirrorModeText(i18n, transactionType);
  const normalizedKind = sourceKind.trim().toLowerCase();
  if (normalizedKind.includes("postgres")) return "CDC (APPEND)";
  if (normalizedKind.includes("windchill")) return sourceMirrorModeText(i18n, "incremental");
  return sourceMirrorModeText(i18n, transactionType);
}

export function sourceMirrorModesText(i18n: I18nApi, modes: string[]): string {
  return modes.map((mode) => sourceMirrorModeText(i18n, mode)).join(", ");
}
