import type {
  ActionEffectDefinition,
  ActionRulePropertyMappingDefinition,
  ActionTypeDefinition,
  WriteProposalRequest
} from "#shared/actions";
import type { OntologyRegistryResponse } from "#shared/ontology";

type ObjectEditKind = "create" | "update" | "delete";

interface ResolvedObjectEdit {
  effectId: string;
  kind: ObjectEditKind;
  identity: string;
}

/**
 * Validates the order-dependent object edit combinations rejected by Foundry's
 * Action rule compiler. Only authoritative, fully resolved object identities
 * participate, so distinct objects of the same type remain legal.
 */
export function actionRuleEditSequenceError(
  actionType: ActionTypeDefinition | undefined,
  request: WriteProposalRequest,
  ontology: OntologyRegistryResponse | undefined
): string | undefined {
  if (!actionType) return undefined;
  const primaryKeys = new Map((ontology?.objectTypes ?? []).map((objectType) => [
    objectType.id,
    objectType.primaryKey
  ]));
  const previousByIdentity = new Map<string, ResolvedObjectEdit>();
  for (const effect of actionType.effects) {
    const edit = resolvedObjectEdit(effect, request, primaryKeys);
    if (!edit) continue;
    const previous = previousByIdentity.get(edit.identity);
    const invalidReason = previous ? invalidSequenceReason(previous.kind, edit.kind) : undefined;
    if (previous && invalidReason) {
      return `Action rules '${previous.effectId}' then '${edit.effectId}' ${invalidReason} for object '${edit.identity}'.`;
    }
    previousByIdentity.set(edit.identity, edit);
  }
  return undefined;
}

function resolvedObjectEdit(
  effect: ActionEffectDefinition,
  request: WriteProposalRequest,
  primaryKeys: ReadonlyMap<string, string>
): ResolvedObjectEdit | undefined {
  const interfaceResolution = request.interfaceResolutions?.find((candidate) => candidate.effectId === effect.id);
  if (interfaceResolution
    && ["create", "update", "delete"].includes(interfaceResolution.operation)
    && interfaceResolution.concreteObjectTypeId
    && interfaceResolution.concreteObjectId) {
    return {
      effectId: effect.id,
      kind: interfaceResolution.operation as ObjectEditKind,
      identity: objectIdentity(interfaceResolution.concreteObjectTypeId, interfaceResolution.concreteObjectId)
    };
  }
  if (effect.kind !== "create" && effect.kind !== "update" && effect.kind !== "delete") return undefined;
  if (effect.kind === "create") {
    const primaryKey = primaryKeys.get(effect.target);
    const primaryKeyMapping = primaryKey
      ? effect.propertyMappings?.find((mapping) => mapping.propertyId === primaryKey)
      : undefined;
    const objectId = primaryKeyMapping
      ? scalarIdentityValue(ruleValue(primaryKeyMapping.value, request))
      : undefined;
    return objectId === undefined ? undefined : {
      effectId: effect.id,
      kind: "create",
      identity: objectIdentity(effect.target, objectId)
    };
  }
  const parameterId = effect.objectParameterId?.trim();
  const reference = parameterId ? objectReference(request.parameters?.[parameterId], effect.target) : undefined;
  return reference ? {
    effectId: effect.id,
    kind: effect.kind,
    identity: objectIdentity(reference.objectTypeId, reference.objectId)
  } : undefined;
}

function invalidSequenceReason(previous: ObjectEditKind, current: ObjectEditKind): string | undefined {
  if (previous === "delete" && current === "create") return "delete an object before adding it";
  if (previous === "delete" && current === "update") return "delete an object before modifying it";
  if (previous === "update" && current === "create") return "modify an object before adding it";
  if (previous === "create" && current === "create") return "create the same object twice";
  return undefined;
}

function ruleValue(value: ActionRulePropertyMappingDefinition["value"], request: WriteProposalRequest): unknown {
  if (value.source === "static") return value.value;
  if (value.source === "parameter") return value.parameterId ? request.parameters?.[value.parameterId] : undefined;
  if (value.source === "current_user") return request.requestedBy;
  return undefined;
}

function objectReference(
  value: unknown,
  fallbackObjectTypeId: string
): { objectTypeId: string; objectId: string } | undefined {
  if (typeof value === "string") {
    const objectId = value.trim();
    if (!objectId) return undefined;
    try {
      return objectReference(JSON.parse(objectId) as unknown, fallbackObjectTypeId);
    } catch {
      return { objectTypeId: fallbackObjectTypeId, objectId };
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const objectId = scalarIdentityValue(record.objectId ?? record.id ?? record.primaryKey);
  const objectTypeId = scalarIdentityValue(record.objectTypeId ?? record.objectType ?? record.type)
    ?? fallbackObjectTypeId;
  return objectId === undefined ? undefined : { objectTypeId, objectId };
}

function scalarIdentityValue(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() || undefined;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return String(value);
  return undefined;
}

function objectIdentity(objectTypeId: string, objectId: string): string {
  return `${objectTypeId}/${objectId}`;
}
