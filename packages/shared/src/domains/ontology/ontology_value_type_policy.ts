import type { OntologyValueTypeConstraintDefinition } from "../../ontology.js";

export function ontologyValueTypeConstraintSummary(constraint: OntologyValueTypeConstraintDefinition): string {
  if (constraint.kind === "enum") return `enum:${constraint.values?.join("|") ?? ""}`;
  if (constraint.kind === "range") return `range:${constraint.min ?? ""}..${constraint.max ?? ""}`;
  if (constraint.kind === "regex") return `regex:${constraint.pattern ?? ""}`;
  return constraint.kind;
}

export function ontologyValueTypeConstraintFingerprint(value: {
  constraints?: unknown;
  constraintDefinitions?: unknown;
}): string {
  const summaries = new Set<string>();
  if (Array.isArray(value.constraints)) {
    for (const entry of value.constraints) {
      if (typeof entry === "string" && entry.trim()) summaries.add(entry.trim());
    }
  }

  const details = new Set<string>();
  if (Array.isArray(value.constraintDefinitions)) {
    for (const definition of value.constraintDefinitions) {
      if (!isConstraint(definition)) continue;
      const summary = ontologyValueTypeConstraintSummary(definition);
      summaries.add(summary);
      switch (definition.kind) {
        case "enum":
          if (typeof definition.caseSensitive === "boolean") details.add(JSON.stringify([summary, definition.caseSensitive]));
          break;
        case "regex":
          if (definition.fullMatch) details.add(JSON.stringify([summary, true]));
          break;
        case "array_nested":
          if (definition.nestedValueTypeId) details.add(JSON.stringify([summary, definition.nestedValueTypeId]));
          break;
        case "struct_fields": {
          const fields = Object.entries(definition.fieldValueTypeIds ?? {}).sort(([left], [right]) => left.localeCompare(right));
          if (fields.length) details.add(JSON.stringify([summary, fields]));
          break;
        }
      }
    }
  }
  return JSON.stringify([[...summaries].sort(), [...details].sort()]);
}

export function ontologyValueTypeVersionGreaterThan(next: string, previous: string): boolean {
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

function semanticVersionParts(value: string): number[] | null {
  const normalized = value.trim().replace(/^v/i, "");
  if (!normalized) return null;
  const core = normalized.split(/[+-]/)[0] ?? "";
  const parts = core.split(".");
  if (!parts.length || parts.some((part) => !/^\d+$/.test(part))) return null;
  return parts.map((part) => Number.parseInt(part, 10));
}

function isConstraint(value: unknown): value is OntologyValueTypeConstraintDefinition {
  return value !== null && typeof value === "object" && "kind" in value && typeof value.kind === "string";
}
