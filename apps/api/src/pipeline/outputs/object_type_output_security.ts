import type { OntologyObjectSecurityMetadata, OntologyObjectTypeDefinition } from "#shared/ontology";
import type { PipelineDeploymentArtifact } from "#shared/pipeline";
import { objectSecurityFromPayload } from "../../ontology/promotion/platform_ontology_security_payload.js";
import { validateOntologyObjectSecurityPolicyConfiguration } from "../../ontology/security/ontology_object_security_policy_validation.js";

/** Use the native publication parser and semantic validator. Security is part
 * of the output contract, never a label inferred from Dataset markings. */
export function pipelineObjectOutputSecurity(
  value: unknown,
  object: Pick<OntologyObjectTypeDefinition, "id" | "primaryKey" | "properties">
): OntologyObjectSecurityMetadata | undefined {
  try {
    const security = objectSecurityFromPayload(value);
    if (!security) return;
    const issues = validateOntologyObjectSecurityPolicyConfiguration({ ...object, security } as OntologyObjectTypeDefinition);
    if (issues.length) throw new Error(issues.join(" "));
    return security;
  } catch (error) {
    throw Object.assign(new Error(`Invalid Pipeline Object security: ${error instanceof Error ? error.message : String(error)}`), { status: 422 });
  }
}

/** Rebuilding an existing secured Object must explicitly preserve or replace
 * its policy through governance; an omitted optional field cannot erase it. */
export function assertPipelineOutputSecurityIsExplicit(
  artifacts: readonly PipelineDeploymentArtifact[],
  currentObjects: readonly OntologyObjectTypeDefinition[]
): void {
  for (const artifact of artifacts) {
    const output = artifact.ontologyOutput;
    if (!output || output.security !== undefined) continue;
    if (currentObjects.some(object => object.id === output.objectTypeId && object.security !== undefined)) {
      throw Object.assign(new Error(`Pipeline output ${artifact.targetId} must explicitly include the current Object security policy before rebuilding ${output.objectTypeId}`), { status: 409 });
    }
  }
}
