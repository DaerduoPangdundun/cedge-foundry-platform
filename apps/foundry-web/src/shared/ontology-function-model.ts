import type { I18nApi } from "../i18n";
import { MCP_LOGIC_PUBLICATION_SURFACE } from "./types";
import type { LogicFunctionDefinition } from "./types";

export type OntologyFunctionCatalogRowModel = {
  description: string;
  displayName: string;
  inputLabel: string;
  objectLabel: string;
  outputLabel: string;
  status: string;
  surfaceLabel: string;
  versionLabel: string;
};

export function buildFunctionCatalogRowModel({
  definition,
  i18n
}: {
  definition: LogicFunctionDefinition;
  i18n: I18nApi;
}): OntologyFunctionCatalogRowModel {
  const inputCount = definition.inputs.length;
  const outputCount = definition.outputs.length;
  const objectCount = definition.ontologyBinding.objectTypeIds.length;
  const surfaceCount = functionPublicationSurfaceCount(definition);
  return {
    description: localizedLogicText(definition.description, i18n, definition.id),
    displayName: localizedLogicText(definition.title, i18n, definition.id),
    inputLabel: i18n.t("ontology.functionInputs", { count: i18n.number(inputCount) }),
    objectLabel: i18n.t("ontology.functionObjectTypes", { count: i18n.number(objectCount) }),
    outputLabel: i18n.t("ontology.functionOutputs", { count: i18n.number(outputCount) }),
    status: definition.status,
    surfaceLabel: i18n.t("ontology.functionSurfaces", { count: i18n.number(surfaceCount) }),
    versionLabel: i18n.t("ontology.functionVersion", { version: definition.version })
  };
}

export function functionHasMcpServerSurface(definition: LogicFunctionDefinition): boolean {
  const surfaces = definition.publication?.surfaces ?? [];
  return surfaces.includes(MCP_LOGIC_PUBLICATION_SURFACE);
}

export function functionPublicationSurfaceCount(definition: LogicFunctionDefinition): number {
  return definition.publication?.surfaces.length ?? 0;
}

export function localizedLogicText(value: unknown, i18n: I18nApi, fallback = ""): string {
  if (typeof value === "string") return value.trim() || fallback;
  if (!isRecord(value)) return fallback;
  const localeText = stringField(value, i18n.locale);
  if (localeText) return localeText;
  return stringField(value, "default")
    || stringField(value, "en-US")
    || stringField(value, "zh-CN")
    || firstStringValue(value)
    || fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringField(record: Record<string, unknown>, field: string): string {
  const value = record[field];
  return typeof value === "string" ? value.trim() : "";
}

function firstStringValue(record: Record<string, unknown>): string {
  for (const value of Object.values(record)) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}
