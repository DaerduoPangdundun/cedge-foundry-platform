import type {
  ActionParameterDefinition,
  ActionParameterOption,
  ActionParameterOptionsRequest,
  ActionParameterOptionsResponse,
  ActionSubmissionValueDefinition,
  ActionTypeDefinition
} from "#shared/actions";
import {
  matchesPlatformObjectPropertyFilters,
  type PlatformObjectProperties,
  type PlatformObjectRecord
} from "#shared/objects";
import type {
  PlatformObjectService,
  PlatformObjectSetAccessRequest,
  PlatformObjectSetPrincipal
} from "../../core/runtime/platform_runtime_services.js";

type DropdownContext = {
  objects?: PlatformObjectService;
  access?: PlatformObjectSetAccessRequest;
  principal?: PlatformObjectSetPrincipal;
};

export type ActionParameterDropdownResult<T> =
  | { ok: true; value: T }
  | { ok: false; status: 400 | 404 | 422 | 501; error: string };

export async function actionParameterOptions(
  action: ActionTypeDefinition,
  parameterId: string,
  request: ActionParameterOptionsRequest,
  context: DropdownContext
): Promise<ActionParameterDropdownResult<ActionParameterOptionsResponse>> {
  const parameter = action.parameters.find((candidate) => candidate.id === parameterId);
  if (!parameter) {
    return { ok: false, status: 404, error: `Action parameter '${parameterId}' was not found.` };
  }
  if (!parameter.dropdown) {
    return { ok: false, status: 400, error: `Action parameter '${parameterId}' has no object-set dropdown.` };
  }
  if (!context.objects) {
    return { ok: false, status: 501, error: "authorized Object Index lookup is unavailable for Action dropdown options" };
  }
  const resolved = await resolvedDropdownFilters(action, parameter, request.parameters ?? {}, context);
  if (!resolved.ok) return resolved;
  const limit = Math.max(1, Math.min(100, Math.floor(request.limit ?? 50)));
  const response = await context.objects.query({
    objectTypeId: parameter.dropdown.objectTypeId,
    ...(request.query?.trim() ? { query: request.query.trim() } : {}),
    ...(Object.keys(resolved.value).length ? { filters: resolved.value } : {}),
    limit: limit + 1,
    ...(context.access?.projectId ? { projectId: context.access.projectId } : {}),
    ...(context.access?.resourceId ? { resourceId: context.access.resourceId } : {}),
    ...(context.access?.resourceType ? { resourceType: context.access.resourceType } : {}),
    ...(context.access?.scope ? { scope: context.access.scope } : {})
  }, context.access);
  const records = response.items.slice(0, limit);
  return {
    ok: true,
    value: {
      ok: true,
      kind: "action_parameter_options",
      generatedAt: new Date().toISOString(),
      actionTypeId: action.id,
      parameterId,
      options: dropdownOptions(parameter, records),
      truncated: response.items.length > limit || response.page.nextCursor !== null
    }
  };
}

export async function validateActionParameterDropdownSelection(
  action: ActionTypeDefinition,
  parameter: ActionParameterDefinition,
  parameters: Record<string, unknown>,
  context: DropdownContext
): Promise<ActionParameterDropdownResult<true>> {
  const dropdown = parameter.dropdown;
  const selected = parameters[parameter.id];
  if (!dropdown || missingValue(selected)) return { ok: true, value: true };
  if (!context.objects) {
    return { ok: false, status: 501, error: "authorized Object Index lookup is unavailable for Action dropdown validation" };
  }
  const resolved = await resolvedDropdownFilters(action, parameter, parameters, context);
  if (!resolved.ok) return resolved;
  if (parameter.type === "object_ref" || parameter.type === "interface_ref") {
    const reference = objectReference(selected, parameter.objectType ?? dropdown.objectTypeId);
    if (!reference || reference.objectTypeId !== dropdown.objectTypeId) {
      return dropdownRejected(parameter.id);
    }
    const record = await context.objects.get(reference.objectTypeId, reference.objectId, context.access);
    return record && matchesPlatformObjectPropertyFilters(record.properties, resolved.value)
      ? { ok: true, value: true }
      : dropdownRejected(parameter.id);
  }
  const valuePropertyId = dropdown.valuePropertyId;
  if (!valuePropertyId || !scalar(selected)) return dropdownRejected(parameter.id);
  const response = await context.objects.query({
    objectTypeId: dropdown.objectTypeId,
    filters: {
      ...resolved.value,
      [valuePropertyId]: { operator: "equals", value: selected }
    },
    limit: 1,
    ...(context.access?.projectId ? { projectId: context.access.projectId } : {}),
    ...(context.access?.resourceId ? { resourceId: context.access.resourceId } : {}),
    ...(context.access?.resourceType ? { resourceType: context.access.resourceType } : {}),
    ...(context.access?.scope ? { scope: context.access.scope } : {})
  }, context.access);
  return response.items.length ? { ok: true, value: true } : dropdownRejected(parameter.id);
}

async function resolvedDropdownFilters(
  action: ActionTypeDefinition,
  parameter: ActionParameterDefinition,
  parameters: Record<string, unknown>,
  context: DropdownContext
): Promise<ActionParameterDropdownResult<PlatformObjectProperties>> {
  const filters: PlatformObjectProperties = {};
  for (const filter of parameter.dropdown?.filters ?? []) {
    const values: Array<string | number | boolean> = [];
    for (const definition of filter.values) {
      const resolved = await dropdownValue(definition, action, parameters, context);
      if (!resolved.ok) return resolved;
      values.push(...resolved.value);
    }
    const unique = [...new Map(values.map((value) => [`${typeof value}:${String(value)}`, value])).values()];
    if (!unique.length) {
      return {
        ok: false,
        status: 422,
        error: `Action parameter '${parameter.id}' dropdown filter '${filter.id}' resolved no values.`
      };
    }
    filters[filter.propertyId] = { operator: "in", value: unique };
  }
  return { ok: true, value: filters };
}

async function dropdownValue(
  definition: ActionSubmissionValueDefinition,
  action: ActionTypeDefinition,
  parameters: Record<string, unknown>,
  context: DropdownContext
): Promise<ActionParameterDropdownResult<Array<string | number | boolean>>> {
  if (definition.source === "static") {
    return { ok: true, value: scalarValues(definition.value) };
  }
  if (definition.source === "current_user") {
    const value = definition.userAttribute === "group_ids"
      ? context.principal?.groups
      : definition.userAttribute === "organization"
        ? context.access?.organizationId
        : context.principal?.id;
    return { ok: true, value: scalarValues(value) };
  }
  const sourceParameter = definition.parameterId
    ? action.parameters.find((candidate) => candidate.id === definition.parameterId)
    : undefined;
  if (!sourceParameter) {
    return { ok: false, status: 422, error: "Action dropdown references an unknown parameter." };
  }
  const submitted = parameters[sourceParameter.id];
  if (!definition.propertyId) return { ok: true, value: scalarValues(submitted) };
  const reference = objectReference(submitted, sourceParameter.objectType);
  if (!reference) {
    return {
      ok: false,
      status: 422,
      error: `Action dropdown cannot resolve property '${definition.propertyId}' without object parameter '${sourceParameter.id}'.`
    };
  }
  if (!context.objects) {
    return { ok: false, status: 501, error: "authorized Object Index lookup is unavailable for Action dropdown dependencies" };
  }
  const record = await context.objects.get(reference.objectTypeId, reference.objectId, context.access);
  if (!record) {
    return {
      ok: false,
      status: 422,
      error: `Action dropdown dependency '${sourceParameter.id}' was not found in the authorized Object Index.`
    };
  }
  return { ok: true, value: scalarValues(record.properties[definition.propertyId]) };
}

function dropdownOptions(
  parameter: ActionParameterDefinition,
  records: PlatformObjectRecord[]
): ActionParameterOption[] {
  if (parameter.type === "object_ref" || parameter.type === "interface_ref") {
    return records.map((record) => ({
      value: record.objectId,
      label: record.displayName?.trim() || record.objectId,
      objectTypeId: record.objectTypeId,
      objectId: record.objectId
    }));
  }
  const propertyId = parameter.dropdown?.valuePropertyId;
  if (!propertyId) return [];
  const values = records.flatMap((record) => scalarValues(record.properties[propertyId]));
  return [...new Map(values.map((value) => [`${typeof value}:${String(value)}`, {
    value,
    label: String(value)
  }])).values()];
}

function objectReference(
  value: unknown,
  configuredObjectTypeId: string | undefined
): { objectTypeId: string; objectId: string } | null {
  if (typeof value === "string") {
    return value.trim() && configuredObjectTypeId
      ? { objectTypeId: configuredObjectTypeId, objectId: value.trim() }
      : null;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const objectId = text(record.objectId) ?? text(record.id);
  const objectTypeId = text(record.objectTypeId) ?? text(record.objectType) ?? configuredObjectTypeId;
  return objectId && objectTypeId ? { objectTypeId, objectId } : null;
}

function scalarValues(value: unknown): Array<string | number | boolean> {
  const values = Array.isArray(value) ? value : [value];
  return values.filter(scalar);
}

function scalar(value: unknown): value is string | number | boolean {
  return (typeof value === "string" && Boolean(value.trim()))
    || (typeof value === "number" && Number.isFinite(value))
    || typeof value === "boolean";
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function missingValue(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === "string" && !value.trim());
}

function dropdownRejected(parameterId: string): ActionParameterDropdownResult<true> {
  return {
    ok: false,
    status: 422,
    error: `Action parameter '${parameterId}' must be selected from its authorized filtered dropdown.`
  };
}
