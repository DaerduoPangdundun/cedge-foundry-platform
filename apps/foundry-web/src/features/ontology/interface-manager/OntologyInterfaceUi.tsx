import { Icon } from "@blueprintjs/core";
import type { OntologyInterfaceLinkTypeConstraint } from "#shared/ontology";
import type { I18nApi } from "../../../i18n";
import type { SharedProperty } from "../../../shared/types";

export function InterfaceIcon({ icon = "widget", large = false }: { icon?: string; large?: boolean }) {
  return <span className={`ontology-interface-icon${large ? " ontology-interface-icon--large" : ""}`}><Icon icon={icon as never} /></span>;
}

export function apiName(value: string): string {
  const words = value
    .normalize("NFKD")
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return "";
  return words
    .map((word, index) => index === 0
      ? word[0]!.toLowerCase() + word.slice(1)
      : word[0]!.toUpperCase() + word.slice(1))
    .join("");
}

export function displayText(value: unknown, locale: string): string {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object" || Array.isArray(value)) return "";
  const record = value as Record<string, unknown>;
  const translations = record.translations && typeof record.translations === "object" && !Array.isArray(record.translations)
    ? record.translations as Record<string, unknown>
    : {};
  const candidate = translations[locale]
    ?? record[locale]
    ?? record.default
    ?? translations["en-US"]
    ?? record["en-US"]
    ?? translations.en
    ?? record.en
    ?? translations["zh-CN"]
    ?? record["zh-CN"]
    ?? Object.values(translations)[0]
    ?? Object.values(record)[0];
  return typeof candidate === "string" ? candidate : "";
}

export function sharedPropertyOptionLabel(
  property: Pick<SharedProperty, "apiName" | "id" | "label">,
  locale: string
): string {
  const label = displayText(property.label, locale) || property.id;
  const apiNameOrId = property.apiName?.trim() || property.id;
  return apiNameOrId === label ? label : `${label} · ${apiNameOrId}`;
}

export function interfaceLinkConstraintSummary(
  constraint: Pick<OntologyInterfaceLinkTypeConstraint, "cardinality" | "targetId" | "targetKind">,
  i18n: I18nApi
): string {
  const targetKind = constraint.targetKind === "objectType"
    ? i18n.t("createMenu.objectType.title")
    : i18n.t("createMenu.interface.title");
  return `${targetKind}: ${constraint.targetId} · ${i18n.t(`detail.cardinality.${constraint.cardinality}`)}`;
}
