import { Intent } from "@blueprintjs/core";
import type { I18nApi } from "../i18n";
import type { ToolboxResponse } from "./types";

export function statusIntent(status?: string | boolean): Intent {
  if (status === true) return Intent.SUCCESS;
  if (status === false) return Intent.WARNING;
  if (!status) return Intent.NONE;
  const normalized = String(status).toLowerCase();
  if (["ready", "implemented", "available", "ok", "success", "succeeded", "complete", "green", "validated", "published", "passing", "passed"].includes(normalized)) {
    return Intent.SUCCESS;
  }
  if (["blocked", "missing", "error", "failed", "failing", "red", "rejected"].includes(normalized)) {
    return Intent.DANGER;
  }
  if (["loading", "running", "queued", "partial", "planned", "draft", "yellow", "warning", "in_review"].includes(normalized)) {
    return Intent.WARNING;
  }
  return Intent.PRIMARY;
}

export function boolText(value: boolean | undefined, i18n: I18nApi): string {
  return i18n.bool(value);
}

export function count(value: unknown[] | undefined): number {
  return value?.length ?? 0;
}

export function firstDefined<T>(...values: Array<T | undefined>): T | undefined {
  return values.find((value) => value !== undefined);
}

export function matchesQuery(query: string, ...values: unknown[]): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;
  return values.some((value) => {
    if (value === undefined || value === null) return false;
    return JSON.stringify(value).toLowerCase().includes(normalized);
  });
}

export function collectToolIds(toolboxes?: ToolboxResponse["toolboxes"]): string[] {
  return [
    ...new Set(
      (toolboxes ?? []).flatMap((toolbox) => toolbox.toolNames.map((toolName) => `${toolbox.id}.${toolName}`))
    )
  ];
}
