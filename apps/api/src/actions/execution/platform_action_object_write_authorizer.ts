import type {
  ActionAccessConstraintsDefinition,
  ActionEffectDefinition,
  ActionInterfaceExecutionResolution,
  ActionTypeDefinition,
  WriteExecutionOutboxRecord,
  WriteProposalRecord
} from "#shared/actions";
import type { OntologyObjectTypeDefinition } from "#shared/ontology";
import type {
  PlatformObjectRecord,
  PlatformObjectSetAccessRequest,
  PlatformObjectSetPrincipal
} from "#shared/objects";
import type {
  PlatformObjectService,
  PlatformOntologyService,
  PlatformProjectService
} from "../../core/runtime/platform_runtime_services.js";
import { authorizePlatformObjectRecord } from "../../platform/objects/access/platform_object_security.js";
import type { PlatformActionObjectWriteAuthorizationResult } from "../proposals/write_proposal_service.js";
import { platformActionResourceAccessBlockers } from "./platform_action_resource_authorizer.js";
import {
  actionReadSecurityBlockers,
  actionSecurityBoundaryConfigured,
  actionSecurityEvidence,
  actionWriteSecurityBlockers
} from "./action_security_authorization.js";

export function createPlatformActionObjectWriteAuthorizer(options: {
  actionTypes: (scope: WriteProposalRecord) => ActionTypeDefinition[] | Promise<ActionTypeDefinition[]>;
  ontology: Pick<PlatformOntologyService, "registry">;
  objects: Pick<PlatformObjectService, "get">;
  projects?: PlatformProjectService;
  nativeSourceAuthority?: import("../authority/action_native_source_authority.js").ActionNativeSourceAuthority;
}) {
  return async (
    proposal: WriteProposalRecord,
    _outbox: WriteExecutionOutboxRecord,
    principal: PlatformObjectSetPrincipal
  ): Promise<PlatformActionObjectWriteAuthorizationResult> => {
    const actionType = (await options.actionTypes(proposal)).find((candidate) =>
      candidate.id === proposal.actionTypeId && candidate.version === proposal.actionTypeVersion
    );
    if (!actionType) {
      return { blockers: ["Current published Action definition does not match the queued object write."] };
    }
    let originalAccess: PlatformObjectSetAccessRequest | undefined;
    if (options.nativeSourceAuthority?.requires(proposal,actionType)) {
      const proof=(proposal as import("../registry/action_runtime_authority.js").InternalWriteProposalRecord).nativeSourceAdmission;
      if(!proof)return {blockers:["Original native Action source admission is required."]};
      originalAccess=await options.nativeSourceAuthority.resolve(proposal,proof,actionType);
      if(!originalAccess.principal)return {blockers:["Original native Action requester is unavailable."]};
      principal=originalAccess.principal;
    }
    if (!options.projects) {
      return { blockers: ["Current Action project-resource authorization service is unavailable."] };
    }
    const resourceBlockers = await platformActionResourceAccessBlockers({
      actionType,
      principal,
      projects: options.projects,
      scope: proposal,
      interfaceResolutions: proposal.interfaceResolutions
    });
    if (resourceBlockers.length) return { blockers: resourceBlockers };
    const ontology = options.ontology.registry({
      scope: "project",
      projectId: proposal.projectId,
      resourceId: proposal.resourceId,
      resourceType: proposal.resourceType
    });
    const access: PlatformObjectSetAccessRequest = {
      ...originalAccess,
      mode: "write",
      principal,
      projectId: proposal.projectId,
      resourceId: proposal.resourceId,
      resourceType: proposal.resourceType,
      organizationId: proposal.organizationId,
      spaceId: proposal.spaceId,
      scope: "project"
    };
    const objectTypes = new Map(ontology.objectTypes.map((objectType) => [objectType.id, objectType]));
    const blockers: string[] = [];
    const accessConstraints = actionType.authorization?.accessConstraints;

    if (proposal.inlineEditBatch?.objectTypeId) {
      const objectType = objectTypes.get(proposal.inlineEditBatch.objectTypeId);
      for (const row of proposal.inlineEditBatch.rows) {
        await authorizeExistingObject(
          options.objects,
          objectType,
          row.objectId,
          Object.keys(row.fields ?? {}),
          access,
          `Inline edit '${row.rowId}'`,
          blockers,
          accessConstraints,
          row.fields
        );
      }
    }

    for (const effect of actionType.effects) {
      if (!objectEffect(effect) || effect.function) continue;
      const action = proposal.actions.find((candidate) => candidate.id === effect.id);
      const properties = recordValue(action?.payloadPreview);
      const interfaceResolution = proposal.interfaceResolutions?.find((candidate) => candidate.effectId === effect.id);
      if (interfaceResolution) {
        await authorizeInterfaceEffect(
          options.objects,
          interfaceResolution,
          properties,
          objectTypes,
          access,
          blockers,
          accessConstraints
        );
        continue;
      }
      if (effect.kind === "create") {
        authorizeCreatedObject(
          objectTypes.get(effect.targetObjectTypeId ?? effect.target),
          properties,
          access,
          effect.id,
          blockers,
          accessConstraints
        );
        continue;
      }
      if (effect.kind === "update" || effect.kind === "delete") {
        const reference = objectReference(proposal.parameters?.[effect.objectParameterId ?? ""], effect.targetObjectTypeId ?? effect.target);
        if (!reference) {
          blockers.push(`Action effect '${effect.id}' has no authoritative object reference at execution time.`);
          continue;
        }
        await authorizeExistingObject(
          options.objects,
          objectTypes.get(reference.objectTypeId),
          reference.objectId,
          effect.kind === "update" ? Object.keys(properties) : [],
          access,
          `Action effect '${effect.id}'`,
          blockers,
          accessConstraints,
          effect.kind === "update" ? properties : undefined
        );
        continue;
      }
      if (effect.link) {
        for (const [label, parameterId, objectTypeId] of [
          ["source", effect.link.sourceObjectParameterId, effect.link.sourceObjectTypeId],
          ["target", effect.link.targetObjectParameterId, effect.link.targetObjectTypeId]
        ] as const) {
          const reference = objectReference(proposal.parameters?.[parameterId], objectTypeId);
          if (!reference) {
            blockers.push(`Action link effect '${effect.id}' has no authoritative ${label} object reference.`);
            continue;
          }
          await authorizeExistingObject(
            options.objects,
            objectTypes.get(reference.objectTypeId),
            reference.objectId,
            [],
            access,
            `Action link effect '${effect.id}' ${label}`,
            blockers,
            accessConstraints
          );
        }
      }
    }
    return { blockers };
  };
}

async function authorizeInterfaceEffect(
  objects: Pick<PlatformObjectService, "get">,
  resolution: ActionInterfaceExecutionResolution,
  properties: Record<string, unknown>,
  objectTypes: Map<string, OntologyObjectTypeDefinition>,
  access: PlatformObjectSetAccessRequest,
  blockers: string[],
  accessConstraints?: ActionAccessConstraintsDefinition
): Promise<void> {
  const objectType = resolution.concreteObjectTypeId
    ? objectTypes.get(resolution.concreteObjectTypeId)
    : undefined;
  if (resolution.operation === "create") {
    authorizeCreatedObject(objectType, properties, access, resolution.effectId, blockers, accessConstraints);
    return;
  }
  if (!resolution.concreteObjectId) {
    blockers.push(`Interface effect '${resolution.effectId}' has no authoritative concrete object identity.`);
    return;
  }
  await authorizeExistingObject(
    objects,
    objectType,
    resolution.concreteObjectId,
    resolution.operation === "update" ? Object.keys(properties) : [],
    access,
    `Interface effect '${resolution.effectId}'`,
    blockers,
    accessConstraints,
    resolution.operation === "update" ? properties : undefined
  );
  if (resolution.concreteTargetObjectTypeId && resolution.concreteTargetObjectId) {
    await authorizeExistingObject(
      objects,
      objectTypes.get(resolution.concreteTargetObjectTypeId),
      resolution.concreteTargetObjectId,
      [],
      access,
      `Interface effect '${resolution.effectId}' target`,
      blockers,
      accessConstraints
    );
  }
  for (const backing of resolution.concreteLinkBackings ?? []) {
    if (!backing.backingObjectId) continue;
    await authorizeExistingObject(
      objects,
      objectTypes.get(backing.backingObjectTypeId),
      backing.backingObjectId,
      [],
      access,
      `Interface effect '${resolution.effectId}' backing link`,
      blockers,
      accessConstraints
    );
  }
}

function authorizeCreatedObject(
  objectType: OntologyObjectTypeDefinition | undefined,
  properties: Record<string, unknown>,
  access: PlatformObjectSetAccessRequest,
  effectId: string,
  blockers: string[],
  accessConstraints?: ActionAccessConstraintsDefinition
): void {
  if (!objectType) {
    blockers.push(`Action create effect '${effectId}' references an unknown object type.`);
    return;
  }
  if (objectType.security?.inheritance !== "override") {
    blockers.push(...actionWriteSecurityBlockers(
      accessConstraints?.write,
      actionSecurityEvidence(objectType, undefined),
      `Action create effect '${effectId}'`
    ));
    return;
  }
  const objectId = scalarId(properties[objectType.primaryKey]) ?? `pending:${effectId}`;
  const candidate: PlatformObjectRecord = {
    objectTypeId: objectType.id,
    objectId,
    properties: { ...properties, [objectType.primaryKey]: objectId }
  };
  const authorization = authorizePlatformObjectRecord(candidate, objectType, access);
  if (!authorization.record) {
    blockers.push(`Action create effect '${effectId}' is denied by current object-security policy.`);
    return;
  }
  blockers.push(...actionWriteSecurityBlockers(
    accessConstraints?.write,
    actionSecurityEvidence(objectType, authorization.decision),
    `Action create effect '${effectId}'`
  ));
  const redacted = new Set(authorization.decision.redactedPropertyIds);
  const deniedProperty = Object.keys(properties).find((propertyId) => redacted.has(propertyId));
  if (deniedProperty) {
    blockers.push(`Action create effect '${effectId}' cannot write protected property '${deniedProperty}'.`);
  }
}

async function authorizeExistingObject(
  objects: Pick<PlatformObjectService, "get">,
  objectType: OntologyObjectTypeDefinition | undefined,
  objectId: string,
  propertyIds: string[],
  access: PlatformObjectSetAccessRequest,
  label: string,
  blockers: string[],
  accessConstraints?: ActionAccessConstraintsDefinition,
  resultingPropertyUpdates?: Record<string, unknown>
): Promise<void> {
  if (!objectType) {
    blockers.push(`${label} references an unknown object type.`);
    return;
  }
  const requiresSecurityEvidence = actionSecurityBoundaryConfigured(accessConstraints?.read)
    || (Boolean(resultingPropertyUpdates) && actionSecurityBoundaryConfigured(accessConstraints?.write));
  if (objectType.security?.inheritance !== "override" && !requiresSecurityEvidence) return;
  const record = await objects.get(objectType.id, objectId, access, { scope: "project" });
  if (!record) {
    blockers.push(`${label} targets an object not visible to the current principal.`);
    return;
  }
  blockers.push(...actionReadSecurityBlockers(
    accessConstraints?.read,
    actionSecurityEvidence(objectType, record.security),
    label
  ));
  const redacted = new Set(record.security?.redactedPropertyIds ?? []);
  const deniedProperty = propertyIds.find((propertyId) => redacted.has(propertyId));
  if (deniedProperty) blockers.push(`${label} cannot write protected property '${deniedProperty}'.`);
  if (resultingPropertyUpdates && actionSecurityBoundaryConfigured(accessConstraints?.write)) {
    const candidate: PlatformObjectRecord = {
      ...record,
      properties: { ...record.properties, ...resultingPropertyUpdates }
    };
    delete candidate.security;
    const resultingAuthorization = authorizePlatformObjectRecord(candidate, objectType, access);
    if (!resultingAuthorization.record) {
      blockers.push(`${label} resulting object is denied by current object-security policy.`);
      return;
    }
    blockers.push(...actionWriteSecurityBlockers(
      accessConstraints?.write,
      actionSecurityEvidence(objectType, resultingAuthorization.decision),
      `${label} resulting object`
    ));
  }
}

function objectEffect(effect: ActionEffectDefinition): boolean {
  return effect.kind === "create"
    || effect.kind === "update"
    || effect.kind === "delete"
    || effect.kind === "link"
    || effect.kind === "create_link"
    || effect.kind === "delete_link"
    || Boolean(effect.interface);
}

function objectReference(value: unknown, fallbackObjectTypeId: string): { objectTypeId: string; objectId: string } | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const objectId = scalarId(record.objectId) ?? scalarId(record.id) ?? scalarId(record.primaryKey);
  if (!objectId) return null;
  const declaredObjectTypeId = scalarId(record.objectTypeId);
  if (declaredObjectTypeId && declaredObjectTypeId !== fallbackObjectTypeId) return null;
  return {
    objectTypeId: fallbackObjectTypeId,
    objectId
  };
}

function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function scalarId(value: unknown): string | undefined {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  const normalized = String(value).trim();
  return normalized || undefined;
}
