import type { ActionParameterDefinition, ActionTypeDefinition } from "#shared/actions";

export const OPENAPPLY_PROFILE_ACTION_BINDINGS_ENV = "OPENAPPLY_PROFILE_ACTION_BINDINGS_JSON";

export interface OpenApplyWritableProperty {
  id: string;
  label: string;
  type: "string" | "number" | "boolean";
  required: boolean;
}

export interface OpenApplyProfileActionBinding {
  actionTypeId: string;
  title: string;
  projectId: string;
  sourceId: string;
  objectRef: string;
  objectTypeId: string;
  allowedGroups: string[];
  approvalGroups: string[];
  writableProperties: OpenApplyWritableProperty[];
  resourceId?: string;
  resourceType?: string;
  resourceName?: string;
}

export interface OpenApplyProjectActionBuildRequest {
  projectId: string;
  sourceId: string;
  sourceResourceId: string;
  sourceResourceType: string;
  sourceResourceName: string;
  resourceConfigJson: string;
  actionBindingsJson: string;
}

export function openApplyProfileActionTypes(
  env: NodeJS.ProcessEnv = process.env
): ActionTypeDefinition[] {
  return parseBindings(env[OPENAPPLY_PROFILE_ACTION_BINDINGS_ENV]).map(actionType);
}

/**
 * Builds tenant Action definitions from a project-owned configured source.
 * Project and source identity are supplied by the server and cannot be
 * overridden by the JSON stored in the source configuration.
 */
export function buildOpenApplyProjectActionTypes(
  request: OpenApplyProjectActionBuildRequest
): ActionTypeDefinition[] {
  const resources = parseWritebackResourceContracts(request.resourceConfigJson);
  const parsed: unknown = JSON.parse(request.actionBindingsJson);
  if (!Array.isArray(parsed)) throw new Error("OpenApply actionBindingsJson must be a JSON array.");
  const bindings = parsed.map((entry, index) => {
    if (isRecord(entry) && ["projectId", "sourceId", "resourceId", "resourceType"].some((key) => clean(entry[key]))) {
      throw new Error(`OpenApply project action binding ${index + 1} must not override server-owned project or source scope.`);
    }
    const binding = parseBinding({
      ...(isRecord(entry) ? entry : {}),
      projectId: request.projectId,
      sourceId: request.sourceId
    }, index);
    const match = /^resource:([a-z0-9._-]+)$/.exec(binding.objectRef);
    if (!match) {
      throw new Error(`OpenApply action binding ${index + 1} objectRef must use resource:<approved-resource-id>.`);
    }
    const resource = resources.get(match[1]!);
    if (!resource) {
      throw new Error(`OpenApply action binding ${index + 1} references an unapproved resource '${match[1]}'.`);
    }
    const missingContractFields = [
      ...(!resource.idField ? ["idField"] : []),
      ...(!resource.updatedAtField ? ["updatedAtField"] : []),
      ...(!resource.writebackPathTemplate ? ["writebackPathTemplate"] : []),
      ...(!resource.writebackFields.length ? ["writebackFields"] : [])
    ];
    if (missingContractFields.length) {
      throw new Error(`OpenApply resource '${resource.id}' cannot back an Action until ${missingContractFields.join(", ")} are configured.`);
    }
    const approved = new Set(resource.writebackFields);
    const unapproved = binding.writableProperties.map((property) => property.id).filter((id) => !approved.has(id));
    if (unapproved.length) {
      throw new Error(`OpenApply action binding ${index + 1} contains field(s) absent from resource '${resource.id}' writebackFields: ${unapproved.join(", ")}.`);
    }
    return {
      ...binding,
      resourceId: request.sourceResourceId,
      resourceType: request.sourceResourceType,
      resourceName: request.sourceResourceName
    };
  });
  if (!bindings.length) throw new Error("OpenApply actionBindingsJson must define at least one governed Action binding.");
  if (new Set(bindings.map((binding) => binding.actionTypeId)).size !== bindings.length) {
    throw new Error("OpenApply actionTypeId values must be unique.");
  }
  return bindings.map(actionType);
}

export function actionType(binding: OpenApplyProfileActionBinding): ActionTypeDefinition {
  const propertyParameters: ActionParameterDefinition[] = binding.writableProperties.map((property) => ({
    id: property.id,
    label: property.label,
    type: property.type,
    required: property.required,
    description: `Approved OpenApply field '${property.id}'.`
  }));
  return {
    id: binding.actionTypeId,
    version: "1.0.0",
    title: binding.title,
    description: "Propose an evidence-backed OpenApply profile update. Approval, immutable outbox evidence, revision revalidation, and the connector live-write gate are mandatory.",
    projectId: binding.projectId,
    ...(binding.resourceId ? { resourceId: binding.resourceId } : {}),
    ...(binding.resourceType ? { resourceType: binding.resourceType } : {}),
    ...(binding.resourceName ? { resourceName: binding.resourceName } : {}),
    projectBinding: {
      projectId: binding.projectId,
      ...(binding.resourceId ? { resourceId: binding.resourceId } : {}),
      ...(binding.resourceType ? { resourceType: binding.resourceType } : {}),
      ...(binding.resourceName ? { resourceName: binding.resourceName } : {}),
      source: "openapply-connector"
    },
    operation: "update",
    objectTypes: [binding.objectTypeId],
    ontology: {
      primaryObjectType: binding.objectTypeId,
      affectedObjectTypes: [binding.objectTypeId],
      effectObjectTypes: [binding.objectTypeId]
    },
    riskLevel: "high",
    executionMode: "executor_v0",
    approvalRequired: true,
    realWriteEnvironmentFlag: "OPENAPPLY_ENABLE_WRITEBACK",
    parameters: [{
      id: "record",
      label: "OpenApply profile",
      type: "object_ref",
      objectType: binding.objectTypeId,
      required: true,
      description: "The exact governed profile selected from the approved OpenApply snapshot."
    }, {
      id: "expectedRevision",
      label: "Expected revision",
      type: "string",
      required: true,
      description: "The source revision observed when this proposal was created."
    }, ...propertyParameters, {
      id: "evidenceReference",
      label: "Evidence reference",
      type: "string",
      required: true,
      description: "Communication, meeting, or reviewed staff evidence supporting this change."
    }],
    validationRules: [{
      id: "profile-and-revision-required",
      phase: "proposal",
      severity: "high",
      expression: "parameters.record != empty && parameters.expectedRevision != empty",
      message: "A governed OpenApply profile and its observed revision are required."
    }, {
      id: "evidence-required",
      phase: "approval",
      severity: "high",
      expression: "parameters.evidenceReference != empty",
      message: "Admissions evidence must be attached before approval.",
      requiredEvidence: ["parent_communication", "staff_review"]
    }],
    submissionCriteria: {
      logic: "all",
      conditions: [{
        id: "openapply-authorized-group",
        left: { source: "current_user", userAttribute: "group_ids" },
        operator: "includes_any",
        right: { source: "static", value: binding.allowedGroups }
      }],
      failureMessage: "OpenApply profile updates require membership in an approved admissions group."
    },
    effects: [{
      id: "update-openapply-profile",
      kind: "update",
      target: binding.objectTypeId,
      targetObjectTypeId: binding.objectTypeId,
      objectParameterId: "record",
      description: "Updates only fields declared in the tenant-approved OpenApply action binding.",
      propertyMappings: binding.writableProperties.map((property) => ({
        propertyId: property.id,
        value: { source: "parameter", parameterId: property.id }
      }))
    }],
    requiredToolboxes: [],
    authorization: {
      allowedGroups: binding.allowedGroups,
      approvalGroups: binding.approvalGroups,
      notes: [
        "The proposer and approver are recorded by the platform Action service.",
        "Connector writeback remains disabled unless OPENAPPLY_ENABLE_WRITEBACK=true."
      ]
    },
    executor: {
      name: "data_connection_writeback",
      supported: true,
      notes: [
        "Execution uses the platform Data Connection dry-run and immutable Action outbox.",
        "The OpenApply connector revalidates the source revision immediately before PATCH."
      ],
      dataConnection: {
        sourceTypeId: "openapply-public-api",
        sourceId: binding.sourceId,
        objectRef: binding.objectRef,
        action: "update",
        objectStorageVersion: "osv2",
        recordIdParameterId: "record",
        expectedRevisionParameterId: "expectedRevision"
      }
    },
    guardrails: [
      "Never write a field absent from the tenant-approved connector resource contract.",
      "Block stale proposals when the OpenApply revision has changed.",
      "Require staff approval and a non-empty evidence reference before execution."
    ]
  };
}

function parseBindings(value: string | undefined): OpenApplyProfileActionBinding[] {
  if (!value?.trim()) return [];
  const parsed: unknown = JSON.parse(value);
  if (!Array.isArray(parsed)) throw new Error(`${OPENAPPLY_PROFILE_ACTION_BINDINGS_ENV} must be a JSON array.`);
  const bindings = parsed.map((entry, index) => parseBinding(entry, index));
  if (new Set(bindings.map((binding) => binding.actionTypeId)).size !== bindings.length) {
    throw new Error("OpenApply actionTypeId values must be unique.");
  }
  return bindings;
}

function parseBinding(value: unknown, index: number): OpenApplyProfileActionBinding {
  if (!isRecord(value)) throw new Error(`OpenApply action binding ${index + 1} must be an object.`);
  const required = (field: string): string => {
    const selected = clean(value[field]);
    if (!selected) throw new Error(`OpenApply action binding ${index + 1} requires ${field}.`);
    return selected;
  };
  const writableProperties = Array.isArray(value.writableProperties)
    ? value.writableProperties.map((property, propertyIndex) => parseProperty(property, index, propertyIndex))
    : [];
  if (!writableProperties.length) throw new Error(`OpenApply action binding ${index + 1} requires writableProperties.`);
  if (new Set(writableProperties.map((property) => property.id)).size !== writableProperties.length) {
    throw new Error(`OpenApply action binding ${index + 1} writable property ids must be unique.`);
  }
  if (stringArray(value.allowedRoles).length || stringArray(value.approvalRoles).length) {
    throw new Error(`OpenApply action binding ${index + 1} uses retired role-based Action controls; migrate to allowedGroups and approvalGroups.`);
  }
  const allowedGroups = stringArray(value.allowedGroups);
  const approvalGroups = stringArray(value.approvalGroups);
  if (!allowedGroups.length || !approvalGroups.length) {
    throw new Error(`OpenApply action binding ${index + 1} requires allowedGroups and approvalGroups.`);
  }
  return {
    actionTypeId: safeId(required("actionTypeId")),
    title: required("title"),
    projectId: required("projectId"),
    sourceId: required("sourceId"),
    objectRef: required("objectRef"),
    objectTypeId: required("objectTypeId"),
    allowedGroups,
    approvalGroups,
    writableProperties
  };
}

function parseProperty(value: unknown, bindingIndex: number, propertyIndex: number): OpenApplyWritableProperty {
  if (!isRecord(value)) throw new Error(`OpenApply action binding ${bindingIndex + 1} property ${propertyIndex + 1} must be an object.`);
  const id = clean(value.id);
  const label = clean(value.label);
  const type = clean(value.type);
  if (!id || !label || !["string", "number", "boolean"].includes(type ?? "")) {
    throw new Error(`OpenApply action binding ${bindingIndex + 1} property ${propertyIndex + 1} requires id, label and a supported type.`);
  }
  return { id, label, type: type as OpenApplyWritableProperty["type"], required: value.required === true };
}

interface OpenApplyWritebackResourceContract {
  id: string;
  idField?: string;
  updatedAtField?: string;
  writebackPathTemplate?: string;
  writebackFields: string[];
}

function parseWritebackResourceContracts(value: string): Map<string, OpenApplyWritebackResourceContract> {
  const parsed: unknown = JSON.parse(value);
  if (!Array.isArray(parsed)) throw new Error("OpenApply resourceConfigJson must be a JSON array.");
  const resources = parsed.map((entry, index): OpenApplyWritebackResourceContract => {
    if (!isRecord(entry)) throw new Error(`OpenApply resource contract ${index + 1} must be an object.`);
    const id = clean(entry.id);
    const name = clean(entry.name);
    const path = clean(entry.path);
    if (!id || !name || !path) throw new Error(`OpenApply resource contract ${index + 1} requires id, name and path.`);
    if (path.includes("://")) throw new Error(`OpenApply resource contract ${index + 1} path must be relative to the approved tenant origin.`);
    const normalizedId = id.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
    if (!normalizedId) throw new Error(`OpenApply resource contract ${index + 1} has an invalid id.`);
    const writebackFields = stringArray(entry.writebackFields);
    const writebackPathTemplate = clean(entry.writebackPathTemplate);
    if (writebackPathTemplate && (writebackPathTemplate.includes("://") || !writebackPathTemplate.includes("{id}"))) {
      throw new Error(`OpenApply resource contract ${index + 1} writebackPathTemplate must be relative and contain {id}.`);
    }
    return {
      id: normalizedId,
      ...(clean(entry.idField) ? { idField: clean(entry.idField) } : {}),
      ...(clean(entry.updatedAtField) ? { updatedAtField: clean(entry.updatedAtField) } : {}),
      ...(writebackPathTemplate ? { writebackPathTemplate } : {}),
      writebackFields
    };
  });
  if (new Set(resources.map((resource) => resource.id)).size !== resources.length) {
    throw new Error("OpenApply resource ids must be unique.");
  }
  return new Map(resources.map((resource) => [resource.id, resource]));
}

function safeId(value: string): string {
  if (!/^[a-z][a-z0-9._-]*$/.test(value)) throw new Error(`OpenApply actionTypeId '${value}' is invalid.`);
  return value;
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value.flatMap((entry) => clean(entry) ? [clean(entry)!] : [])));
}

function clean(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
