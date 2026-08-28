import type { MessageKey } from "../../../i18n/core";

export type EnterpriseSearchFilter = "apps" | "objects" | "datasets" | "files" | "more";

export const ENTERPRISE_SEARCH_FILTERS: Array<{ id: EnterpriseSearchFilter; label: string; labelKey: MessageKey }> = [
  { id: "apps", label: "Apps", labelKey: "aipControl.longTurnMemory.enterpriseSearchFilter.apps" },
  { id: "objects", label: "Objects", labelKey: "aipControl.longTurnMemory.enterpriseSearchFilter.objects" },
  { id: "datasets", label: "Datasets", labelKey: "aipControl.longTurnMemory.enterpriseSearchFilter.datasets" },
  { id: "files", label: "Files", labelKey: "aipControl.longTurnMemory.enterpriseSearchFilter.files" },
  { id: "more", label: "More", labelKey: "aipControl.longTurnMemory.enterpriseSearchFilter.more" }
];

export const ENTERPRISE_RECENT_SEARCHES = [
  "aip agent studio",
  "agent memory",
  "coffee orders",
  "aip analyst",
  "production",
  "people",
  "demo",
  "aip logic",
  "analysis"
] as const;
