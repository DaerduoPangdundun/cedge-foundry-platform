import type {
  ActionInterfaceExecutionResolution,
  WriteExecutionOutboxRecord,
  WriteExecutorDryRunResult,
  WriteExecutorExecutionResult,
  WriteProposalRecord
} from "#shared/actions";
import type {
  DataConnectionRegistryResponse,
  DataConnectionWriteBackRequest
} from "#shared/data-connection";
import type {
  OntologyInterfaceDefinition,
  OntologyObjectTypeDefinition,
  OntologyRegistryResponse,
  OntologySourceMappingDefinition
} from "#shared/ontology";
import type { PlatformOntologyService } from "../../core/runtime/platform_runtime_services.js";
import type { DataConnectionService } from "../../data_connection/service_contract.js";
import type {
  PlatformGovernedWriteExecutor,
  PlatformGovernedWriteExecutorReadiness
} from "../proposals/write_proposal_service.js";
import {
  interfaceActionLinkBacking,
  objectTypeImplementsActionInterface,
  resolveInterfaceActionLinks,
  type InterfaceActionLinkReference,
  type ResolvedInterfaceActionLink
} from "../validation/action_interface_link_resolution.js";
import { resolveInterfaceActionPropertyMappings } from "../validation/action_interface_property_resolution.js";

const EXECUTOR_NAME = "interface_data_connection_writeback";
const PREVIEW_KIND = "action_interface_data_connection_writeback";
const CURRENT_OBJECT_EDIT_MAX_BYTES = 3 * 1024 * 1024;

interface InterfaceWritePreview {
  kind: typeof PREVIEW_KIND;
  resolution: {
    effectId: string;
    interfaceId: string;
    operation: "create" | "update" | "delete" | "create_link" | "delete_link";
    concreteObjectTypeId: string;
    concreteObjectId?: string;
    concreteTargetObjectTypeId?: string;
    concreteTargetObjectId?: string;
    linkConstraintId?: string;
    propertyMappings?: ActionInterfaceExecutionResolution["propertyMappings"];
  };
  source?: {
    mappingId: string;
    sourceId: string;
    sourceTypeId: string;
    objectRef: string;
    propertyFields: Record<string, string>;
  };
  request?: DataConnectionWriteBackRequest;
  linkWrites?: InterfaceLinkWritePreview[];
}

interface InterfaceLinkWritePreview {
  linkTypeId: string;
  direction?: ResolvedInterfaceActionLink["direction"];
  backingObjectTypeId: string;
  backingObjectId?: string;
  sourcePropertyId: string;
  targetPropertyId: string;
  source: NonNullable<InterfaceWritePreview["source"]>;
  request: DataConnectionWriteBackRequest;
}

interface ResolvedInterfaceWrite {
  preview?: InterfaceWritePreview;
  blockers: string[];
  warnings: string[];
}

export function createInterfaceDataConnectionActionExecutor(options: {
  ontology: Pick<PlatformOntologyService, "registry">;
  dataConnection: Pick<DataConnectionService, "registry" | "writeBackRecords">;
}): PlatformGovernedWriteExecutor {
  return {
    name: EXECUTOR_NAME,
    readiness: proposalReadiness,
    dryRun: async (proposal) => buildDryRun(proposal, options),
    execute: async (outbox, executionOptions) => executeWrite(outbox, options, executionOptions)
  };
}

function proposalReadiness(
  proposal: WriteProposalRecord
): PlatformGovernedWriteExecutorReadiness {
  const blockers = structuralBlockers(proposal);
  return {
    blockers,
    warnings: [],
    checks: blockers.length ? [] : [
      "Verified immutable Interface implementation resolution.",
      "Interface execution will revalidate the project Ontology and governed source mapping."
    ]
  };
}

async function buildDryRun(
  proposal: WriteProposalRecord,
  options: {
    ontology: Pick<PlatformOntologyService, "registry">;
    dataConnection: Pick<DataConnectionService, "registry" | "writeBackRecords">;
  }
): Promise<WriteExecutorDryRunResult> {
  const checkedAt = new Date().toISOString();
  const resolution = await resolveProposalWrite(proposal, options);
  if (!resolution.preview || resolution.blockers.length) {
    return dryRunResult(proposal.operation, checkedAt, resolution.blockers, resolution.warnings);
  }
  return {
    ok: true,
    checkedAt,
    executorName: EXECUTOR_NAME,
    operation: proposal.operation,
    method: "POST",
    endpoint: "data-connection/writeback-records",
    payloadPreview: resolution.preview,
    blockers: [],
    warnings: resolution.warnings,
    realWriteEnabled: false,
    mutationSubmitted: false
  };
}

async function resolveProposalWrite(
  proposal: WriteProposalRecord,
  options: {
    ontology: Pick<PlatformOntologyService, "registry">;
    dataConnection: Pick<DataConnectionService, "registry" | "writeBackRecords">;
  }
): Promise<ResolvedInterfaceWrite> {
  const blockers = structuralBlockers(proposal);
  const warnings: string[] = [];
  if (blockers.length) return { blockers, warnings };
  if (!options.dataConnection.writeBackRecords) {
    return {
      blockers: ["Data Connection service does not expose governed writeBackRecords."],
      warnings
    };
  }
  const resolution = proposal.interfaceResolutions![0]!;
  const action = proposal.actions[0]!;
  const ontology = options.ontology.registry({
    scope: "project",
    organizationId: proposal.organizationId,
    spaceId: proposal.spaceId,
    projectId: proposal.projectId,
    resourceId: proposal.resourceId,
    resourceType: proposal.resourceType
  });
  const dataConnection = await options.dataConnection.registry({
    projectId: proposal.projectId,
    resourceId: proposal.resourceId,
    resourceType: proposal.resourceType,
    actor: proposal.requestedBy,
    organizationId: proposal.organizationId,
    spaceId: proposal.spaceId,
    sourceAccessMode: "operate"
  });
  if (resolution.operation === "create_link" || resolution.operation === "delete_link") {
    return resolveLinkWrites(proposal, resolution, ontology, dataConnection);
  }
  const bound = resolveCurrentBinding(
    resolution,
    action.payloadPreview,
    ontology,
    dataConnection,
    proposal.branchContext?.branchName
  );
  blockers.push(...bound.blockers);
  if (!bound.objectType || !bound.mapping || !bound.sourceId || !bound.sourceTypeId || blockers.length) {
    return { blockers, warnings };
  }
  const fields = resolution.operation === "delete"
    ? {}
    : sourceFields(
        action.payloadPreview as Record<string, unknown>,
        bound.objectType,
        bound.mapping,
        resolution.operation,
        blockers
      );
  if (blockers.length) return { blockers, warnings };
  const propertyFields = Object.fromEntries(
    bound.mapping.fields.flatMap((field) =>
      field.targetPropertyId ? [[field.targetPropertyId, field.sourceField]] : []
    )
  );
  return {
    preview: {
      kind: PREVIEW_KIND,
      resolution: {
        effectId: resolution.effectId,
        interfaceId: resolution.interfaceId,
        operation: resolution.operation as "create" | "update" | "delete",
        concreteObjectTypeId: resolution.concreteObjectTypeId!,
        ...(resolution.concreteObjectId ? { concreteObjectId: resolution.concreteObjectId } : {}),
        ...(resolution.operation !== "delete" ? { propertyMappings: structuredClone(resolution.propertyMappings) } : {})
      },
      source: {
        mappingId: bound.mapping.id,
        sourceId: bound.sourceId,
        sourceTypeId: bound.sourceTypeId,
        objectRef: bound.mapping.entityId,
        propertyFields
      },
      request: {
        sourceTypeId: bound.sourceTypeId,
        idempotencyKey: `action-proposal:${proposal.proposalId}`,
        objectRef: bound.mapping.entityId,
        action: resolution.operation as "create" | "update" | "delete",
        records: [{
          ...(resolution.operation === "update" || resolution.operation === "delete"
            ? { recordId: resolution.concreteObjectId }
            : {}),
          fields
        }],
        dryRun: false,
        justification: proposal.rationale,
        requestedBy: proposal.requestedBy,
        projectId: proposal.projectId,
        resourceId: proposal.resourceId,
        resourceType: proposal.resourceType,
        organizationId: proposal.organizationId,
        spaceId: proposal.spaceId,
        ...(proposal.branchContext ? { branchName: proposal.branchContext.branchName } : {})
      }
    },
    blockers,
    warnings
  };
}

function structuralBlockers(proposal: WriteProposalRecord): string[] {
  const blockers: string[] = [];
  if (proposal.executorBinding?.name !== EXECUTOR_NAME
    || proposal.executorBinding.supported !== true) {
    blockers.push(`Action requires a supported ${EXECUTOR_NAME} executor binding.`);
  }
  if (!proposal.organizationId || !proposal.spaceId || !proposal.projectId || !proposal.requestedBy) {
    blockers.push("Interface execution requires explicit project, tenant, and actor scope.");
  }
  if (proposal.interfaceResolutions?.length !== 1 || proposal.actions.length !== 1) {
    blockers.push("Interface execution currently requires exactly one resolved Interface effect.");
    return blockers;
  }
  const resolution = proposal.interfaceResolutions[0]!;
  if (
    resolution.operation !== "create"
    && resolution.operation !== "update"
    && resolution.operation !== "delete"
    && resolution.operation !== "create_link"
    && resolution.operation !== "delete_link"
  ) {
    blockers.push(
      `Interface operation '${resolution.operation}' has no production Data Connection executor.`
    );
  }
  if (!resolution.concreteObjectTypeId) {
    blockers.push("Interface execution has no concrete object type resolution.");
  }
  if (
    (resolution.operation === "update" || resolution.operation === "delete")
    && !resolution.concreteObjectId
  ) {
    blockers.push(`Interface ${resolution.operation} has no concrete object identity.`);
  }
  if (
    (resolution.operation === "create_link" || resolution.operation === "delete_link")
    && (
      !resolution.concreteObjectId
      || !resolution.concreteTargetObjectTypeId
      || !resolution.concreteTargetObjectId
      || !resolution.concreteLinkBackings?.length
    )
  ) {
    blockers.push(`Interface ${resolution.operation} has no authoritative backing-link resolution.`);
  }
  if (
    resolution.operation === "delete_link"
    && resolution.concreteLinkBackings?.some((backing) => !backing.backingObjectId)
  ) {
    blockers.push("Interface delete_link has a backing link without an authoritative object identity.");
  }
  if (proposal.actions[0]?.id !== resolution.effectId) {
    blockers.push("Interface execution resolution does not match the immutable proposal action.");
  }
  if (
    resolution.operation !== "delete"
    && resolution.operation !== "create_link"
    && resolution.operation !== "delete_link"
    && !isRecord(proposal.actions[0]?.payloadPreview)
  ) {
    blockers.push("Interface execution has no concrete property payload.");
  }
  return blockers;
}

function resolveLinkWrites(
  proposal: WriteProposalRecord,
  resolution: ActionInterfaceExecutionResolution,
  ontology: OntologyRegistryResponse,
  dataConnection: DataConnectionRegistryResponse
): ResolvedInterfaceWrite {
  const blockers: string[] = [];
  const warnings: string[] = [];
  const linkWrites: InterfaceLinkWritePreview[] = [];
  const backings = resolution.concreteLinkBackings ?? [];
  const current = currentInterfaceLinkSelection(ontology, resolution, backings.map((backing) => backing.linkTypeId));
  if (!current.ok) return { blockers: [current.error], warnings };
  for (const backing of backings) {
    const link = current.links.get(backing.linkTypeId);
    if (!link || !sameInterfaceLinkBacking(link, backing)) {
      blockers.push(`Backing-object mapping for Interface link '${backing.linkTypeId}' changed after submission.`);
      continue;
    }
    const objectType = ontology.objectTypes.find((candidate) =>
      candidate.id === backing.backingObjectTypeId
    );
    if (!objectType
      || !objectType.properties.some((property) => property.id === backing.sourcePropertyId)
      || !objectType.properties.some((property) => property.id === backing.targetPropertyId)) {
      blockers.push(`Interface link '${backing.linkTypeId}' has no valid backing object schema.`);
      continue;
    }
    if (objectType.sourceBlueprint?.manualEditsAllowed !== true) {
      blockers.push(`Backing object type '${objectType.id}' does not allow governed manual edits.`);
      continue;
    }
    const candidates = ontology.sourceMappings.filter((mapping) =>
      mapping.targetObjectTypeId === objectType.id
      && (mapping.status === "active" || mapping.status === "ready")
    ).flatMap((mapping) => {
      const source = dataConnection.sources.find((candidate) => candidate.id === mapping.sourceId);
      const sourceType = dataConnection.sourceTypes?.find((candidate) => candidate.id === source?.kind);
      return source
        && source.status === "ready"
        && source.objectRefs?.includes(mapping.entityId)
      && sourceType?.capabilities.includes("governed_writeback")
      && sourceType.capabilities.includes("governed_link_writeback")
      && (!proposal.branchContext
        || sourceType.capabilities.includes("governed_branch_writeback"))
      && (resolution.operation !== "delete_link"
          || sourceType.capabilities.includes("governed_delete"))
        ? [{ mapping, sourceId: source.id, sourceTypeId: sourceType.id }]
        : [];
    });
    if (candidates.length !== 1) {
      blockers.push(
        proposal.branchContext
          ? `Backing object type '${objectType.id}' must resolve to exactly one active governed_link_writeback source mapping with governed_branch_writeback; found ${candidates.length}.`
          : `Backing object type '${objectType.id}' must resolve to exactly one active governed_link_writeback source mapping; found ${candidates.length}.`
      );
      continue;
    }
    const candidate = candidates[0]!;
    const sourceField = candidate.mapping.fields.find((field) =>
      field.targetPropertyId === backing.sourcePropertyId
    )?.sourceField;
    const targetField = candidate.mapping.fields.find((field) =>
      field.targetPropertyId === backing.targetPropertyId
    )?.sourceField;
    if (!sourceField || !targetField || sourceField === targetField) {
      blockers.push(`Backing object type '${objectType.id}' has incomplete endpoint field mappings.`);
      continue;
    }
    const propertyFields = {
      [backing.sourcePropertyId]: sourceField,
      [backing.targetPropertyId]: targetField
    };
    linkWrites.push({
      linkTypeId: backing.linkTypeId,
      direction: link.direction,
      backingObjectTypeId: backing.backingObjectTypeId,
      ...(backing.backingObjectId ? { backingObjectId: backing.backingObjectId } : {}),
      sourcePropertyId: backing.sourcePropertyId,
      targetPropertyId: backing.targetPropertyId,
      source: {
        mappingId: candidate.mapping.id,
        sourceId: candidate.sourceId,
        sourceTypeId: candidate.sourceTypeId,
        objectRef: candidate.mapping.entityId,
        propertyFields
      },
      request: {
        sourceTypeId: candidate.sourceTypeId,
        idempotencyKey: `action-proposal:${proposal.proposalId}:link:${backing.linkTypeId}`,
        objectRef: candidate.mapping.entityId,
        action: resolution.operation === "create_link" ? "create" : "delete",
        records: [{
          ...(resolution.operation === "delete_link"
            ? { recordId: backing.backingObjectId }
            : {}),
          fields: resolution.operation === "create_link"
            ? {
                [sourceField]: resolution.concreteObjectId,
                [targetField]: resolution.concreteTargetObjectId
              }
            : {}
        }],
        dryRun: false,
        justification: proposal.rationale,
        requestedBy: proposal.requestedBy,
        projectId: proposal.projectId,
        resourceId: proposal.resourceId,
        resourceType: proposal.resourceType,
        organizationId: proposal.organizationId,
        spaceId: proposal.spaceId,
        ...(proposal.branchContext ? { branchName: proposal.branchContext.branchName } : {})
      }
    });
  }
  if (linkWrites.length !== backings.length) {
    return { blockers, warnings };
  }
  return {
    preview: {
      kind: PREVIEW_KIND,
      resolution: {
        effectId: resolution.effectId,
        interfaceId: resolution.interfaceId,
        operation: resolution.operation as "create_link" | "delete_link",
        concreteObjectTypeId: resolution.concreteObjectTypeId!,
        concreteObjectId: resolution.concreteObjectId,
        concreteTargetObjectTypeId: resolution.concreteTargetObjectTypeId,
        concreteTargetObjectId: resolution.concreteTargetObjectId,
        ...(resolution.linkConstraintId ? { linkConstraintId: resolution.linkConstraintId } : {})
      },
      linkWrites
    },
    blockers,
    warnings
  };
}

function currentInterfaceLinkSelection(
  ontology: OntologyRegistryResponse,
  reference: InterfaceActionLinkReference,
  expectedIds: string[]
): { ok: true; links: Map<string, ResolvedInterfaceActionLink> } | { ok: false; error: string } {
  // Older proposals did not persist a constraint identifier and only resolved forward links.
  const expected = new Set(expectedIds);
  const selection = reference.linkConstraintId
    ? resolveInterfaceActionLinks(ontology, reference)
    : { ok: true as const, links: ontology.links
      .filter((link) => expected.has(link.id) && link.implemented
        && link.from === reference.concreteObjectTypeId && link.to === reference.concreteTargetObjectTypeId)
      .map((link) => ({ link, direction: "forward" as const })) };
  const message = "The concrete Interface link selection changed. Submit the action again against the current Ontology.";
  if (!selection.ok) return { ok: false, error: `${message} ${selection.error}` };
  const links = new Map(selection.links.map((item) => [item.link.id, item]));
  if (links.size !== selection.links.length || expected.size !== expectedIds.length
    || links.size !== expected.size || expectedIds.some((id) => !links.has(id))) {
    return { ok: false, error: message };
  }
  return { ok: true, links };
}

function sameInterfaceLinkBacking(
  link: ResolvedInterfaceActionLink,
  approved: Pick<InterfaceLinkWritePreview, "backingObjectTypeId" | "sourcePropertyId" | "targetPropertyId">
): boolean {
  const backing = interfaceActionLinkBacking(link);
  return backing?.backingObjectTypeId === approved.backingObjectTypeId
    && backing.sourcePropertyId === approved.sourcePropertyId
    && backing.targetPropertyId === approved.targetPropertyId;
}

function resolveCurrentBinding(
  resolution: ActionInterfaceExecutionResolution,
  payload: unknown,
  ontology: OntologyRegistryResponse,
  dataConnection: DataConnectionRegistryResponse,
  branchName?: string
): {
  objectType?: OntologyObjectTypeDefinition;
  mapping?: OntologySourceMappingDefinition;
  sourceId?: string;
  sourceTypeId?: string;
  blockers: string[];
} {
  const blockers: string[] = [];
  const objectType = ontology.objectTypes.find((candidate) =>
    candidate.id === resolution.concreteObjectTypeId
  );
  const ontologyInterface = ontology.interfaces?.find((candidate) =>
    candidate.id === resolution.interfaceId
  );
  if (!objectType || !ontologyInterface
    || !objectTypeImplementsActionInterface(objectType, ontologyInterface)) {
    return {
      blockers: [
        `Concrete object type '${resolution.concreteObjectTypeId ?? "unresolved"}' is no longer a consistent implementation of '${resolution.interfaceId}'.`
      ]
    };
  }
  if (objectType.sourceBlueprint?.manualEditsAllowed !== true) {
    blockers.push(`Ontology object type '${objectType.id}' does not allow governed manual edits.`);
  }
  if (resolution.operation !== "delete") {
    const issue = interfacePropertyMappingIssue(ontology, ontologyInterface, objectType, resolution.propertyMappings);
    if (issue) blockers.push(issue);
  }
  if (resolution.operation !== "delete" && !isRecord(payload)) {
    blockers.push("Interface action payload is not an object.");
  } else if (isRecord(payload)) {
    const permittedConcreteProperties = new Set(
      resolution.propertyMappings.map((mapping) => mapping.objectPropertyId)
    );
    for (const propertyId of Object.keys(payload)) {
      if (!permittedConcreteProperties.has(propertyId)) {
        blockers.push(
          `Interface action payload contains concrete property '${propertyId}' outside its immutable shared-property resolution.`
        );
      }
    }
  }
  const candidates = ontology.sourceMappings.filter((mapping) =>
    mapping.targetObjectTypeId === objectType.id
    && (mapping.status === "active" || mapping.status === "ready")
  ).flatMap((mapping) => {
    const source = dataConnection.sources.find((candidate) => candidate.id === mapping.sourceId);
    const sourceType = dataConnection.sourceTypes?.find((candidate) => candidate.id === source?.kind);
    return source
      && source.status === "ready"
      && source.objectRefs?.includes(mapping.entityId)
      && sourceType?.capabilities.includes("governed_writeback")
      && (!branchName || sourceType.capabilities.includes("governed_branch_writeback"))
      && (resolution.operation !== "delete"
        || sourceType.capabilities.includes("governed_delete"))
      ? [{ mapping, sourceId: source.id, sourceTypeId: sourceType.id }]
      : [];
  });
  if (candidates.length !== 1) {
    blockers.push(
      branchName
        ? `Ontology object type '${objectType.id}' must resolve to exactly one active governed_writeback source mapping with governed_branch_writeback; found ${candidates.length}.`
        : `Ontology object type '${objectType.id}' must resolve to exactly one active governed_writeback source mapping; found ${candidates.length}.`
    );
    return { objectType, blockers };
  }
  return {
    objectType,
    mapping: candidates[0]!.mapping,
    sourceId: candidates[0]!.sourceId,
    sourceTypeId: candidates[0]!.sourceTypeId,
    blockers
  };
}

function interfacePropertyMappingIssue(
  ontology: OntologyRegistryResponse,
  ontologyInterface: OntologyInterfaceDefinition,
  objectType: OntologyObjectTypeDefinition,
  expected: ActionInterfaceExecutionResolution["propertyMappings"]
): string | undefined {
  const current = resolveInterfaceActionPropertyMappings(
    ontology, ontologyInterface, objectType, expected.map((mapping) => mapping.interfacePropertyId)
  );
  const message = "Interface property mapping changed. Submit the action again against the current Ontology.";
  if (!current.ok) return `${message} ${current.error}`;
  return current.mappings.some((mapping, index) => mapping.objectPropertyId !== expected[index]?.objectPropertyId)
    ? message
    : undefined;
}

function sourceFields(
  properties: Record<string, unknown>,
  objectType: OntologyObjectTypeDefinition,
  mapping: OntologySourceMappingDefinition,
  operation: ActionInterfaceExecutionResolution["operation"],
  blockers: string[]
): Record<string, unknown> {
  if (operation === "update" && Object.hasOwn(properties, objectType.primaryKey)) {
    blockers.push(`Interface update cannot modify primary key '${objectType.primaryKey}'.`);
  }
  if (operation === "create" && missingValue(properties[objectType.primaryKey])) {
    blockers.push(`Interface create requires concrete primary key '${objectType.primaryKey}'.`);
  }
  const fields: Record<string, unknown> = {};
  for (const [propertyId, value] of Object.entries(properties)) {
    if (!objectType.properties.some((property) => property.id === propertyId)) {
      blockers.push(`Interface action references unknown concrete property '${propertyId}'.`);
      continue;
    }
    const field = mapping.fields.find((candidate) => candidate.targetPropertyId === propertyId);
    if (!field) {
      blockers.push(
        `Interface action property '${propertyId}' has no active source field mapping.`
      );
      continue;
    }
    fields[field.sourceField] = structuredClone(value);
  }
  if (Buffer.byteLength(JSON.stringify(fields), "utf8") > CURRENT_OBJECT_EDIT_MAX_BYTES) {
    blockers.push(
      `Interface object edit exceeds the ${CURRENT_OBJECT_EDIT_MAX_BYTES.toLocaleString("en-US")} byte object edit limit.`
    );
  }
  return fields;
}

async function executeWrite(
  outbox: WriteExecutionOutboxRecord,
  options: {
    ontology: Pick<PlatformOntologyService, "registry">;
    dataConnection: Pick<DataConnectionService, "registry" | "writeBackRecords">;
  },
  executionOptions?: { signal?: AbortSignal }
): Promise<WriteExecutorExecutionResult> {
  const executedAt = new Date().toISOString();
  const preview = parsedPreview(outbox.executorDryRun?.payloadPreview);
  const blockers = preview ? await currentPreviewBlockers(outbox, preview, options) : [
    "Action outbox has no valid immutable Interface Data Connection dry-run payload."
  ];
  if (!options.dataConnection.writeBackRecords) {
    blockers.push("Data Connection service does not expose governed writeBackRecords.");
  }
  if (!preview || blockers.length || !options.dataConnection.writeBackRecords) {
    return executionFailure(outbox, executedAt, blockers, false, false);
  }
  if (executionOptions?.signal?.aborted) {
    return executionFailure(
      outbox,
      executedAt,
      ["Interface Action was cancelled before Data Connection submission."],
      false,
      true
    );
  }
  if (
    preview.resolution.operation === "create_link"
    || preview.resolution.operation === "delete_link"
  ) {
    return executeLinkWrites(outbox, preview, options, executionOptions);
  }
  try {
    const response = await options.dataConnection.writeBackRecords({
      ...preview.request!,
      idempotencyKey: `action-outbox:${outbox.outboxId}`,
      dryRun: false,
      requestedBy: outbox.requestedBy,
      projectId: outbox.projectId,
      resourceId: outbox.resourceId,
      resourceType: outbox.resourceType,
      organizationId: outbox.organizationId,
      spaceId: outbox.spaceId,
      ...(outbox.branchContext ? { branchName: outbox.branchContext.branchName } : {})
    });
    const responseBlockers = response.connector.writes.flatMap((write) => write.blockers).filter(Boolean);
    const completed = response.ok
      && response.summary.dryRun === false
      && response.summary.completed === response.summary.requested
      && response.summary.blocked === 0;
    const createdObjectId = completed && preview.resolution.operation === "create"
      ? response.connector.writes[0]?.recordId?.trim()
      : undefined;
    const missingCreatedObjectId = completed
      && preview.resolution.operation === "create"
      && !createdObjectId;
    const executed = completed && !missingCreatedObjectId;
    return {
      ok: executed,
      executed,
      executedAt,
      executorName: EXECUTOR_NAME,
      operation: outbox.operation,
      mutationSubmitted: true,
      retryable: missingCreatedObjectId,
      blockers: executed
        ? []
        : missingCreatedObjectId
          ? ["Data Connection completed the Interface create without returning an authoritative object ID."]
          : responseBlockers.length
            ? responseBlockers
            : ["Data Connection did not complete the Interface object mutation."],
      warnings: [],
      ...(executed && createdObjectId
        ? {
            createdObjects: [{
              editId: preview.resolution.effectId,
              objectTypeId: preview.resolution.concreteObjectTypeId,
              objectId: createdObjectId
            }]
          }
        : {}),
      responsePreview: {
        proposalId: response.proposal.proposalId,
        operationId: response.operation.operationId,
        summary: response.summary,
        ...(createdObjectId ? { createdObjectId } : {})
      }
    };
  } catch (error) {
    return executionFailure(
      outbox,
      executedAt,
      [error instanceof Error ? error.message : String(error)],
      true,
      true,
      ["Retry must reuse the stable Interface Action outbox idempotency identity."]
    );
  }
}

async function currentPreviewBlockers(
  outbox: WriteExecutionOutboxRecord,
  preview: InterfaceWritePreview,
  options: {
    ontology: Pick<PlatformOntologyService, "registry">;
    dataConnection: Pick<DataConnectionService, "registry" | "writeBackRecords">;
  }
): Promise<string[]> {
  if (
    preview.resolution.operation === "create_link"
    || preview.resolution.operation === "delete_link"
  ) {
    return currentLinkPreviewBlockers(outbox, preview, options);
  }
  const blockers: string[] = [];
  if (outbox.executorBinding?.name !== EXECUTOR_NAME) {
    blockers.push("Action outbox has no Interface Data Connection executor binding.");
  }
  for (const key of ["projectId", "resourceId", "resourceType", "organizationId", "spaceId"] as const) {
    if ((preview.request?.[key] ?? "") !== (outbox[key] ?? "")) {
      blockers.push(`Action outbox scope '${key}' changed after dry-run.`);
    }
  }
  if ((preview.request?.branchName ?? "") !== (outbox.branchContext?.branchName ?? "")) {
    blockers.push("Action outbox branch identity changed after dry-run.");
  }
  const ontology = options.ontology.registry({
    scope: "project",
    organizationId: outbox.organizationId,
    spaceId: outbox.spaceId,
    projectId: outbox.projectId,
    resourceId: outbox.resourceId,
    resourceType: outbox.resourceType
  });
  const objectType = ontology.objectTypes.find((candidate) =>
    candidate.id === preview.resolution.concreteObjectTypeId
  );
  const ontologyInterface = ontology.interfaces?.find((candidate) =>
    candidate.id === preview.resolution.interfaceId
  );
  const mapping = ontology.sourceMappings.find((candidate) =>
    candidate.id === preview.source?.mappingId
  );
  if (!objectType || !ontologyInterface || !objectTypeImplementsActionInterface(objectType, ontologyInterface)) {
    blockers.push("The concrete Interface implementation changed after dry-run.");
  } else if (preview.resolution.propertyMappings) {
    const issue = interfacePropertyMappingIssue(ontology, ontologyInterface, objectType, preview.resolution.propertyMappings);
    if (issue) blockers.push(issue);
  }
  if (!mapping
    || mapping.targetObjectTypeId !== preview.resolution.concreteObjectTypeId
    || mapping.sourceId !== preview.source?.sourceId
    || mapping.entityId !== preview.source?.objectRef
    || (mapping.status !== "active" && mapping.status !== "ready")) {
    blockers.push("The governed Ontology source mapping changed after dry-run.");
  } else {
    const currentPropertyFields = Object.fromEntries(mapping.fields.flatMap((field) =>
      field.targetPropertyId ? [[field.targetPropertyId, field.sourceField]] : []
    ));
    if (JSON.stringify(currentPropertyFields) !== JSON.stringify(preview.source?.propertyFields)) {
      blockers.push("The governed Ontology field mapping changed after dry-run.");
    }
  }
  const dataConnection = await options.dataConnection.registry({
    projectId: outbox.projectId,
    resourceId: outbox.resourceId,
    resourceType: outbox.resourceType,
    actor: outbox.requestedBy,
    organizationId: outbox.organizationId,
    spaceId: outbox.spaceId,
    sourceAccessMode: "operate"
  });
  const source = dataConnection.sources.find((candidate) => candidate.id === preview.source?.sourceId);
  const sourceType = dataConnection.sourceTypes?.find((candidate) =>
    candidate.id === preview.source?.sourceTypeId
  );
  if (!source
    || source.kind !== preview.source?.sourceTypeId
    || source.status !== "ready"
    || !source.objectRefs?.includes(preview.source.objectRef)
    || !sourceType?.capabilities.includes("governed_writeback")
    || (outbox.branchContext
      && !sourceType?.capabilities.includes("governed_branch_writeback"))
    || (preview.resolution.operation === "delete"
      && !sourceType.capabilities.includes("governed_delete"))) {
    blockers.push("The governed Data Connection source is no longer executable.");
  }
  return blockers;
}

async function executeLinkWrites(
  outbox: WriteExecutionOutboxRecord,
  preview: InterfaceWritePreview,
  options: {
    ontology: Pick<PlatformOntologyService, "registry">;
    dataConnection: Pick<DataConnectionService, "registry" | "writeBackRecords">;
  },
  executionOptions?: { signal?: AbortSignal }
): Promise<WriteExecutorExecutionResult> {
  const executedAt = new Date().toISOString();
  const responses: Array<{
    linkTypeId: string;
    proposalId: string;
    operationId: string;
    summary: unknown;
    backingObjectId?: string;
  }> = [];
  const createdLinks: NonNullable<WriteExecutorExecutionResult["createdLinks"]> = [];
  let mutationSubmitted = false;
  try {
    for (const linkWrite of preview.linkWrites ?? []) {
      if (executionOptions?.signal?.aborted) {
        return executionFailure(
          outbox,
          executedAt,
          ["Interface link Action was cancelled before all backing-link mutations completed."],
          mutationSubmitted,
          true
        );
      }
      mutationSubmitted = true;
      const response = await options.dataConnection.writeBackRecords!({
        ...linkWrite.request,
        idempotencyKey: `action-outbox:${outbox.outboxId}:link:${linkWrite.linkTypeId}`,
        dryRun: false,
        requestedBy: outbox.requestedBy,
        projectId: outbox.projectId,
        resourceId: outbox.resourceId,
        resourceType: outbox.resourceType,
        organizationId: outbox.organizationId,
        spaceId: outbox.spaceId,
        ...(outbox.branchContext ? { branchName: outbox.branchContext.branchName } : {})
      });
      const responseBlockers = response.connector.writes.flatMap((write) => write.blockers).filter(Boolean);
      const completed = response.ok
        && response.summary.dryRun === false
        && response.summary.completed === response.summary.requested
        && response.summary.blocked === 0;
      const authoritativeId = preview.resolution.operation === "create_link"
        ? response.connector.writes[0]?.recordId?.trim()
        : linkWrite.backingObjectId;
      if (!completed || !authoritativeId) {
        return {
          ...executionFailure(
            outbox,
            executedAt,
            !completed
              ? responseBlockers.length
                ? responseBlockers
                : [`Data Connection did not complete backing-link mutation '${linkWrite.linkTypeId}'.`]
              : [`Data Connection created '${linkWrite.linkTypeId}' without an authoritative backing-object ID.`],
            true,
            true,
            ["Retry must reuse the stable Interface link outbox idempotency identities."]
          ),
          responsePreview: { responses }
        };
      }
      responses.push({
        linkTypeId: linkWrite.linkTypeId,
        proposalId: response.proposal.proposalId,
        operationId: response.operation.operationId,
        summary: response.summary,
        backingObjectId: authoritativeId
      });
      if (preview.resolution.operation === "create_link") {
        const source = {
          objectTypeId: preview.resolution.concreteObjectTypeId,
          objectId: preview.resolution.concreteObjectId!
        };
        const target = {
          objectTypeId: preview.resolution.concreteTargetObjectTypeId!,
          objectId: preview.resolution.concreteTargetObjectId!
        };
        createdLinks.push({
          effectId: preview.resolution.effectId,
          linkTypeId: linkWrite.linkTypeId,
          ...(linkWrite.direction === "reverse" ? { source: target, target: source } : { source, target }),
          backingObjectTypeId: linkWrite.backingObjectTypeId,
          backingObjectId: authoritativeId
        });
      }
    }
    return {
      ok: true,
      executed: true,
      executedAt,
      executorName: EXECUTOR_NAME,
      operation: outbox.operation,
      mutationSubmitted,
      retryable: false,
      blockers: [],
      warnings: [],
      ...(createdLinks.length ? { createdLinks } : {}),
      responsePreview: { responses }
    };
  } catch (error) {
    return executionFailure(
      outbox,
      executedAt,
      [error instanceof Error ? error.message : String(error)],
      mutationSubmitted,
      true,
      ["Retry must reuse the stable Interface link outbox idempotency identities."]
    );
  }
}

async function currentLinkPreviewBlockers(
  outbox: WriteExecutionOutboxRecord,
  preview: InterfaceWritePreview,
  options: {
    ontology: Pick<PlatformOntologyService, "registry">;
    dataConnection: Pick<DataConnectionService, "registry" | "writeBackRecords">;
  }
): Promise<string[]> {
  const blockers: string[] = [];
  if (!preview.linkWrites?.length) {
    return ["Action outbox has no immutable backing-link writes."];
  }
  const ontology = options.ontology.registry({
    scope: "project",
    organizationId: outbox.organizationId,
    spaceId: outbox.spaceId,
    projectId: outbox.projectId,
    resourceId: outbox.resourceId,
    resourceType: outbox.resourceType
  });
  const current = currentInterfaceLinkSelection(ontology, preview.resolution, preview.linkWrites.map((write) => write.linkTypeId));
  if (!current.ok) return [current.error];
  const dataConnection = await options.dataConnection.registry({
    projectId: outbox.projectId,
    resourceId: outbox.resourceId,
    resourceType: outbox.resourceType,
    actor: outbox.requestedBy,
    organizationId: outbox.organizationId,
    spaceId: outbox.spaceId,
    sourceAccessMode: "operate"
  });
  for (const linkWrite of preview.linkWrites) {
    for (const key of ["projectId", "resourceId", "resourceType", "organizationId", "spaceId"] as const) {
      if ((linkWrite.request[key] ?? "") !== (outbox[key] ?? "")) {
        blockers.push(`Backing-link outbox scope '${key}' changed after dry-run.`);
      }
    }
    if ((linkWrite.request.branchName ?? "") !== (outbox.branchContext?.branchName ?? "")) {
      blockers.push(`Backing-link branch identity for '${linkWrite.linkTypeId}' changed after dry-run.`);
    }
    const link = current.links.get(linkWrite.linkTypeId);
    if (!link || link.direction !== (linkWrite.direction ?? "forward") || !sameInterfaceLinkBacking(link, linkWrite)) {
      blockers.push(`The backing-object mapping for link '${linkWrite.linkTypeId}' changed after dry-run.`);
    }
    const mapping = ontology.sourceMappings.find((candidate) =>
      candidate.id === linkWrite.source.mappingId
    );
    const currentPropertyFields = mapping
      ? Object.fromEntries(mapping.fields.flatMap((field) =>
          field.targetPropertyId
            && Object.hasOwn(linkWrite.source.propertyFields, field.targetPropertyId)
            ? [[field.targetPropertyId, field.sourceField]]
            : []
        ))
      : {};
    if (!mapping
      || mapping.targetObjectTypeId !== linkWrite.backingObjectTypeId
      || mapping.sourceId !== linkWrite.source.sourceId
      || mapping.entityId !== linkWrite.source.objectRef
      || (mapping.status !== "active" && mapping.status !== "ready")
      || JSON.stringify(currentPropertyFields) !== JSON.stringify(linkWrite.source.propertyFields)) {
      blockers.push(`The governed backing-link source mapping for '${linkWrite.linkTypeId}' changed after dry-run.`);
    }
    const source = dataConnection.sources.find((candidate) =>
      candidate.id === linkWrite.source.sourceId
    );
    const sourceType = dataConnection.sourceTypes?.find((candidate) =>
      candidate.id === linkWrite.source.sourceTypeId
    );
    if (!source
      || source.kind !== linkWrite.source.sourceTypeId
      || source.status !== "ready"
      || !source.objectRefs?.includes(linkWrite.source.objectRef)
      || !sourceType?.capabilities.includes("governed_writeback")
      || !sourceType.capabilities.includes("governed_link_writeback")
      || (outbox.branchContext
        && !sourceType.capabilities.includes("governed_branch_writeback"))
      || (preview.resolution.operation === "delete_link"
        && !sourceType.capabilities.includes("governed_delete"))) {
      blockers.push(`The governed backing-link source for '${linkWrite.linkTypeId}' is no longer executable.`);
    }
  }
  return blockers;
}

function parsedPreview(value: unknown): InterfaceWritePreview | null {
  if (!isRecord(value)
    || value.kind !== PREVIEW_KIND
    || !isRecord(value.resolution)
    || !stringValue(value.resolution.effectId)
    || !stringValue(value.resolution.interfaceId)
    || (
      value.resolution.operation !== "create"
      && value.resolution.operation !== "update"
      && value.resolution.operation !== "delete"
      && value.resolution.operation !== "create_link"
      && value.resolution.operation !== "delete_link"
    )
    || !stringValue(value.resolution.concreteObjectTypeId)) {
    return null;
  }
  if (
    value.resolution.operation === "create_link"
    || value.resolution.operation === "delete_link"
  ) {
    if (!stringValue(value.resolution.concreteObjectId)
      || !stringValue(value.resolution.concreteTargetObjectTypeId)
      || !stringValue(value.resolution.concreteTargetObjectId)
      || (value.resolution.linkConstraintId !== undefined && !stringValue(value.resolution.linkConstraintId))
      || !Array.isArray(value.linkWrites)
      || !value.linkWrites.length
      || !value.linkWrites.every(validLinkWritePreview)) {
      return null;
    }
    return value as unknown as InterfaceWritePreview;
  }
  if (!isRecord(value.source)
    || !isRecord(value.request)
    || (value.resolution.propertyMappings !== undefined && (
      !Array.isArray(value.resolution.propertyMappings)
      || !value.resolution.propertyMappings.every((mapping) => isRecord(mapping)
        && stringValue(mapping.interfacePropertyId) && stringValue(mapping.objectPropertyId))
    ))
    || !stringValue(value.source.mappingId)
    || !stringValue(value.source.sourceId)
    || !stringValue(value.source.sourceTypeId)
    || !stringValue(value.source.objectRef)
    || !isRecord(value.source.propertyFields)
    || !Array.isArray(value.request.records)
    || value.request.records.length !== 1
    || !isRecord(value.request.records[0])
    || !isRecord(value.request.records[0].fields)
    || (value.resolution.operation !== "create"
      && !stringValue(value.resolution.concreteObjectId))) {
    return null;
  }
  return value as unknown as InterfaceWritePreview;
}

function validLinkWritePreview(value: unknown): boolean {
  return isRecord(value)
    && stringValue(value.linkTypeId) !== ""
    && (value.direction === undefined || value.direction === "forward" || value.direction === "reverse")
    && stringValue(value.backingObjectTypeId) !== ""
    && stringValue(value.sourcePropertyId) !== ""
    && stringValue(value.targetPropertyId) !== ""
    && isRecord(value.source)
    && stringValue(value.source.mappingId) !== ""
    && stringValue(value.source.sourceId) !== ""
    && stringValue(value.source.sourceTypeId) !== ""
    && stringValue(value.source.objectRef) !== ""
    && isRecord(value.source.propertyFields)
    && isRecord(value.request)
    && Array.isArray(value.request.records)
    && value.request.records.length === 1
    && isRecord(value.request.records[0])
    && isRecord(value.request.records[0].fields);
}

function dryRunResult(
  operation: WriteProposalRecord["operation"],
  checkedAt: string,
  blockers: string[],
  warnings: string[]
): WriteExecutorDryRunResult {
  return {
    ok: false,
    checkedAt,
    executorName: EXECUTOR_NAME,
    operation,
    blockers,
    warnings,
    realWriteEnabled: false,
    mutationSubmitted: false
  };
}

function executionFailure(
  outbox: WriteExecutionOutboxRecord,
  executedAt: string,
  blockers: string[],
  mutationSubmitted: boolean,
  retryable: boolean,
  warnings: string[] = []
): WriteExecutorExecutionResult {
  return {
    ok: false,
    executed: false,
    executedAt,
    executorName: EXECUTOR_NAME,
    operation: outbox.operation,
    mutationSubmitted,
    retryable,
    blockers,
    warnings
  };
}

function missingValue(value: unknown): boolean {
  return value === undefined || value === null || value === "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
