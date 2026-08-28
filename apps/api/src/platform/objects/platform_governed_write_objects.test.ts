import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WriteProposalRecord } from "#shared/actions";
import type {
  OntologyObjectTypeDefinition,
  OntologyRegistryResponse,
  OntologySourceMappingDefinition
} from "#shared/ontology";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type {
  PlatformPersistenceEventQuery,
  PlatformPersistenceStoredEvent
} from "../../core/persistence/platform_persistence_primitives.js";
import {
  GOVERNED_WRITE_AUDIT_DATA_SOURCE_ID,
  GOVERNED_WRITE_PROPOSAL_DATA_SOURCE_ID,
  governedWriteObjectProviderRegistry,
  materializeGovernedWriteObjectRecords
} from "./platform_governed_write_objects.js";

describe("platform governed write object projection", () => {
  it("projects proposal and audit persistence through reviewed Ontology mappings", async () => {
    const observedProposalFilters: unknown[] = [];
    const observedEventQueries: PlatformPersistenceEventQuery[] = [];
    const persistence = projectionPersistence({
      proposals: [proposal("proposal-one", "project-one"), proposal("proposal-two", "project-two")],
      events: [auditEvent("event-one", "project-one"), auditEvent("event-two", "project-two")],
      observedProposalFilters,
      observedEventQueries
    });
    const ontology = projectionOntology();
    const records = await materializeGovernedWriteObjectRecords(
      ontology,
      persistence,
      "foundry-platform",
      {
        organizationId: "org-one",
        spaceId: "space-one",
        projectId: "project-one"
      },
      "2026-07-28T00:00:00.000Z"
    );
    const proposalRecord = records.find((record) => record.objectTypeId === "ActionProposal");
    const auditRecord = records.find((record) => record.objectTypeId === "AuditEvent");
    const registry = governedWriteObjectProviderRegistry(ontology);

    assert.equal(records.length, 2);
    assert.equal(proposalRecord?.objectId, "proposal-one");
    assert.equal(proposalRecord?.properties.proposalType, "sg.maritime.propose");
    assert.equal(proposalRecord?.properties.requestedBy, "operator-one");
    assert.equal(proposalRecord?.source?.dataSourceId, GOVERNED_WRITE_PROPOSAL_DATA_SOURCE_ID);
    assert.equal(auditRecord?.objectId, "event-one");
    assert.equal(auditRecord?.properties.eventType, "governed_write.proposal.created");
    assert.equal(auditRecord?.properties.actor, "operator-one");
    assert.equal(auditRecord?.source?.dataSourceId, GOVERNED_WRITE_AUDIT_DATA_SOURCE_ID);
    assert.deepEqual(observedProposalFilters, [{
      organizationId: "org-one",
      spaceId: "space-one",
      projectId: "project-one"
    }]);
    assert.deepEqual(observedEventQueries[0]?.payloadTextFilters, [{
      path: ["projectId"],
      equals: "project-one"
    }]);
    assert.equal(registry?.providers.length, 2);
    assert.equal(registry?.providers.every((provider) => provider.mode === "derived"), true);
  });

  it("fails closed without an explicit tenant scope", async () => {
    let persistenceRead = false;
    const persistence = projectionPersistence({
      proposals: [],
      events: [],
      onRead: () => {
        persistenceRead = true;
      }
    });
    const records = await materializeGovernedWriteObjectRecords(
      projectionOntology(),
      persistence,
      "foundry-platform",
      { projectId: "project-one" }
    );

    assert.deepEqual(records, []);
    assert.equal(persistenceRead, false);
  });

  it("rejects an ambiguous governed write mapping", () => {
    const ontology = projectionOntology();
    ontology.sourceMappings.push({
      ...ontology.sourceMappings[0]!,
      id: "duplicate-proposal-mapping"
    });

    assert.throws(
      () => governedWriteObjectProviderRegistry(ontology),
      /mapping is ambiguous/
    );
  });

  it("rejects a non-advancing audit cursor", async () => {
    const page = Array.from({ length: 500 }, (_, index) =>
      auditEvent(`event-${String(index).padStart(3, "0")}`, "project-one")
    );
    const persistence = projectionPersistence({
      proposals: [],
      events: [],
      eventPages: () => page
    });

    await assert.rejects(
      () => materializeGovernedWriteObjectRecords(
        projectionOntology(),
        persistence,
        "foundry-platform",
        {
          organizationId: "org-one",
          spaceId: "space-one",
          projectId: "project-one"
        }
      ),
      /cursor did not advance/
    );
  });
});

function projectionPersistence(input: {
  proposals: WriteProposalRecord[];
  events: PlatformPersistenceStoredEvent[];
  observedProposalFilters?: unknown[];
  observedEventQueries?: PlatformPersistenceEventQuery[];
  eventPages?: (query: PlatformPersistenceEventQuery) => PlatformPersistenceStoredEvent[];
  onRead?: () => void;
}): PlatformPersistenceService {
  return {
    writeProposals: {
      listAllWriteProposals: async (_namespace, filters) => {
        input.onRead?.();
        input.observedProposalFilters?.push(filters);
        return input.proposals.filter((candidate) =>
          !filters?.projectId || candidate.projectId === filters.projectId
        );
      }
    },
    listEvents: async (query) => {
      input.onRead?.();
      input.observedEventQueries?.push(query);
      if (input.eventPages) return input.eventPages(query);
      const projectId = query.payloadTextFilters?.find((filter) =>
        filter.path.join(".") === "projectId"
      )?.equals;
      return input.events.filter((event) =>
        !projectId || event.payload.projectId === projectId
      );
    }
  } as PlatformPersistenceService;
}

function projectionOntology(): OntologyRegistryResponse {
  const actionProposal = objectType("ActionProposal", "proposalId", "proposalType", [
    property("proposalId", "string", true),
    property("proposalType", "string"),
    property("status", "string"),
    property("requestedAt", "datetime"),
    property("requestedBy", "string")
  ]);
  const audit = objectType("AuditEvent", "eventId", "eventType", [
    property("eventId", "string", true),
    property("eventType", "string"),
    property("eventAt", "datetime"),
    property("actor", "string"),
    property("summary", "string")
  ]);
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-07-28T00:00:00.000Z",
    version: "ontology-test",
    summary: {
      nodeTypes: 2,
      linkTypes: 0,
      dataSources: 0,
      queryPatterns: 0,
      implementedLinks: 0,
      sampleNodes: 0
    },
    objectTypes: [actionProposal, audit],
    links: [],
    dataSources: [],
    sourceMappings: [
      sourceMapping(
        "governed-write-proposals:ActionProposal",
        GOVERNED_WRITE_PROPOSAL_DATA_SOURCE_ID,
        "ActionProposal",
        ["proposalId", "proposalType", "status", "requestedAt", "requestedBy"]
      ),
      sourceMapping(
        "governed-write-audit:AuditEvent",
        GOVERNED_WRITE_AUDIT_DATA_SOURCE_ID,
        "AuditEvent",
        ["eventId", "eventType", "eventAt", "actor", "summary"]
      )
    ],
    queryPatterns: [],
    configuration: {
      configured: false,
      root: "test",
      mode: "configuration_required",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      configurable: true,
      graphDatabase: false,
      versionedDefinitions: true,
      approvalRequiredForChanges: true,
      notes: []
    },
    gaps: [],
    nextActions: [],
    sharedProperties: [],
    groups: [],
    interfaces: [],
    valueTypes: [],
    ontologyCodeRepositories: []
  } as OntologyRegistryResponse;
}

function objectType(
  id: string,
  primaryKey: string,
  displayField: string,
  properties: OntologyObjectTypeDefinition["properties"]
): OntologyObjectTypeDefinition {
  return {
    id,
    label: { default: id },
    description: { default: id },
    category: "governed_write",
    primaryKey,
    displayField,
    properties,
    dataSources: [],
    tools: []
  } as OntologyObjectTypeDefinition;
}

function property(
  id: string,
  type: string,
  required = false
): OntologyObjectTypeDefinition["properties"][number] {
  return {
    id,
    label: { default: id },
    type: type as OntologyObjectTypeDefinition["properties"][number]["type"],
    required
  };
}

function sourceMapping(
  id: string,
  dataSourceId: string,
  targetObjectTypeId: string,
  fields: string[]
): OntologySourceMappingDefinition {
  return {
    id,
    label: { default: id },
    description: { default: id },
    sourceId: dataSourceId,
    artifactId: dataSourceId,
    entityId: targetObjectTypeId,
    dataSourceId,
    fieldFingerprint: fields.join(","),
    status: "mapped",
    targetObjectTypeId,
    primaryKeyField: fields[0],
    displayField: fields[1],
    fields: fields.map((field) => ({
      sourceField: field,
      targetPropertyId: field,
      nullable: !["proposalId", "eventId"].includes(field)
    })),
    evidence: [],
    projectId: "project-one",
    projectBinding: { projectId: "project-one" }
  };
}

function proposal(proposalId: string, projectId: string): WriteProposalRecord {
  return {
    proposalId,
    projectId,
    organizationId: "org-one",
    spaceId: "space-one",
    requestedBy: "operator-one",
    createdAt: "2026-07-28T00:00:00.000Z",
    status: "draft",
    mode: "write_proposed",
    riskLevel: "medium",
    title: "Governed proposal",
    question: "Proceed?",
    operation: "unknown",
    actionTypeId: "sg.maritime.propose",
    target: "PortCall",
    rationale: "Reviewed proposal",
    evidencePreview: [],
    actions: [],
    approvalRequired: true,
    blockedReason: "approval required"
  };
}

function auditEvent(eventId: string, projectId: string): PlatformPersistenceStoredEvent {
  return {
    eventId,
    organizationId: "org-one",
    spaceId: "space-one",
    namespace: "foundry-platform",
    area: "governed-write",
    eventType: "governed_write.proposal.created",
    recordId: "proposal-one",
    payload: {
      projectId,
      proposalId: "proposal-one",
      requestedBy: "operator-one",
      actionTypeId: "sg.maritime.propose"
    },
    createdAt: "2026-07-28T00:00:00.000Z"
  };
}
