import type {
  OntologyLinkDefinition,
  OntologyLinkSideDefinition,
  OntologyObjectTypeDefinition,
  OntologyPropertyDefinition
} from "#shared/ontology";
import { platformOntologyResourceIdentifier } from "./platform_ontology_resource_identity.js";

export interface PlatformOntologyMetadataBackfillPlan {
  objectType: OntologyObjectTypeDefinition;
  changedFields: string[];
}

export interface PlatformOntologyLinkMetadataBackfillIssue {
  code: "missing_object_type" | "missing_plural_display_name" | "duplicate_side_api_name";
  linkId: string;
  field: "fromSide" | "toSide";
  detail: string;
}

export interface PlatformOntologyLinkMetadataBackfillPlan {
  link: OntologyLinkDefinition;
  changedFields: string[];
  issues: PlatformOntologyLinkMetadataBackfillIssue[];
}

export interface PlatformOntologyLinkMetadataBackfillBatch {
  plans: PlatformOntologyLinkMetadataBackfillPlan[];
  issues: PlatformOntologyLinkMetadataBackfillIssue[];
  publishable: boolean;
}

/**
 * Plans an explicit publishable metadata patch for legacy object definitions.
 * This does not alter registry reads or persistence by itself: callers must put
 * the returned definition through the normal Foundry Config review workflow.
 */
export function planPlatformOntologyMetadataBackfill(
  objectType: OntologyObjectTypeDefinition
): PlatformOntologyMetadataBackfillPlan | null {
  const scope = {
    projectId: objectType.projectId ?? objectType.projectBinding?.projectId,
    resourceId: objectType.resourceId ?? objectType.projectBinding?.resourceId,
    resourceType: objectType.resourceType ?? objectType.projectBinding?.resourceType
  };
  const changedFields: string[] = [];
  const withObjectMetadata: OntologyObjectTypeDefinition = {
    ...objectType,
    apiName: objectType.apiName || recordChange(changedFields, "apiName", objectType.id),
    rid: objectType.rid || recordChange(changedFields, "rid", platformOntologyResourceIdentifier({
      kind: "object-type",
      id: objectType.id,
      scope
    })),
    developmentStatus: objectType.developmentStatus
      || recordChange(changedFields, "developmentStatus", "experimental"),
    displayVisibility: objectType.displayVisibility
      || recordChange(changedFields, "displayVisibility", "normal"),
    properties: objectType.properties.map((property) =>
      propertyWithMetadata(property, objectType.id, scope, changedFields)
    )
  };
  return changedFields.length ? { objectType: withObjectMetadata, changedFields } : null;
}

/**
 * Builds review-only patches for legacy link definitions. Side names come from
 * the linked object definitions; plural names are never guessed. The caller
 * must resolve every issue before submitting the plans through Foundry Config.
 */
export function planPlatformOntologyLinkMetadataBackfills(
  links: OntologyLinkDefinition[],
  objectTypes: OntologyObjectTypeDefinition[]
): PlatformOntologyLinkMetadataBackfillBatch {
  const objectTypesById = new Map(objectTypes.map((objectType) => [objectType.id, objectType]));
  const plans = links.map((link) => planLinkMetadataBackfill(link, objectTypesById));
  const issues = plans.flatMap((plan) => plan.issues);
  const traversals = new Map<string, Array<{ plan: PlatformOntologyLinkMetadataBackfillPlan; field: "fromSide" | "toSide" }>>();

  for (const plan of plans) {
    recordTraversal(traversals, plan, plan.link.from, plan.link.toSide?.apiName, "toSide");
    recordTraversal(traversals, plan, plan.link.to, plan.link.fromSide?.apiName, "fromSide");
  }
  for (const [key, owners] of traversals) {
    if (owners.length < 2) continue;
    for (const owner of owners) {
      const issue: PlatformOntologyLinkMetadataBackfillIssue = {
        code: "duplicate_side_api_name",
        linkId: owner.plan.link.id,
        field: owner.field,
        detail: `Traversal API name ${JSON.stringify(key.split("\u0000").at(-1))} is not unique on object type ${JSON.stringify(key.split("\u0000").at(-2))}.`
      };
      owner.plan.issues.push(issue);
      issues.push(issue);
    }
  }

  return {
    plans: plans.filter((plan) => plan.changedFields.length || plan.issues.length),
    issues,
    publishable: issues.length === 0
  };
}

function planLinkMetadataBackfill(
  link: OntologyLinkDefinition,
  objectTypesById: Map<string, OntologyObjectTypeDefinition>
): PlatformOntologyLinkMetadataBackfillPlan {
  const scope = {
    projectId: link.projectId ?? link.projectBinding?.projectId,
    resourceId: link.resourceId ?? link.projectBinding?.resourceId,
    resourceType: link.resourceType ?? link.projectBinding?.resourceType
  };
  const changedFields: string[] = [];
  const issues: PlatformOntologyLinkMetadataBackfillIssue[] = [];
  const fromSide = backfillLinkSide({
    cardinality: link.cardinality,
    field: "fromSide",
    link,
    objectType: objectTypesById.get(link.from),
    objectTypeId: link.from,
    changedFields,
    issues
  });
  const toSide = backfillLinkSide({
    cardinality: link.cardinality,
    field: "toSide",
    link,
    objectType: objectTypesById.get(link.to),
    objectTypeId: link.to,
    changedFields,
    issues
  });
  return {
    link: {
      ...link,
      rid: link.rid || recordChange(changedFields, "rid", platformOntologyResourceIdentifier({
        kind: "link-type",
        id: link.id,
        scope
      })),
      developmentStatus: link.developmentStatus
        || recordChange(changedFields, "developmentStatus", "experimental"),
      ...(fromSide ? { fromSide } : {}),
      ...(toSide ? { toSide } : {})
    },
    changedFields,
    issues
  };
}

function backfillLinkSide(input: {
  cardinality: OntologyLinkDefinition["cardinality"];
  field: "fromSide" | "toSide";
  link: OntologyLinkDefinition;
  objectType?: OntologyObjectTypeDefinition;
  objectTypeId: string;
  changedFields: string[];
  issues: PlatformOntologyLinkMetadataBackfillIssue[];
}): OntologyLinkSideDefinition | undefined {
  const existing = input.link[input.field];
  const many = input.field === "fromSide"
    ? input.cardinality === "many_to_one" || input.cardinality === "many_to_many"
    : input.cardinality === "one_to_many" || input.cardinality === "many_to_many";
  if (existing && (!many || existing.pluralDisplayName)) return existing;
  if (!input.objectType) {
    input.issues.push({
      code: "missing_object_type",
      linkId: input.link.id,
      field: input.field,
      detail: `Object type ${JSON.stringify(input.objectTypeId)} is unavailable; side metadata cannot be derived.`
    });
    return existing;
  }
  if (many && !input.objectType.pluralName) {
    input.issues.push({
      code: "missing_plural_display_name",
      linkId: input.link.id,
      field: input.field,
      detail: `A many-side plural display name must be configured for object type ${JSON.stringify(input.objectTypeId)}.`
    });
  }
  if (existing) {
    if (!input.objectType.pluralName) return existing;
    input.changedFields.push(`${input.field}.pluralDisplayName`);
    return { ...existing, pluralDisplayName: input.objectType.pluralName };
  }
  input.changedFields.push(input.field);
  return {
    objectTypeId: input.objectTypeId,
    displayName: input.objectType.label,
    ...(input.objectType.pluralName ? { pluralDisplayName: input.objectType.pluralName } : {}),
    apiName: input.objectType.apiName || lowerCamelIdentifier(input.objectType.id),
    visibility: input.objectType.displayVisibility ?? "normal"
  };
}

function recordTraversal(
  traversals: Map<string, Array<{ plan: PlatformOntologyLinkMetadataBackfillPlan; field: "fromSide" | "toSide" }>>,
  plan: PlatformOntologyLinkMetadataBackfillPlan,
  objectTypeId: string,
  apiName: string | undefined,
  field: "fromSide" | "toSide"
): void {
  if (!apiName) return;
  const key = [
    plan.link.projectId ?? plan.link.projectBinding?.projectId ?? "",
    plan.link.resourceId ?? plan.link.projectBinding?.resourceId ?? "",
    objectTypeId,
    apiName
  ].join("\u0000");
  const owners = traversals.get(key) ?? [];
  owners.push({ plan, field });
  traversals.set(key, owners);
}

function lowerCamelIdentifier(value: string): string {
  const words = value.trim().split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (!words.length) return "resource";
  return words.map((word, index) => {
    const normalized = word === word.toUpperCase() ? word.toLowerCase() : word;
    return index === 0
      ? normalized.charAt(0).toLowerCase() + normalized.slice(1)
      : normalized.charAt(0).toUpperCase() + normalized.slice(1);
  }).join("");
}

function propertyWithMetadata(
  property: OntologyPropertyDefinition,
  objectTypeId: string,
  scope: { projectId?: string; resourceId?: string; resourceType?: string },
  changedFields: string[]
): OntologyPropertyDefinition {
  const prefix = `properties.${property.id}`;
  return {
    ...property,
    apiName: property.apiName || recordChange(changedFields, `${prefix}.apiName`, property.id),
    rid: property.rid || recordChange(changedFields, `${prefix}.rid`, platformOntologyResourceIdentifier({
      kind: "property",
      id: property.id,
      objectTypeId,
      scope
    })),
    developmentStatus: property.developmentStatus
      || recordChange(changedFields, `${prefix}.developmentStatus`, "experimental"),
    displayVisibility: property.displayVisibility
      || recordChange(changedFields, `${prefix}.displayVisibility`, "normal")
  };
}

function recordChange<T>(changedFields: string[], field: string, value: T): T {
  changedFields.push(field);
  return value;
}
