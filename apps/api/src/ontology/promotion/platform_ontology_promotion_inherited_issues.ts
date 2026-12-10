import type {OntologyRegistryResponse} from "#shared/ontology";
import type {PlatformOntologyPromotionValidationIssue} from "./platform_ontology_promotion_validation.js";

/** Report the old registry's diagnostics independently of validating the merged
 * candidate. This function never removes or downgrades candidate errors. */
export function inheritedOntologyPromotionIssues(
  active: OntologyRegistryResponse,
  definitionSourceMigration: boolean,
  candidateHasErrors: boolean
): PlatformOntologyPromotionValidationIssue[] {
  if (active.configuration.validation.ok) return [];
  const severity = definitionSourceMigration || !candidateHasErrors ? "warning" : "error";
  const prefix = definitionSourceMigration
    ? "Inherited active ontology registry issue (does not block governed definition-source migration)"
    : severity === "warning"
      ? "Active ontology registry issue is absent from or governed by this candidate"
      : "Active ontology registry is invalid";
  return active.configuration.validation.errors.map(message => ({severity, field: "governance", value: active.version, message: `${prefix}: ${message}`}));
}
