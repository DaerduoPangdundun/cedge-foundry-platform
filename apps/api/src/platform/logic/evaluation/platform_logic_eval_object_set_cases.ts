import type {
  LogicEvalCaseDefinition,
  LogicEvalObjectSetCaseValueMapping,
  LogicEvalRunRecord,
  LogicEvalSuiteDefinition,
  LogicEvalSuiteRunRequest,
  LogicFunctionDefinition
} from "#shared/logic";
import type { OntologyObjectTypeDefinition, OntologyRegistryResponse } from "#shared/ontology";
import type { PlatformObjectFilterExpression, PlatformObjectRecord } from "#shared/objects";
import type {
  PlatformObjectService,
  PlatformOntologyService
} from "../../../core/runtime/platform_runtime_services.js";
import { LogicServiceError } from "../models/platform_logic_errors.js";
import {
  logicObjectReadAccess,
  type LogicObjectAccessRuntime
} from "../access/platform_logic_object_access.js";

export interface MaterializedLogicEvalSuite {
  suite: LogicEvalSuiteDefinition;
  caseSources?: NonNullable<LogicEvalRunRecord["caseSources"]>;
}

/**
 * Resolves an Evaluation Suite ObjectSet at run time under the initiating
 * principal. The persisted suite contains only the query and column mappings;
 * current object rows are short-lived execution inputs.
 */
export async function materializeLogicEvalObjectSetCases(
  suite: LogicEvalSuiteDefinition,
  definition: LogicFunctionDefinition,
  request: LogicEvalSuiteRunRequest,
  objects: PlatformObjectService | undefined,
  ontology: Pick<PlatformOntologyService, "registry"> | undefined,
  runtime: LogicObjectAccessRuntime
): Promise<MaterializedLogicEvalSuite> {
  const sources = suite.objectSetCaseSources ?? [];
  if (!sources.length) return { suite };
  if (!objects) throw new LogicServiceError("Logic Evaluation ObjectSet service is not attached.", 503);
  const registry = currentOntologyRegistry(definition, ontology);
  const access = logicObjectReadAccess(definition, {
    functionId: definition.id,
    input: {},
    actor: request.actor,
    credentialActor: request.credentialActor,
    dryRun: request.dryRun ?? true,
    organizationId: request.organizationId,
    spaceId: request.spaceId
  }, runtime);
  const generatedCases: LogicEvalCaseDefinition[] = [];
  const caseSources: NonNullable<LogicEvalRunRecord["caseSources"]> = [];
  for (const source of sources) {
    if (!definition.ontologyBinding.objectTypeIds.includes(source.objectTypeId)) {
      throw new LogicServiceError(
        `Logic Evaluation ObjectSet type ${source.objectTypeId} is not imported by the Function.`,
        409
      );
    }
    const objectType = currentObjectType(source.objectTypeId, registry);
    assertCurrentFilterProperties(source.filterExpression, objectType);
    assertCurrentLinkedMappings(source.inputMappings, source.objectTypeId, definition, registry);
    assertCurrentLinkedMappings(source.expectedMappings ?? {}, source.objectTypeId, definition, registry);
    const response = await objects.query({
      objectTypeId: source.objectTypeId,
      ...(source.filterExpression ? { filterExpression: source.filterExpression } : {}),
      limit: source.limit,
      projectId: definition.projectBinding?.projectId,
      scope: "project"
    }, access, { maximumResponseRecords: source.limit });
    generatedCases.push(...await Promise.all(response.items.map((record) => generatedCase(
      source.id,
      source.objectTypeId,
      source.inputMappings,
      source.expectedMappings ?? {},
      record,
      objectType,
      registry,
      objects,
      access,
      definition.projectBinding?.projectId
    ))));
    caseSources.push({
      sourceId: source.id,
      kind: "object_set",
      objectTypeId: source.objectTypeId,
      generatedCases: response.items.length,
      resolution: "current_authorized_records"
    });
  }
  const manualCases = suite.caseDefinitions ?? [];
  if (manualCases.length + generatedCases.length > 50) {
    throw new LogicServiceError("Logic Evaluation run must not exceed 50 materialized test cases.", 400);
  }
  return {
    suite: {
      ...suite,
      caseDefinitions: [...manualCases, ...generatedCases],
      cases: manualCases.length + generatedCases.length
    },
    caseSources
  };
}

function currentOntologyRegistry(
  definition: LogicFunctionDefinition,
  ontology: Pick<PlatformOntologyService, "registry"> | undefined
): OntologyRegistryResponse | undefined {
  if (!ontology) return undefined;
  const projectId = definition.projectBinding?.projectId;
  if (!projectId) throw new LogicServiceError("Logic Evaluation ObjectSet requires a project-bound Function.", 400);
  return ontology.registry({ projectId, scope: "project" });
}

function currentObjectType(
  objectTypeId: string,
  registry: OntologyRegistryResponse | undefined
): OntologyObjectTypeDefinition | undefined {
  if (!registry) return undefined;
  const objectType = registry.objectTypes.find((candidate) => candidate.id === objectTypeId);
  if (!objectType) {
    throw new LogicServiceError(`Logic Evaluation ObjectSet type ${objectTypeId} is not published in this project.`, 409);
  }
  return objectType;
}

async function generatedCase(
  sourceId: string,
  sourceObjectTypeId: string,
  mappings: LogicEvalObjectSetCaseSourceMappings,
  expectedMappings: LogicEvalObjectSetCaseSourceMappings,
  record: PlatformObjectRecord,
  objectType: OntologyObjectTypeDefinition | undefined,
  registry: OntologyRegistryResponse | undefined,
  objects: PlatformObjectService,
  access: Parameters<PlatformObjectService["traverse"]>[1],
  projectId: string | undefined
): Promise<LogicEvalCaseDefinition> {
  if (record.objectTypeId !== sourceObjectTypeId) {
    throw new LogicServiceError("Logic Evaluation ObjectSet returned a mismatched object type.", 409);
  }
  const traversalCache = new Map<string, Promise<PlatformObjectRecord[]>>();
  const projection = async ([columnId, mapping]: [string, LogicEvalObjectSetCaseValueMapping]) => {
    if (mapping.kind === "object") {
      return [columnId, { objectTypeId: record.objectTypeId, objectId: record.objectId }] as const;
    }
    if (mapping.kind === "static") return [columnId, structuredClone(mapping.value)] as const;
    if (mapping.kind === "property") {
      return [columnId, currentPropertyValue(record, mapping.propertyId, objectType)] as const;
    }
    const linked = await linkedRecords(record, mapping, objects, access, traversalCache, projectId);
    const linkedObjectType = currentObjectType(mapping.linkedObjectTypeId, registry);
    if (mapping.kind === "linked_object") {
      const first = linked[0];
      return [columnId, first ? { objectTypeId: first.objectTypeId, objectId: first.objectId } : null] as const;
    }
    if (mapping.kind === "linked_object_set") {
      return [columnId, linked.map((item) => ({ objectTypeId: item.objectTypeId, objectId: item.objectId }))] as const;
    }
    if (mapping.kind === "linked_property") {
      return [columnId, linked[0] ? currentPropertyValue(linked[0], mapping.propertyId, linkedObjectType) : null] as const;
    }
    return [columnId, linked.map((item) => currentPropertyValue(item, mapping.propertyId, linkedObjectType))] as const;
  };
  const input = Object.fromEntries(await Promise.all(Object.entries(mappings).map(projection)));
  const expected = Object.fromEntries(await Promise.all(Object.entries(expectedMappings).map(projection)));
  return {
    id: `object-set:${sourceId}:${record.objectTypeId}:${record.objectId}`,
    title: record.displayName?.trim() || record.objectId,
    input,
    ...(Object.keys(expected).length ? { expected } : {}),
    expectedStatus: "completed"
  };
}

async function linkedRecords(
  record: PlatformObjectRecord,
  mapping: Exclude<LogicEvalObjectSetCaseValueMapping, { kind: "object" | "property" | "static" }>,
  objects: PlatformObjectService,
  access: Parameters<PlatformObjectService["traverse"]>[1],
  cache: Map<string, Promise<PlatformObjectRecord[]>>,
  projectId: string | undefined
): Promise<PlatformObjectRecord[]> {
  const limit = mapping.kind === "linked_object" || mapping.kind === "linked_property" ? 1 : mapping.limit;
  const key = `${mapping.linkTypeId}:${mapping.direction}:${mapping.linkedObjectTypeId}:${limit}`;
  let pending = cache.get(key);
  if (!pending) {
    pending = objects.traverse({
      objectTypeId: record.objectTypeId,
      objectId: record.objectId,
      linkTypeId: mapping.linkTypeId,
      direction: mapping.direction,
      limit,
      projectId
    }, access).then((response) => {
      const mismatched = response.records.find((candidate) => candidate.objectTypeId !== mapping.linkedObjectTypeId);
      if (mismatched) {
        throw new LogicServiceError(
          `Logic Evaluation ObjectSet link ${mapping.linkTypeId} returned mismatched object type ${mismatched.objectTypeId}.`,
          409
        );
      }
      return response.records.slice(0, limit);
    });
    cache.set(key, pending);
  }
  return pending;
}

function currentPropertyValue(
  record: PlatformObjectRecord,
  propertyId: string,
  objectType: OntologyObjectTypeDefinition | undefined
): unknown {
  const property = objectType?.properties.find((candidate) => candidate.id === propertyId || candidate.apiName === propertyId);
  if (objectType && !property) {
    throw new LogicServiceError(
      `Logic Evaluation ObjectSet property ${propertyId} is not published on ${objectType.id}.`,
      409
    );
  }
  const aliases = [...new Set([propertyId, property?.id, property?.apiName].filter(Boolean) as string[])];
  const redacted = new Set(record.security?.redactedPropertyIds ?? []);
  if (aliases.some((alias) => redacted.has(alias))) {
    throw new LogicServiceError(
      `Logic Evaluation ObjectSet property ${propertyId} is redacted for object ${record.objectId}.`,
      403
    );
  }
  const key = aliases.find((alias) => Object.hasOwn(record.properties, alias));
  return key ? record.properties[key] : null;
}

function assertCurrentFilterProperties(
  expression: PlatformObjectFilterExpression | undefined,
  objectType: OntologyObjectTypeDefinition | undefined
): void {
  if (!expression || !objectType) return;
  const propertyIds = new Set(objectType.properties.flatMap((property) =>
    [property.id, property.apiName].filter(Boolean) as string[]
  ));
  const requireProperty = (propertyId: string) => {
    const normalized = propertyId.startsWith("properties.")
      ? propertyId.slice("properties.".length)
      : propertyId;
    if (!propertyIds.has(normalized)) {
      throw new LogicServiceError(
        `Logic Evaluation ObjectSet filter property ${propertyId} is not published on ${objectType.id}.`,
        409
      );
    }
  };
  if (expression.kind === "group") {
    expression.clauses.forEach((clause) => assertCurrentFilterProperties(clause, objectType));
    return;
  }
  if (expression.kind === "not") {
    assertCurrentFilterProperties(expression.clause, objectType);
    return;
  }
  if (expression.kind === "property" || expression.kind === "time_series" || expression.kind === "spatial_shape") {
    requireProperty(expression.propertyId);
  }
  if (expression.kind === "spatial_point") {
    requireProperty(expression.longitudePropertyId);
    requireProperty(expression.latitudePropertyId);
  }
  if (expression.kind === "spatial_track") {
    requireProperty(expression.latitudeTimeSeriesPropertyId);
    requireProperty(expression.longitudeTimeSeriesPropertyId);
  }
}

function assertCurrentLinkedMappings(
  mappings: LogicEvalObjectSetCaseSourceMappings,
  sourceObjectTypeId: string,
  definition: LogicFunctionDefinition,
  registry: OntologyRegistryResponse | undefined
): void {
  for (const mapping of Object.values(mappings)) {
    if (
      mapping.kind !== "linked_object"
      && mapping.kind !== "linked_object_set"
      && mapping.kind !== "linked_property"
      && mapping.kind !== "linked_properties"
    ) continue;
    if (!definition.ontologyBinding.linkTypeIds?.includes(mapping.linkTypeId)) {
      throw new LogicServiceError(
        `Logic Evaluation ObjectSet link ${mapping.linkTypeId} is not imported by the Function.`,
        409
      );
    }
    if (!definition.ontologyBinding.objectTypeIds.includes(mapping.linkedObjectTypeId)) {
      throw new LogicServiceError(
        `Logic Evaluation linked object type ${mapping.linkedObjectTypeId} is not imported by the Function.`,
        409
      );
    }
    if (!registry) continue;
    const link = registry.links.find((candidate) => candidate.id === mapping.linkTypeId);
    if (!link || !link.implemented) {
      throw new LogicServiceError(`Logic Evaluation ObjectSet link ${mapping.linkTypeId} is unavailable.`, 409);
    }
    const expectedSource = mapping.direction === "outgoing" ? link.from : link.to;
    const expectedTarget = mapping.direction === "outgoing" ? link.to : link.from;
    if (expectedSource !== sourceObjectTypeId || expectedTarget !== mapping.linkedObjectTypeId) {
      throw new LogicServiceError(
        `Logic Evaluation ObjectSet link ${mapping.linkTypeId} does not connect ${sourceObjectTypeId} to ${mapping.linkedObjectTypeId} in the selected direction.`,
        409
      );
    }
    if (mapping.kind === "linked_property" || mapping.kind === "linked_properties") {
      const target = currentObjectType(mapping.linkedObjectTypeId, registry);
      if (!target) {
        throw new LogicServiceError(
          `Logic Evaluation linked object type ${mapping.linkedObjectTypeId} is not published in this project.`,
          409
        );
      }
      const propertyExists = target.properties.some((property) =>
        property.id === mapping.propertyId || property.apiName === mapping.propertyId
      );
      if (!propertyExists) {
        throw new LogicServiceError(
          `Logic Evaluation linked property ${mapping.propertyId} is not published on ${target.id}.`,
          409
        );
      }
    }
  }
}

type LogicEvalObjectSetCaseSourceMappings = NonNullable<
  LogicEvalSuiteDefinition["objectSetCaseSources"]
>[number]["inputMappings"];
