import type { I18nApi } from "../i18n";
import type { Selection } from "./types";

export function payloadValue(payload: unknown, ...keys: string[]): string | undefined {
  if (!isRecord(payload)) return undefined;
  for (const key of keys) {
    const value = payload[key];
    if (typeof value === "string" && value.trim()) return value;
    if (typeof value === "number" || typeof value === "boolean") return String(value);
  }
  return undefined;
}

export function payloadArrayCount(payload: unknown, ...keys: string[]): number | undefined {
  if (!isRecord(payload)) return undefined;
  for (const key of keys) {
    const value = payload[key];
    if (Array.isArray(value)) return value.length;
  }
  return undefined;
}

function payloadNestedArrayCount(payload: unknown, objectKey: string, ...keys: string[]): number | undefined {
  if (!isRecord(payload)) return undefined;
  return payloadArrayCount(payload[objectKey], ...keys);
}

export function selectionDetailRows(selection: NonNullable<Selection>, i18n: I18nApi): Array<{ label: string; value: string }> {
  const rows: Array<{ label: string; value: string }> = [
    { label: i18n.t("inspector.type"), value: selection.type },
    { label: i18n.t("inspector.identifier"), value: selection.id }
  ];
  const name = payloadValue(selection.payload, "name", "label", "title", "path", "dataset", "buildId", "repoId");
  const status = payloadValue(selection.payload, "status", "draftStatus", "riskLevel");
  const kind = payloadValue(selection.payload, "kind", "category", "source");
  const description = payloadValue(selection.payload, "description", "summary");
  if (name && name !== selection.id) rows.push({ label: i18n.t("table.name"), value: name });
  if (status) rows.push({ label: i18n.t("table.status"), value: i18n.status(status) });
  if (kind) rows.push({ label: i18n.t("table.kind"), value: kind });
  if (description) rows.push({ label: i18n.t("inspector.description"), value: description });

  const countRows: Array<[string, number | undefined]> = [
    [i18n.t("table.properties"), payloadArrayCount(selection.payload, "properties", "keyProperties", "columns")],
    [i18n.t("table.toolboxes"), payloadArrayCount(selection.payload, "toolboxes", "requiredToolboxes", "tools", "mappedTools")],
    [i18n.t("inspector.actionCount"), payloadArrayCount(selection.payload, "actions", "actionTypes", "nextActions")],
    [i18n.t("inspector.guardrailCount"), payloadArrayCount(selection.payload, "writeExecutionGates", "validationRules", "diagnostics")],
    [i18n.t("inspector.draftCount"), payloadArrayCount(selection.payload, "drafts")]
  ];
  for (const [label, value] of countRows) {
    if (typeof value === "number" && value > 0) rows.push({ label, value: i18n.number(value) });
  }
  if (selection.type === "platformApplication") {
    const appRows: Array<[string, number | undefined]> = [
      [i18n.t("businessCapabilities.objects"), payloadNestedArrayCount(selection.payload, "references", "ontologyObjectTypes") ?? payloadArrayCount(selection.payload, "objectTypeIds")],
      [i18n.t("analysis.objectSet"), payloadNestedArrayCount(selection.payload, "references", "savedObjectSets") ?? payloadArrayCount(selection.payload, "savedObjectSetIds")],
      [i18n.t("businessCapabilities.actions"), payloadNestedArrayCount(selection.payload, "references", "actionTypes") ?? payloadArrayCount(selection.payload, "actionTypeIds")],
      [i18n.t("table.tools"), payloadNestedArrayCount(selection.payload, "references", "tools") ?? payloadArrayCount(selection.payload, "toolNames")],
      [i18n.t("inspector.referenceCount"), payloadArrayCount(selection.payload, "assetReferences")],
      [i18n.t("inspector.dependencyCount"), payloadArrayCount(selection.payload, "dependencies")],
      [i18n.t("inspector.versionHistory"), payloadArrayCount(selection.payload, "versionHistory")]
    ];
    for (const [label, value] of appRows) {
      if (typeof value === "number" && value > 0) rows.push({ label, value: i18n.number(value) });
    }
    const producer = payloadValue(selection.payload, "producer");
    const producerDetailRoute = payloadValue(selection.payload, "producerDetailRoute");
    if (producer) rows.push({ label: i18n.t("inspector.producer"), value: producer });
    if (producerDetailRoute) rows.push({ label: i18n.t("inspector.producerDetailRoute"), value: producerDetailRoute });
  }
  return rows;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
