import type { MessageKey } from "../i18n";

export const LOCALE_STORAGE_KEY = "platform-foundry-locale";
export const THEME_STORAGE_KEY = "platform-foundry-theme";
export const PRODUCT_RAIL_STORAGE_KEY = "platform-foundry-product-rail";
export const PROJECT_CONTEXT_STORAGE_KEY = "platform-foundry-project-context";
export const PIPELINE_LAYOUT_STORAGE_KEY = "platform-pipeline-builder-layout-v1";
export const SQL_STUDIO_SESSION_STORAGE_KEY = "platform-sql-studio-session-v1";
export const WORKFLOW_LINEAGE_LAYOUT_STORAGE_KEY = "platform-workflow-lineage-layout-v1";
export const WORKSHOP_ACTIVE_DRAFT_STORAGE_KEY = "platform-workshop-active-draft-v1";

export function readStorageItem(key: string): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(key);
}

export function writeStorageItem(key: string, value: string): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(key, value);
}

export const lifecycleSteps: MessageKey[] = [
  "lifecycle.propose",
  "lifecycle.validate",
  "lifecycle.review",
  "lifecycle.dryRun",
  "lifecycle.publish"
];

export const graphPositions = [
  { left: 12, top: 18 },
  { left: 42, top: 10 },
  { left: 72, top: 20 },
  { left: 20, top: 58 },
  { left: 52, top: 48 },
  { left: 78, top: 64 },
  { left: 34, top: 78 },
  { left: 64, top: 82 }
];
