import type { ValueType } from "../../../shared/types";

export function valueTypeConstraintFingerprint(
  valueType: ValueType | Record<string, unknown> | null | undefined
): string[] {
  if (!valueType) return [];
  const constraints = stringArrayValue((valueType as { constraints?: unknown }).constraints);
  const definitions = recordArray((valueType as { constraintDefinitions?: unknown }).constraintDefinitions)
    .map(canonicalConstraintDefinition)
    .filter(Boolean);
  return canonicalList([...constraints, ...definitions]);
}

export function versionGreaterThan(next: string, previous: string): boolean {
  const nextParts = semanticVersionParts(next);
  const previousParts = semanticVersionParts(previous);
  if (nextParts && previousParts) {
    for (let index = 0; index < Math.max(nextParts.length, previousParts.length); index += 1) {
      const nextPart = nextParts[index] ?? 0;
      const previousPart = previousParts[index] ?? 0;
      if (nextPart > previousPart) return true;
      if (nextPart < previousPart) return false;
    }
    return false;
  }
  if (!previous) return Boolean(next);
  return Boolean(next && next !== previous);
}

function canonicalConstraintDefinition(definition: Record<string, unknown>): string {
  const kind = textValue(definition.kind);
  if (kind === "enum") {
    return `enum:${canonicalList(stringArrayValue(definition.values)).join("|")}`;
  }
  if (kind === "range") {
    return `range:${scalarSignature(definition.min)}:${scalarSignature(definition.max)}`;
  }
  if (kind === "regex") {
    return `regex:${textValue(definition.pattern)}:${definition.fullMatch === true}`;
  }
  return Object.entries(definition)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) =>
      `${key}:${Array.isArray(value) ? stringArrayValue(value).join("|") : scalarSignature(value)}`
    )
    .join(";");
}

function scalarSignature(value: unknown): string {
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return textValue(value);
}

function semanticVersionParts(value: string): number[] | null {
  const normalized = value.trim().replace(/^v/i, "");
  if (!normalized) return null;
  const core = normalized.split(/[+-]/)[0] ?? "";
  const parts = core.split(".");
  if (!parts.length || parts.some((part) => !/^\d+$/.test(part))) return null;
  return parts.map((part) => Number.parseInt(part, 10));
}

function canonicalList(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean))).sort();
}

function recordArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    : [];
}

function stringArrayValue(value: unknown): string[] {
  return Array.isArray(value) ? value.map(textValue).filter(Boolean) : [];
}

function textValue(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value && typeof value === "object" && "default" in value) {
    return textValue((value as { default?: unknown }).default);
  }
  return "";
}
