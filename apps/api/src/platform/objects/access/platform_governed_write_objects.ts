import type { WriteProposalRecord } from "#shared/actions";
import type {
  OntologyObjectTypeDefinition,
  OntologyRegistryResponse,
  OntologySourceMappingDefinition
} from "#shared/ontology";
import type {
  PlatformObjectProviderRegistryResponse,
  PlatformObjectRecord,
  PlatformObjectSetAccessRequest
} from "#shared/objects";
import type {
  PlatformPersistenceService
} from "../../../core/persistence/platform_persistence_service.js";
import type {
  PlatformPersistenceStoredEvent
} from "../../../core/persistence/platform_persistence_primitives.js";
import {
  encodePersistenceEventCursor
} from "../../../core/persistence/platform_persistence_helpers.js";
import { ontologySourceMappingTargetResolver } from "../../../ontology/registry/platform_ontology_endpoints.js";
import {
  materializePlatformObjectRecords,
  platformObjectProviderRegistry,
  type PlatformObjectProviderDefinition,
  type PlatformObjectProviderInput
} from "../platform_object_provider.js";

export const GOVERNED_WRITE_PROPOSAL_DATA_SOURCE_ID = "platform.governed-write.proposals";
export const GOVERNED_WRITE_AUDIT_DATA_SOURCE_ID = "platform.governed-write.audit-events";

const GOVERNED_WRITE_AREA = "governed-write";
const GOVERNED_WRITE_EVENT_PAGE_SIZE = 500;
const GOVERNED_WRITE_EVENT_LIMIT = 10_000;
const INSTALLABLE_MAPPING_STATUSES = new Set(["mapped", "ready", "active"]);

type ProjectionRow = Record<string, unknown> & {
  sourceRecordId: string;
};

export function governedWriteObjectProviderRegistry(
  ontology: OntologyRegistryResponse
): PlatformObjectProviderRegistryResponse | undefined {
  const providers = governedWriteProviderContracts(ontology).map(({ provider }) => provider);
  return providers.length ? platformObjectProviderRegistry(providers) : undefined;
}

export async function materializeGovernedWriteObjectRecords(
  ontology: OntologyRegistryResponse,
  persistence: PlatformPersistenceService | undefined,
  namespace: string,
  access?: PlatformObjectSetAccessRequest,
  generatedAt = new Date().toISOString()
): Promise<PlatformObjectRecord[]> {
  if (!persistence?.writeProposals || !persistence.listEvents) return [];
  const tenant = tenantScope(access);
  if (!tenant) return [];
  const contracts = governedWriteProviderContracts(ontology)
    .filter(({ mapping }) => definitionVisibleForProject(mapping, access?.projectId));
  if (!contracts.length) return [];

  const needsProposals = contracts.some(({ mapping }) =>
    mapping.dataSourceId === GOVERNED_WRITE_PROPOSAL_DATA_SOURCE_ID
  );
  const needsAudit = contracts.some(({ mapping }) =>
    mapping.dataSourceId === GOVERNED_WRITE_AUDIT_DATA_SOURCE_ID
  );
  const [proposals, auditEvents] = await Promise.all([
    needsProposals
      ? persistence.writeProposals.listAllWriteProposals(namespace, {
          ...tenant,
          ...(access?.projectId ? { projectId: access.projectId } : {})
        })
      : Promise.resolve([]),
    needsAudit
      ? listAllGovernedWriteEvents(persistence, namespace, tenant, access?.projectId)
      : Promise.resolve([])
  ]);
  const sourceRows = new Map<string, ProjectionRow[]>([
    [GOVERNED_WRITE_PROPOSAL_DATA_SOURCE_ID, proposals.map(proposalProjectionRow)],
    [GOVERNED_WRITE_AUDIT_DATA_SOURCE_ID, auditEvents.map(auditProjectionRow)]
  ]);
  const inputs: Array<PlatformObjectProviderInput<ProjectionRow>> = contracts.flatMap(({ mapping, provider }) => {
    const rows = sourceRows.get(mapping.dataSourceId) ?? [];
    return rows.length
      ? [{
          provider,
          rows: rows.map((row) => targetProjectionRow(mapping, row))
        }]
      : [];
  });
  return inputs.length
    ? materializePlatformObjectRecords({
        generatedAt,
        sourceSystem: "platform-governed-write",
        providers: inputs
      })
    : [];
}

function governedWriteProviderContracts(
  ontology: OntologyRegistryResponse
): Array<{
  mapping: OntologySourceMappingDefinition;
  provider: PlatformObjectProviderDefinition<ProjectionRow>;
}> {
  const resolveTarget = ontologySourceMappingTargetResolver(ontology.objectTypes);
  const grouped = new Map<string, Array<{ mapping: OntologySourceMappingDefinition; objectType: OntologyObjectTypeDefinition }>>();
  for (const mapping of ontology.sourceMappings ?? []) {
    if (!governedWriteDataSource(mapping.dataSourceId) || !INSTALLABLE_MAPPING_STATUSES.has(mapping.status)) continue;
    const targetObjectTypeId = mapping.targetObjectTypeId?.trim();
    if (!targetObjectTypeId) continue;
    const objectType = resolveTarget(mapping);
    if (!objectType) continue;
    const key = `${mapping.dataSourceId}\u0000${targetObjectTypeId}\u0000${mapping.projectId ?? "*"}`;
    const candidates = grouped.get(key) ?? [];
    candidates.push({ mapping, objectType });
    grouped.set(key, candidates);
  }
  for (const [key, mappings] of grouped) {
    if (mappings.length > 1) {
      throw new Error(`Governed Write object provider mapping is ambiguous for ${key}.`);
    }
  }
  return [...grouped.values()].map(([contract]) => {
    const { mapping, objectType } = contract!;
    validateMapping(objectType, mapping);
    return {
      mapping,
      provider: governedWriteProviderDefinition(objectType, mapping)
    };
  });
}

function governedWriteProviderDefinition(
  objectType: OntologyObjectTypeDefinition,
  mapping: OntologySourceMappingDefinition
): PlatformObjectProviderDefinition<ProjectionRow> {
  const projectScope = mapping.projectId?.trim() || "global";
  return {
    id: `platform.governed-write.${safeProviderId(objectType.id)}.${safeProviderId(projectScope)}`,
    objectTypeId: objectType.id,
    dataSourceId: mapping.dataSourceId,
    mode: "derived",
    primaryKey: objectType.primaryKey,
    displayField: objectType.displayField,
    sourceRecordId: (row) => row.sourceRecordId,
    relationshipScope: mapping.projectId ? `project:${mapping.projectId}` : "platform",
    lineage: {
      sourceInstanceId: GOVERNED_WRITE_AREA,
      providerVersion: "platform-governed-write-v1"
    }
  };
}

function validateMapping(
  objectType: OntologyObjectTypeDefinition,
  mapping: OntologySourceMappingDefinition
): void {
  const propertyIds = new Set(objectType.properties.map((property) => property.id));
  if (!mapping.fields.length) throw new Error(`Governed Write mapping ${mapping.id} has no fields.`);
  for (const field of mapping.fields) {
    if (!field.targetPropertyId || !propertyIds.has(field.targetPropertyId)) {
      throw new Error(`Governed Write mapping ${mapping.id} has unknown target property ${field.targetPropertyId ?? ""}.`);
    }
  }
  if (!mapping.fields.some((field) => field.targetPropertyId === objectType.primaryKey)) {
    throw new Error(`Governed Write mapping ${mapping.id} omits primary key ${objectType.primaryKey}.`);
  }
  if (!mapping.fields.some((field) => field.targetPropertyId === objectType.displayField)) {
    throw new Error(`Governed Write mapping ${mapping.id} omits display field ${objectType.displayField}.`);
  }
}

function proposalProjectionRow(proposal: WriteProposalRecord): ProjectionRow {
  return {
    sourceRecordId: proposal.proposalId,
    proposalId: proposal.proposalId,
    proposalType: proposal.actionTypeId ?? proposal.operation,
    status: proposal.status,
    requestedAt: proposal.createdAt,
    requestedBy: proposal.requestedBy
  };
}

function auditProjectionRow(event: PlatformPersistenceStoredEvent): ProjectionRow {
  return {
    sourceRecordId: event.eventId,
    eventId: event.eventId,
    eventType: event.eventType,
    eventAt: event.createdAt,
    actor: firstText(
      event.payload.requestedBy,
      event.payload.approvedBy,
      event.payload.rejectedBy,
      event.payload.withdrawnBy,
      event.payload.executedBy,
      event.payload.actor
    ),
    summary: firstText(
      event.payload.summary,
      event.payload.message,
      event.payload.reason,
      event.payload.actionTypeId,
      event.payload.operation,
      event.eventType
    )
  };
}

function targetProjectionRow(
  mapping: OntologySourceMappingDefinition,
  source: ProjectionRow
): ProjectionRow {
  return {
    sourceRecordId: source.sourceRecordId,
    ...Object.fromEntries(mapping.fields.map((field) => [
      field.targetPropertyId!,
      source[field.sourceField]
    ]))
  };
}

async function listAllGovernedWriteEvents(
  persistence: Pick<PlatformPersistenceService, "listEvents">,
  namespace: string,
  tenant: { organizationId: string; spaceId: string },
  projectId?: string
): Promise<PlatformPersistenceStoredEvent[]> {
  if (!persistence.listEvents) return [];
  const events: PlatformPersistenceStoredEvent[] = [];
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  for (;;) {
    const page = await persistence.listEvents({
      namespace,
      area: GOVERNED_WRITE_AREA,
      ...tenant,
      limit: GOVERNED_WRITE_EVENT_PAGE_SIZE,
      ...(projectId ? { payloadTextFilters: [{ path: ["projectId"], equals: projectId }] } : {}),
      ...(cursor ? { cursor } : {})
    });
    if (!page.length) break;
    if (events.length + page.length > GOVERNED_WRITE_EVENT_LIMIT) {
      throw new Error(`Governed Write audit projection exceeds ${GOVERNED_WRITE_EVENT_LIMIT} events.`);
    }
    events.push(...page);
    if (page.length < GOVERNED_WRITE_EVENT_PAGE_SIZE) break;
    const nextCursor = encodePersistenceEventCursor(page[page.length - 1]!);
    if (seenCursors.has(nextCursor)) {
      throw new Error("Governed Write audit projection cursor did not advance.");
    }
    seenCursors.add(nextCursor);
    cursor = nextCursor;
  }
  return events;
}

function governedWriteDataSource(dataSourceId: string): boolean {
  return dataSourceId === GOVERNED_WRITE_PROPOSAL_DATA_SOURCE_ID
    || dataSourceId === GOVERNED_WRITE_AUDIT_DATA_SOURCE_ID;
}

function definitionVisibleForProject(
  definition: { projectId?: string },
  projectId: string | undefined
): boolean {
  return !definition.projectId || definition.projectId === projectId;
}

function tenantScope(
  access: PlatformObjectSetAccessRequest | undefined
): { organizationId: string; spaceId: string } | undefined {
  const organizationId = access?.organizationId?.trim();
  const spaceId = access?.spaceId?.trim();
  return organizationId && spaceId ? { organizationId, spaceId } : undefined;
}

function firstText(...values: unknown[]): string | undefined {
  return values.map((value) => typeof value === "string" ? value.trim() : "").find(Boolean);
}

function safeProviderId(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/g, "-");
}
