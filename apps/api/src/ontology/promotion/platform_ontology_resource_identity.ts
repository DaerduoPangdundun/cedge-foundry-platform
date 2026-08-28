import { createHash } from "node:crypto";

export interface PlatformOntologyResourceIdentityScope {
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
}

export type PlatformOntologyResourceIdentityKind = "object-type" | "property" | "struct-field" | "link-type";

/**
 * Produces a stable, opaque platform-owned RID when a draft does not already
 * carry one. Human-facing API names deliberately do not participate in the
 * identity so that renaming an API does not change its resource identity.
 */
export function platformOntologyResourceIdentifier(input: {
  kind: PlatformOntologyResourceIdentityKind;
  id: string;
  objectTypeId?: string;
  scope?: PlatformOntologyResourceIdentityScope;
}): string {
  const scope = input.scope ?? {};
  const canonicalIdentity = JSON.stringify([
    scope.projectId ?? "",
    scope.resourceId ?? "",
    scope.resourceType ?? "",
    input.kind,
    input.objectTypeId ?? "",
    input.id
  ]);
  const opaqueId = createHash("sha256").update(canonicalIdentity).digest("hex").slice(0, 32);
  return `ri.ontology.main.${input.kind}.${opaqueId}`;
}
