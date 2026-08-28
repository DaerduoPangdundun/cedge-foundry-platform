import type { I18nApi } from "../../../i18n/core";

export function historyItemLabel(label: string, i18n: I18nApi): string {
  if (label === "Query executed") return i18n.t("sqlStudio.history.queryExecuted");
  if (label === "Object query executed") return i18n.t("sqlStudio.history.queryExecuted");
  if (label === "Snapshot created") return i18n.t("sqlStudio.history.snapshotCreated");
  if (label === "Transaction committed") return i18n.t("sqlStudio.history.transactionCommitted");
  if (label === "Branch created") return i18n.t("sqlStudio.history.branchCreated");
  if (label === "Branch replaced") return i18n.t("sqlStudio.history.branchReplaced");
  if (label === "Branch unchanged") return i18n.t("sqlStudio.history.branchUnchanged");
  if (label === "Branch dropped") return i18n.t("sqlStudio.history.branchDropped");
  if (label === "Tag created") return i18n.t("sqlStudio.history.tagCreated");
  if (label === "Tag replaced") return i18n.t("sqlStudio.history.tagReplaced");
  if (label === "Tag unchanged") return i18n.t("sqlStudio.history.tagUnchanged");
  if (label === "Tag dropped") return i18n.t("sqlStudio.history.tagDropped");
  if (label === "Query failed") return i18n.t("sqlStudio.history.queryFailed");
  return label;
}

export function historySqlPreview(sql: string | undefined): string {
  return sql?.replace(/\s+/g, " ").trim() ?? "";
}
