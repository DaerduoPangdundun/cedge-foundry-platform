import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import type {
  LogicDraftRecord,
  LogicFunctionDefinition,
  LogicRunProblem
} from "#shared/logic";
import type {
  OntologyObjectTypeDefinition,
  OntologyRegistryResponse
} from "#shared/ontology";
import type { PlatformObjectFilterExpression } from "#shared/objects";
import type { PlatformOntologyService } from "../../../core/runtime/platform_runtime_services.js";
import { LogicServiceError } from "../models/platform_logic_errors.js";

export function logicDraftWithOntologyValidation(
  draft: LogicDraftRecord,
  ontology: Pick<PlatformOntologyService, "registry"> | undefined,
  tenant: PlatformTenantScope = {}
): LogicDraftRecord {
  const problems = logicOntologyBindingProblems(draft.definition, ontology, tenant);
  if (!problems.length) return draft;
  const merged = new Map(draft.validationProblems.map((problem) => [problem.id, problem]));
  problems.forEach((problem) => merged.set(problem.id, problem));
  const validationProblems = [...merged.values()];
  if (!validationProblems.some((problem) => problem.severity === "error")) {
    return { ...draft, validationProblems };
  }
  const { publishedFunctionId: _functionId, publishedAt: _at, publishedBy: _by, ...unpublished } = draft;
  return { ...unpublished, status: "draft", validationProblems };
}

export function assertLogicOntologyBindingCurrent(
  definition: LogicFunctionDefinition,
  ontology: Pick<PlatformOntologyService, "registry"> | undefined,
  tenant: PlatformTenantScope = {}
): void {
  const problems = logicOntologyBindingProblems(definition, ontology, tenant);
  const errors = problems.filter((problem) => problem.severity === "error");
  if (!errors.length) return;
  throw new LogicServiceError(
    `Logic Ontology binding is not executable: ${errors.map((problem) => problem.message).join(" ")}`,
    409
  );
}

/** Prepare dynamic tenant providers before the synchronous structural validator reads them. */
export async function prepareLogicOntologyBinding(
  definition: LogicFunctionDefinition, ontology: Pick<PlatformOntologyService, "registry" | "readRegistry"> | undefined, tenant: PlatformTenantScope
): Promise<void> {
  if (ontology && logicUsesOntology(definition)) await ontology.readRegistry?.({ ...tenant, projectId: definition.projectBinding?.projectId, scope: "project" });
  assertLogicOntologyBindingCurrent(definition, ontology, tenant);
}

export function logicOntologyBindingProblems(
  definition: LogicFunctionDefinition,
  ontology: Pick<PlatformOntologyService, "registry"> | undefined,
  tenant: PlatformTenantScope = {}
): LogicRunProblem[] {
  if (!ontology) return [];
  const projectId = definition.projectBinding?.projectId?.trim();
  if (!projectId || !logicUsesOntology(definition)) return [];
  let registry: OntologyRegistryResponse;
  try {
    registry = ontology.registry({ ...tenant, projectId, scope: "project" });
  } catch (error) {
    return [problem(
      "ontology.registry.unavailable",
      "logic_ontology_registry_unavailable",
      `Project Ontology registry is unavailable: ${error instanceof Error ? error.message : "unknown error"}`
    )];
  }
  const problems: LogicRunProblem[] = [];
  const objectTypes = new Map(registry.objectTypes.map((objectType) => [objectType.id, objectType]));
  const links = new Map(registry.links.map((link) => [link.id, link]));
  const importedObjects = new Set(definition.ontologyBinding.objectTypeIds);
  const importedLinks = new Set(definition.ontologyBinding.linkTypeIds ?? []);

  if (definition.ontologyBinding.readPolicy === "service") {
    problems.push(problem(
      "ontology.readPolicy.service",
      "logic_ontology_service_read_policy_unsupported",
      "Service Ontology reads require a dedicated server-owned project principal and are not attached."
    ));
  }
  for (const objectTypeId of importedObjects) {
    if (!objectTypes.has(objectTypeId)) problems.push(missingObjectProblem(`ontology.objectType.${objectTypeId}`, objectTypeId));
  }
  for (const linkTypeId of importedLinks) {
    const link = links.get(linkTypeId);
    if (!link) {
      problems.push(problem(`ontology.link.${linkTypeId}`, "logic_ontology_link_type_missing", `Ontology link type ${linkTypeId} is not published in this project.`));
    } else if (!link.implemented) {
      problems.push(problem(`ontology.link.${linkTypeId}.implemented`, "logic_ontology_link_type_unimplemented", `Ontology link type ${linkTypeId} is not implemented.`));
    }
  }
  for (const parameter of [...definition.inputs, ...definition.outputs]) {
    if (parameter.type !== "object" && parameter.type !== "object_set") continue;
    const objectTypeId = parameter.objectTypeId?.trim();
    if (!objectTypeId || importedObjects.has(objectTypeId)) continue;
    problems.push(problem(
      `ontology.parameter.${parameter.id}`,
      "logic_ontology_parameter_type_not_imported",
      `Ontology parameter ${parameter.id} must use an object type imported by the Function.`
    ));
  }
  for (const block of definition.blocks) {
    const query = block.objectQuery;
    if (!query) continue;
    const objectType = objectTypes.get(query.objectTypeId);
    if (!objectType) {
      problems.push({ ...missingObjectProblem(`ontology.block.${block.id}.objectType`, query.objectTypeId), blockId: block.id });
      continue;
    }
    if (!importedObjects.has(query.objectTypeId)) {
      problems.push({ ...problem(`ontology.block.${block.id}.import`, "logic_ontology_query_type_not_imported", `Query block ${block.id} object type ${query.objectTypeId} is not imported by the Function.`), blockId: block.id });
    }
    if (query.searchAround) {
      const link = links.get(query.searchAround.linkTypeId);
      if (!importedLinks.has(query.searchAround.linkTypeId)) {
        problems.push({ ...problem(`ontology.block.${block.id}.linkImport`, "logic_ontology_query_link_not_imported", `Search Around link ${query.searchAround.linkTypeId} is not imported by the Function.`), blockId: block.id });
      }
      if (!link || !link.implemented) {
        problems.push({ ...problem(`ontology.block.${block.id}.link`, "logic_ontology_query_link_unavailable", `Search Around link ${query.searchAround.linkTypeId} is unavailable.`), blockId: block.id });
      } else {
        const expectedTarget = query.searchAround.direction === "outgoing" ? link.to : link.from;
        if (expectedTarget !== query.objectTypeId) {
          problems.push({ ...problem(`ontology.block.${block.id}.linkTarget`, "logic_ontology_query_link_target_mismatch", `Search Around link ${link.id} does not target ${query.objectTypeId} in the selected direction.`), blockId: block.id });
        }
      }
    }
    validateQueryProperties(problems, block.id, objectType, query);
  }
  for (const objectTypeId of definition.publication?.objectTypeIds ?? []) {
    if (!importedObjects.has(objectTypeId) || !objectTypes.has(objectTypeId)) {
      problems.push(problem(`ontology.publication.${objectTypeId}`, "logic_ontology_publication_type_invalid", `Published object type ${objectTypeId} must exist and be imported by the Function.`));
    }
  }
  return problems;
}

function logicUsesOntology(definition: LogicFunctionDefinition): boolean {
  return Boolean(
    definition.ontologyBinding.objectTypeIds.length
    || definition.ontologyBinding.linkTypeIds?.length
    || definition.inputs.some((parameter) => parameter.type === "object" || parameter.type === "object_set")
    || definition.outputs.some((parameter) => parameter.type === "object" || parameter.type === "object_set")
    || definition.blocks.some((block) => block.objectQuery)
  );
}

function validateQueryProperties(
  problems: LogicRunProblem[],
  blockId: string,
  objectType: OntologyObjectTypeDefinition,
  query: NonNullable<LogicFunctionDefinition["blocks"][number]["objectQuery"]>
): void {
  const propertyIds = new Set(objectType.properties.flatMap((property) => [property.id, property.apiName].filter(Boolean) as string[]));
  const requireProperty = (propertyId: string | undefined, field: string) => {
    if (propertyId && !propertyIds.has(normalizedPropertyPath(propertyId))) {
      problems.push({ ...problem(`ontology.block.${blockId}.${field}`, "logic_ontology_property_missing", `Query block ${blockId} ${field} property ${propertyId} is not published on ${objectType.id}.`), blockId });
    }
  };
  requireProperty(query.aggregation?.groupBy?.propertyId, "groupBy");
  requireProperty(query.aggregation?.segmentBy?.propertyId, "segmentBy");
  requireProperty(query.aggregation?.metric.propertyId, "metric");
  for (const [index, order] of (query.orderBy ?? []).entries()) {
    const path = normalizedPropertyPath(order.propertyPath);
    if (!["objectId", "displayName", "updatedAt"].includes(path)) requireProperty(path, `orderBy.${index}`);
  }
  validateFilterProperties(query.filterExpression, requireProperty);
}

function validateFilterProperties(
  expression: PlatformObjectFilterExpression | undefined,
  requireProperty: (propertyId: string | undefined, field: string) => void
): void {
  if (!expression) return;
  if (expression.kind === "group") return expression.clauses.forEach((clause) => validateFilterProperties(clause, requireProperty));
  if (expression.kind === "not") return validateFilterProperties(expression.clause, requireProperty);
  if (
    expression.kind === "property"
    || expression.kind === "time_series"
    || expression.kind === "spatial_shape"
  ) {
    requireProperty(expression.propertyId, "filter");
  }
  if (expression.kind === "spatial_point") {
    requireProperty(expression.longitudePropertyId, "filter.longitude");
    requireProperty(expression.latitudePropertyId, "filter.latitude");
  }
  if (expression.kind === "spatial_track") {
    requireProperty(expression.latitudeTimeSeriesPropertyId, "filter.latitudeTimeSeries");
    requireProperty(expression.longitudeTimeSeriesPropertyId, "filter.longitudeTimeSeries");
  }
}

function normalizedPropertyPath(value: string): string {
  return value.startsWith("properties.") ? value.slice("properties.".length) : value;
}

function missingObjectProblem(id: string, objectTypeId: string): LogicRunProblem {
  return problem(id, "logic_ontology_object_type_missing", `Ontology object type ${objectTypeId} is not published in this project.`);
}

function problem(id: string, code: string, message: string): LogicRunProblem {
  return { id, severity: "error", code, message };
}
