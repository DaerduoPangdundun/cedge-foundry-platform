import type {
  ActionInterfaceExecutionResolution,
  ActionTypeDefinition,
  WriteProposalRequest
} from "#shared/actions";
import type {
  OntologyInterfaceDefinition,
  OntologyObjectTypeDefinition,
  OntologyRegistryResponse
} from "#shared/ontology";
import type {
  PlatformObjectService,
  PlatformObjectSetAccessRequest,
  PlatformOntologyService
} from "../../core/runtime/platform_runtime_services.js";
import {
  interfaceActionLinkBacking,
  objectTypeImplementsActionInterface,
  resolveInterfaceActionLinks,
  type ResolvedInterfaceActionLink
} from "./action_interface_link_resolution.js";
import { resolveInterfaceActionPropertyMappings } from "./action_interface_property_resolution.js";

export type ActionInterfaceSubmissionResolution =
  | { ok: true; request: WriteProposalRequest }
  | { ok: false; status: 422 | 501; error: string };

export async function resolveActionInterfaceSubmission(
  request: WriteProposalRequest,
  actionType: ActionTypeDefinition,
  context: {
    ontology?: Pick<PlatformOntologyService, "registry">;
    objects?: PlatformObjectService;
    access?: PlatformObjectSetAccessRequest;
  }
): Promise<ActionInterfaceSubmissionResolution> {
  const effects = actionType.effects.filter((effect) => effect.interface);
  if (!effects.length) return { ok: true, request };
  if (!context.ontology) {
    return {
      ok: false,
      status: 501,
      error: "authoritative Ontology registry is unavailable for interface Action submission"
    };
  }
  const ontology = context.ontology.registry({
    scope: "project",
    organizationId: context.access?.organizationId ?? request.organizationId,
    spaceId: context.access?.spaceId ?? request.spaceId,
    projectId: request.projectId ?? actionType.projectId,
    resourceId: request.resourceId ?? actionType.resourceId,
    resourceType: request.resourceType ?? actionType.resourceType
  });
  const parameters = { ...(request.parameters ?? {}) };
  const resolutions: ActionInterfaceExecutionResolution[] = [];
  for (const effect of effects) {
    const binding = effect.interface!;
    const ontologyInterface = ontology.interfaces?.find((candidate) => candidate.id === binding.interfaceId);
    if (!ontologyInterface) {
      return rejected(`Interface '${binding.interfaceId}' is unavailable in the submitted project Ontology.`);
    }
    const implementations = concreteImplementations(ontologyInterface, ontology);
    if (!implementations.length) {
      return rejected(`Interface '${binding.interfaceId}' has no consistent concrete object implementations.`);
    }
    const resolution = await resolveEffect(
      request,
      effect,
      ontologyInterface,
      implementations,
      ontology,
      parameters,
      context
    );
    if (!resolution.ok) return resolution;
    resolutions.push(resolution.resolution);
  }
  return {
    ok: true,
    request: {
      ...request,
      parameters,
      interfaceResolutions: resolutions
    }
  };
}

async function resolveEffect(
  request: WriteProposalRequest,
  effect: ActionTypeDefinition["effects"][number],
  ontologyInterface: OntologyInterfaceDefinition,
  implementations: OntologyObjectTypeDefinition[],
  ontology: OntologyRegistryResponse,
  parameters: Record<string, unknown>,
  context: {
    objects?: PlatformObjectService;
    access?: PlatformObjectSetAccessRequest;
  }
): Promise<
  | { ok: true; resolution: ActionInterfaceExecutionResolution }
  | { ok: false; status: 422 | 501; error: string }
> {
  const binding = effect.interface!;
  if (binding.operation === "create") {
    const objectTypeId = objectTypeSelection(parameters[binding.objectTypeParameterId ?? ""]);
    const objectType = implementations.find((candidate) => candidate.id === objectTypeId);
    if (!objectType) {
      return rejected(
        `Interface create rule '${effect.id}' requires a current object type implementing '${binding.interfaceId}'.`
      );
    }
    const propertyMappings = resolveInterfaceActionPropertyMappings(
      ontology, ontologyInterface, objectType, effect.propertyMappings?.map((mapping) => mapping.propertyId) ?? []
    );
    if (!propertyMappings.ok) return rejected(`Interface rule '${effect.id}': ${propertyMappings.error}`);
    if (!propertyMappings.mappings.some((mapping) => mapping.objectPropertyId === objectType.primaryKey)) {
      return rejected(
        `Interface create rule '${effect.id}' must map shared property '${objectType.primaryKey}' used as the concrete primary key for '${objectType.id}'.`
      );
    }
    const primaryKeyMapping = effect.propertyMappings?.find((mapping) =>
      propertyMappings.mappings.some((resolved) =>
        resolved.interfacePropertyId === mapping.propertyId
        && resolved.objectPropertyId === objectType.primaryKey
      )
    );
    const primaryKeyValue = primaryKeyMapping?.value.source === "parameter"
      ? parameters[primaryKeyMapping.value.parameterId ?? ""]
      : primaryKeyMapping?.value.value;
    if (primaryKeyValue === undefined || primaryKeyValue === null || primaryKeyValue === "") {
      return rejected(
        `Interface create rule '${effect.id}' cannot create '${objectType.id}' without a concrete primary key value.`
      );
    }
    return {
      ok: true,
      resolution: {
        effectId: effect.id,
        interfaceId: binding.interfaceId,
        operation: binding.operation,
        concreteObjectTypeId: objectType.id,
        propertyMappings: propertyMappings.mappings
      }
    };
  }

  if (binding.operation === "update" || binding.operation === "delete") {
    const parameterId = binding.interfaceReferenceParameterId ?? "";
    const reference = objectReference(parameters[parameterId]);
    const objectType = implementations.find((candidate) => candidate.id === reference?.objectTypeId);
    if (!reference || !objectType) {
      return rejected(
        `Interface ${binding.operation} rule '${effect.id}' requires an object implementing '${binding.interfaceId}'.`
      );
    }
    const object = await authorizedObject(reference, parameterId, context);
    if (!object.ok) return object;
    parameters[parameterId] = object.value;
    const propertyMappings = binding.operation === "update"
      ? resolveInterfaceActionPropertyMappings(
          ontology, ontologyInterface, objectType, effect.propertyMappings?.map((mapping) => mapping.propertyId) ?? []
        )
      : { ok: true as const, mappings: [] };
    if (!propertyMappings.ok) return rejected(`Interface rule '${effect.id}': ${propertyMappings.error}`);
    if (
      binding.operation === "update"
      && propertyMappings.mappings.some((mapping) => mapping.objectPropertyId === objectType.primaryKey)
    ) {
      return rejected(
        `Interface update rule '${effect.id}' cannot modify concrete primary key '${objectType.primaryKey}' on '${objectType.id}'.`
      );
    }
    return {
      ok: true,
      resolution: {
        effectId: effect.id,
        interfaceId: binding.interfaceId,
        operation: binding.operation,
        concreteObjectTypeId: objectType.id,
        concreteObjectId: reference.objectId,
        propertyMappings: propertyMappings.mappings
      }
    };
  }

  const sourceParameterId = binding.sourceParameterId ?? "";
  const targetParameterId = binding.targetParameterId ?? "";
  const source = objectReference(parameters[sourceParameterId]);
  const target = objectReference(parameters[targetParameterId]);
  const sourceType = implementations.find((candidate) => candidate.id === source?.objectTypeId);
  if (!source || !sourceType || !target) {
    return rejected(`Interface link rule '${effect.id}' requires concrete source and target object references.`);
  }
  const linkReference = {
    interfaceId: binding.interfaceId,
    linkConstraintId: binding.linkConstraintId,
    concreteObjectTypeId: source.objectTypeId,
    concreteTargetObjectTypeId: target.objectTypeId
  };
  const resolved = resolveInterfaceActionLinks(ontology, linkReference);
  if (!resolved.ok) return rejected(`Interface link rule '${effect.id}': ${resolved.error}`);
  const sourceObject = await authorizedObject(source, sourceParameterId, context);
  if (!sourceObject.ok) return sourceObject;
  const targetObject = await authorizedObject(target, targetParameterId, context);
  if (!targetObject.ok) return targetObject;
  parameters[sourceParameterId] = sourceObject.value;
  parameters[targetParameterId] = targetObject.value;
  if (
    (binding.operation === "create_link" && resolved.links.length !== 1)
    || (binding.operation === "delete_link" && resolved.links.length === 0)
  ) {
    return rejected(
      binding.operation === "create_link"
        ? `Interface link rule '${effect.id}' must resolve exactly one concrete link implementation; found ${resolved.links.length}.`
        : `Interface link rule '${effect.id}' has no concrete link implementation to delete.`
    );
  }
  const concreteLinkBackings = await resolveConcreteLinkBackings({
    request,
    operation: binding.operation,
    effectId: effect.id,
    links: resolved.links,
    source,
    target,
    ontology,
    context
  });
  if (!concreteLinkBackings.ok) return concreteLinkBackings;
  return {
    ok: true,
    resolution: {
      effectId: effect.id,
      ...linkReference,
      operation: binding.operation,
      concreteObjectId: source.objectId,
      concreteTargetObjectId: target.objectId,
      concreteLinkTypeIds: resolved.links.map(({ link }) => link.id),
      concreteLinkBackings: concreteLinkBackings.value,
      propertyMappings: []
    }
  };
}

async function resolveConcreteLinkBackings(input: {
  request: WriteProposalRequest;
  operation: "create_link" | "delete_link";
  effectId: string;
  links: ResolvedInterfaceActionLink[];
  source: { objectTypeId: string; objectId: string };
  target: { objectTypeId: string; objectId: string };
  ontology: OntologyRegistryResponse;
  context: {
    objects?: PlatformObjectService;
    access?: PlatformObjectSetAccessRequest;
  };
}): Promise<
  | {
      ok: true;
      value: NonNullable<ActionInterfaceExecutionResolution["concreteLinkBackings"]>;
    }
  | { ok: false; status: 422 | 501; error: string }
> {
  const backings: NonNullable<ActionInterfaceExecutionResolution["concreteLinkBackings"]> = [];
  for (const link of input.links) {
    const mapping = interfaceActionLinkBacking(link);
    if (!mapping) {
      return rejected(
        `Interface link rule '${input.effectId}' resolves '${link.link.id}' without an authoritative backing-object mapping.`
      );
    }
    const backingObject = input.ontology.objectTypes.find((candidate) =>
      candidate.id === mapping.backingObjectTypeId
    );
    if (!backingObject
      || !backingObject.properties.some((property) => property.id === mapping.sourcePropertyId)
      || !backingObject.properties.some((property) => property.id === mapping.targetPropertyId)) {
      return rejected(
        `Interface link '${mapping.linkTypeId}' has an invalid backing-object endpoint mapping.`
      );
    }
    let backingObjectId: string | undefined;
    if (input.operation === "delete_link") {
      if (!input.context.objects) {
        return {
          ok: false,
          status: 501,
          error: "authoritative backing-link lookup is unavailable for interface Action submission"
        };
      }
      const response = await input.context.objects.query({
        objectTypeId: backingObject.id,
        filters: {
          [mapping.sourcePropertyId]: input.source.objectId,
          [mapping.targetPropertyId]: input.target.objectId
        },
        limit: 2,
        projectId: input.request.projectId,
        resourceId: input.request.resourceId,
        resourceType: input.request.resourceType,
        scope: "project"
      }, input.context.access);
      if (response.items.length !== 1 || response.total !== 1) {
        return rejected(
          `Interface delete-link rule '${input.effectId}' must resolve exactly one authorized backing object for '${mapping.linkTypeId}'; found ${response.total}.`
        );
      }
      backingObjectId = response.items[0]!.objectId;
    }
    backings.push({
      ...mapping,
      ...(backingObjectId ? { backingObjectId } : {})
    });
  }
  return { ok: true, value: backings };
}

function concreteImplementations(
  ontologyInterface: OntologyInterfaceDefinition,
  ontology: OntologyRegistryResponse
): OntologyObjectTypeDefinition[] {
  return ontology.objectTypes.filter((objectType) =>
    objectTypeImplementsActionInterface(objectType, ontologyInterface)
  );
}

async function authorizedObject(
  reference: { objectTypeId: string; objectId: string },
  parameterId: string,
  context: {
    objects?: PlatformObjectService;
    access?: PlatformObjectSetAccessRequest;
  }
): Promise<
  | {
      ok: true;
      value: {
        objectTypeId: string;
        objectId: string;
        properties: Record<string, unknown>;
      };
    }
  | { ok: false; status: 422 | 501; error: string }
> {
  if (!context.objects) {
    return {
      ok: false,
      status: 501,
      error: "authoritative object lookup is unavailable for interface Action submission"
    };
  }
  const object = await context.objects.get(
    reference.objectTypeId,
    reference.objectId,
    context.access
  );
  if (!object) {
    return rejected(`Interface parameter '${parameterId}' was not found in the authorized Object Index.`);
  }
  return {
    ok: true,
    value: {
      objectTypeId: object.objectTypeId,
      objectId: object.objectId,
      properties: structuredClone(object.properties)
    }
  };
}

function objectTypeSelection(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() || undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  return stringValue(record.objectTypeId) ?? stringValue(record.id);
}

function objectReference(value: unknown): { objectTypeId: string; objectId: string } | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const objectTypeId = stringValue(record.objectTypeId) ?? stringValue(record.objectType);
  const objectId = stringValue(record.objectId) ?? stringValue(record.id);
  return objectTypeId && objectId ? { objectTypeId, objectId } : undefined;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function rejected(error: string): { ok: false; status: 422; error: string } {
  return { ok: false, status: 422, error };
}
