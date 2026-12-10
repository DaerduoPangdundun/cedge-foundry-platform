import { ontologyResourceBinding, type OntologyProjectScope, type OntologyWorkingStateResourceRef } from "#shared/ontology";
import type {
  PlatformOntologyPromotionValidationField,
  PlatformOntologyPromotionValidationIssue
} from "./platform_ontology_promotion_contract.js";

export function issue(
  severity: PlatformOntologyPromotionValidationIssue["severity"],
  field: PlatformOntologyPromotionValidationField,
  value: string,
  message: string,
  resource?: OntologyWorkingStateResourceRef
): PlatformOntologyPromotionValidationIssue {
  return { severity, field, value, message, ...(resource ? { resource } : {}) };
}

export function promotionValidationResource(
  kind: OntologyWorkingStateResourceRef["kind"],
  definition: OntologyProjectScope & { id: string }
): OntologyWorkingStateResourceRef {
  const projectId = definition.projectId?.trim() || definition.projectBinding?.projectId?.trim();
  return { kind, id: definition.id, ...(projectId ? { projectId } : {}), ...ontologyResourceBinding(definition) };
}

export function appendResourceValidationIssues(
  destination: PlatformOntologyPromotionValidationIssue[],
  issues: PlatformOntologyPromotionValidationIssue[],
  kind: OntologyWorkingStateResourceRef["kind"],
  definition: OntologyProjectScope & { id: string }
): void {
  if (!issues.length) return;
  const resource = promotionValidationResource(kind, definition);
  for (const item of issues) destination.push({ ...item, resource: item.resource ?? resource });
}

export function ontologyValidationIssueKey(item: PlatformOntologyPromotionValidationIssue): string {
  return [item.field, item.value, item.message].join("\u0000");
}

export function promotionErrorKeys(issues: readonly PlatformOntologyPromotionValidationIssue[]): Set<string> {
  return new Set(issues.filter((item) => item.severity === "error").map(ontologyValidationIssueKey));
}
