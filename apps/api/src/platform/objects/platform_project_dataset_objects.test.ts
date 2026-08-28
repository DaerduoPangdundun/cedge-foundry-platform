import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import type { PlatformProjectService } from "../projects/platform_project_contract.js";
import { ontologyProjectDatasetDataSourceId } from "../../ontology/registry/platform_ontology_dataset_sources.js";
import {
  materializeOntologyProjectDatasetObjects,
  ontologyDatasetObjectProviderRegistry
} from "./platform_project_dataset_objects.js";

const TEST_DATA_SOURCE_ID = ontologyProjectDatasetDataSourceId("project-a", "resource:with:colon");
const PIPELINE_DATA_SOURCE_ID = ontologyProjectDatasetDataSourceId("project-a", "pipeline-resource");
const RELATIONSHIP_DATA_SOURCE_ID = ontologyProjectDatasetDataSourceId("project-a", "relationship-resource");

describe("ontology project dataset object providers", () => {
  it("registers and materializes ontology dataset dataSources from project resource files", async () => {
    const ontology = ontologyRegistry();
    const registry = ontologyDatasetObjectProviderRegistry(ontology);
    assert.equal(registry?.summary.providers, 1);
    assert.equal(registry?.providers[0]?.objectTypeId, "Sales");
    assert.equal(registry?.providers[0]?.dataSourceId, TEST_DATA_SOURCE_ID);

    const records = await materializeOntologyProjectDatasetObjects(ontology, projectService(), objectAccess());
    assert.equal(records.length, 2);
    assert.deepEqual(records.map((record) => record.objectId), ["SO-1", "SO-2"]);
    assert.deepEqual(records.map((record) => record.properties.units_sold), [1, 2]);
    assert.equal(Object.hasOwn(records[0]!.properties, "optional_duration"), false);
    assert.equal(records[1]!.properties.optional_duration, 102_600_000);
    assert.equal(records[0].source?.sourceSystem, "foundry-project-files");
    assert.equal(records[0].source?.dataSourceId, TEST_DATA_SOURCE_ID);
  });

  it("preserves the object access tenant while reading project dataset resources", async () => {
    const base = projectService();
    const observed: unknown[] = [];
    const service: PlatformProjectService = {
      ...base,
      listResourceFiles: async (projectId, resourceId, options) => {
        observed.push(options);
        return base.listResourceFiles(projectId, resourceId, options);
      },
      readResourceFile: async (projectId, resourceId, fileId, options) => {
        observed.push(options);
        return base.readResourceFile(projectId, resourceId, fileId, options);
      }
    };

    const records = await materializeOntologyProjectDatasetObjects(
      ontologyRegistry(),
      service,
      {
        ...objectAccess(),
        organizationId: "org-objects",
        spaceId: "space-objects"
      }
    );

    assert.equal(records.length, 2);
    assert.ok(observed.length >= 2);
    for (const options of observed as Array<Record<string, unknown>>) {
      assert.equal(options.organizationId, "org-objects");
      assert.equal(options.spaceId, "space-objects");
    }
  });

  it("carries versioned Ontology spatial bindings into materialized Object Index records", async () => {
    const ontology = ontologyRegistry();
    ontology.objectTypes[0]!.spatial = {
      pointBindings: [{ bindingId: "reported-position", longitudePropertyId: "longitude", latitudePropertyId: "latitude" }]
    };
    const registry = ontologyDatasetObjectProviderRegistry(ontology);
    assert.deepEqual(registry?.providers[0]?.spatial, ontology.objectTypes[0]!.spatial);

    const records = await materializeOntologyProjectDatasetObjects(ontology, projectService(), objectAccess());
    assert.deepEqual(records[0]?.spatial, ontology.objectTypes[0]!.spatial);
  });

  it("materializes ontology objects from successfully deployed data-pipeline artifacts", async () => {
    const records = await materializeOntologyProjectDatasetObjects(pipelineOntologyRegistry(), pipelineProjectService(), {
      ...objectAccess(),
      resourceId: "pipeline-resource"
    });

    assert.equal(records.length, 1);
    assert.equal(records[0]?.objectId, "H3");
    assert.equal(records[0]?.displayName, "The Soggy Bog");
    assert.equal(records[0]?.source?.dataSourceId, PIPELINE_DATA_SOURCE_ID);
    assert.equal(records[0]?.properties.Embedding, "[0.1, 0.2, 0.3]");
    assert.equal(records[0]?.properties.Description, "A silted shack among cypress knees");
  });

  it("materializes a governed pipeline output by its published source blueprint identity", async () => {
    const ontology = pipelineOntologyRegistry();
    const objectType = ontology.objectTypes[0] as OntologyRegistryResponse["objectTypes"][number] & {
      sourceBlueprint?: { kind: string; outputName: string };
    };
    objectType.sourceBlueprint = { kind: "pipeline_output", outputName: "Haunted House" };
    const records = await materializeOntologyProjectDatasetObjects(
      ontology,
      pipelineProjectService(true, false),
      { ...objectAccess(), resourceId: "pipeline-resource" }
    );

    assert.equal(records.length, 1);
    assert.equal(records[0]?.objectId, "H3");
    assert.equal(records[0]?.source?.dataSourceId, PIPELINE_DATA_SOURCE_ID);
  });

  it("does not materialize draft pipeline preview rows before deployment succeeds", async () => {
    const records = await materializeOntologyProjectDatasetObjects(pipelineOntologyRegistry(), pipelineProjectService(false), {
      ...objectAccess(),
      resourceId: "pipeline-resource"
    });

    assert.deepEqual(records, []);
  });

  it("does not materialize non-delimited project files as ontology records", async () => {
    const records = await materializeOntologyProjectDatasetObjects(ontologyRegistry(), nonDelimitedProjectService(), objectAccess());
    assert.deepEqual(records, []);
  });

  it("does not read project dataset files without verified project access", async () => {
    const records = await materializeOntologyProjectDatasetObjects(ontologyRegistry(), forbiddenProjectService());
    assert.deepEqual(records, []);
  });

  it("does not turn an unprivileged all-scope request into project service elevation", async () => {
    const records = await materializeOntologyProjectDatasetObjects(
      ontologyRegistry(),
      forbiddenProjectService(),
      {
        mode: "read",
        scope: "all",
        principal: {
          id: "ordinary-user",
          permissions: [],
          source: "verified_session"
        }
      }
    );
    assert.deepEqual(records, []);
  });

  it("resolves published field links inside the source project relationship scope", async () => {
    const records = await materializeOntologyProjectDatasetObjects(
      relationshipOntologyRegistry(),
      relationshipProjectService("Call Id,Vessel Id,Vessel Record Id,Vessel Name\nPC-1,V-1,VR-1,Alpha\n"),
      { ...objectAccess(), resourceId: "relationship-resource" }
    );

    const portCall = records.find((record) => record.objectTypeId === "PortCall");
    assert.deepEqual(portCall?.links, { "portcall-vessel": ["VR-1"] });
    const registry = ontologyDatasetObjectProviderRegistry(relationshipOntologyRegistry());
    assert.deepEqual(
      registry?.providers.find((provider) => provider.objectTypeId === "PortCall")?.links,
      [{ linkTypeId: "portcall-vessel" }]
    );
  });

  it("resolves a governed join-table dataset mapping into target object ids", async () => {
    const ontology = relationshipOntologyRegistry();
    ontology.links[0] = {
      ...ontology.links[0]!,
      joinMethod: "dataset",
      cardinality: "many_to_many",
      sourceProperty: undefined,
      targetProperty: undefined,
      datasetJoin: {
        dataSourceId: RELATIONSHIP_DATA_SOURCE_ID,
        fromColumn: "Call Id",
        toColumn: "Vessel Record Id",
        fromProperty: "portCallId",
        toProperty: "vesselRecordId"
      }
    };
    const records = await materializeOntologyProjectDatasetObjects(
      ontology,
      relationshipProjectService("Call Id,Vessel Id,Vessel Record Id,Vessel Name\nPC-1,V-1,VR-1,Alpha\n"),
      { ...objectAccess(), resourceId: "relationship-resource" }
    );

    const portCall = records.find((record) => record.objectTypeId === "PortCall");
    assert.deepEqual(portCall?.links, { "portcall-vessel": ["VR-1"] });
  });

  it("resolves a join table from one uniquely matching deployed pipeline output", async () => {
    const ontology = relationshipOntologyRegistry();
    ontology.links[0] = {
      ...ontology.links[0]!,
      joinMethod: "dataset",
      cardinality: "many_to_many",
      sourceProperty: undefined,
      targetProperty: undefined,
      dataSources: [PIPELINE_DATA_SOURCE_ID],
      datasetJoin: {
        dataSourceId: PIPELINE_DATA_SOURCE_ID,
        fromColumn: "Call Id",
        toColumn: "Vessel Record Id",
        fromProperty: "portCallId",
        toProperty: "vesselRecordId"
      }
    };
    const records = await materializeOntologyProjectDatasetObjects(
      ontology,
      pipelineRelationshipProjectService(),
      { ...objectAccess(), resourceId: undefined }
    );

    const portCall = records.find((record) => record.objectTypeId === "PortCall");
    assert.deepEqual(portCall?.links, { "portcall-vessel": ["VR-1"] });
  });

  it("resolves a governed backing object through its two compatible properties", async () => {
    const ontology = relationshipOntologyRegistry();
    ontology.objectTypes.push({
      id: "PortCallVesselAssignment",
      label: { default: "Port call vessel assignment" },
      description: { default: "Governed backing relationship object" },
      category: "operational",
      primaryKey: "callId",
      displayField: "callId",
      dataSources: [RELATIONSHIP_DATA_SOURCE_ID],
      properties: [
        { id: "callId", label: { default: "Call ID" }, type: "string", sourceField: "Call Id" },
        { id: "vesselRecordId", label: { default: "Vessel record ID" }, type: "string", sourceField: "Vessel Record Id" }
      ],
      tools: []
    });
    ontology.links[0] = {
      ...ontology.links[0]!,
      joinMethod: "object_type",
      cardinality: "many_to_many",
      sourceProperty: undefined,
      targetProperty: undefined,
      backingObject: {
        objectTypeId: "PortCallVesselAssignment",
        fromProperty: "callId",
        toProperty: "vesselRecordId"
      }
    };
    const records = await materializeOntologyProjectDatasetObjects(
      ontology,
      relationshipProjectService("Call Id,Vessel Id,Vessel Record Id,Vessel Name\nPC-1,V-1,VR-1,Alpha\n"),
      { ...objectAccess(), resourceId: "relationship-resource" }
    );

    const portCall = records.find((record) => record.objectTypeId === "PortCall");
    assert.deepEqual(portCall?.links, { "portcall-vessel": ["VR-1"] });
  });

  it("rejects an unresolved governed field link instead of silently dropping it", async () => {
    await assert.rejects(
      () => materializeOntologyProjectDatasetObjects(
        relationshipOntologyRegistry("Missing Vessel Id"),
        relationshipProjectService("Call Id,Vessel Id,Vessel Record Id,Vessel Name\nPC-1,V-1,VR-1,Alpha\n"),
        { ...objectAccess(), resourceId: "relationship-resource" }
      ),
      /portcall-vessel could not resolve PortCall\.vesselId=V-1/
    );
  });

  it("omits an unresolved field link only when the Link Type explicitly allows it", async () => {
    const ontology = relationshipOntologyRegistry("Missing Vessel Id");
    ontology.links[0]!.unresolvedTargetPolicy = "omit";
    const records = await materializeOntologyProjectDatasetObjects(
      ontology,
      relationshipProjectService("Call Id,Vessel Id,Vessel Record Id,Vessel Name\nPC-1,V-1,VR-1,Alpha\n"),
      { ...objectAccess(), resourceId: "relationship-resource" }
    );

    const portCall = records.find((record) => record.objectTypeId === "PortCall");
    assert.deepEqual(portCall?.links, undefined);
  });

  it("rejects ambiguous many-to-one targets inside one project", async () => {
    await assert.rejects(
      () => materializeOntologyProjectDatasetObjects(
        relationshipOntologyRegistry(),
        relationshipProjectService(
          "Call Id,Vessel Id,Vessel Record Id,Vessel Name\n" +
          "PC-1,V-1,VR-1,Alpha\n" +
          "PC-2,V-1,VR-2,Beta\n"
        ),
        { ...objectAccess(), resourceId: "relationship-resource" }
      ),
      /portcall-vessel requires exactly one Vessel target.*found 2/
    );
  });

  it("treats repeated provider rows for one target primary key as one object identity", async () => {
    const records = await materializeOntologyProjectDatasetObjects(
      relationshipOntologyRegistry(),
      relationshipProjectService(
        "Call Id,Vessel Id,Vessel Record Id,Vessel Name\n" +
        "PC-1,V-1,VR-1,Alpha\n" +
        "PC-2,V-1,VR-1,Alpha from another governed output\n"
      ),
      { ...objectAccess(), resourceId: "relationship-resource" }
    );

    const portCall = records.find((record) => record.objectTypeId === "PortCall");
    assert.deepEqual(portCall?.links, { "portcall-vessel": ["VR-1"] });
  });
});

function relationshipOntologyRegistry(targetSourceField = "Vessel Id"): OntologyRegistryResponse {
  const base = ontologyRegistry();
  const targetPropertyId = targetSourceField === "Missing Vessel Id" ? "officialVesselId" : "vesselId";
  return {
    ...base,
    summary: {
      ...base.summary,
      nodeTypes: 2,
      linkTypes: 1,
      implementedLinks: 1,
      sampleNodes: 0
    },
    objectTypes: [
      {
        id: "Vessel",
        label: { default: "Vessel" },
        description: { default: "Governed vessel identity" },
        category: "operational",
        primaryKey: "vesselRecordId",
        displayField: "vesselName",
        dataSources: [RELATIONSHIP_DATA_SOURCE_ID],
        properties: [
          { id: "vesselRecordId", label: { default: "Vessel record ID" }, type: "string", sourceField: "Vessel Record Id" },
          { id: targetPropertyId, label: { default: "Target join key" }, type: "string", sourceField: targetSourceField },
          { id: "vesselName", label: { default: "Vessel name" }, type: "string", sourceField: "Vessel Name" }
        ],
        tools: []
      },
      {
        id: "PortCall",
        label: { default: "Port call" },
        description: { default: "Observed port call" },
        category: "operational",
        primaryKey: "portCallId",
        displayField: "portCallId",
        dataSources: [RELATIONSHIP_DATA_SOURCE_ID],
        properties: [
          { id: "portCallId", label: { default: "Port call ID" }, type: "string", sourceField: "Call Id" },
          { id: "vesselId", label: { default: "Vessel ID" }, type: "string", sourceField: "Vessel Id" }
        ],
        tools: []
      }
    ],
    links: [{
      id: "portcall-vessel",
      label: { default: "Port call vessel" },
      from: "PortCall",
      to: "Vessel",
      cardinality: "many_to_one",
      sourceProperty: "vesselId",
      targetProperty: targetPropertyId,
      description: { default: "Resolves a port call to its governed vessel." },
      dataSources: [RELATIONSHIP_DATA_SOURCE_ID],
      resolverTools: [],
      implemented: true
    }],
    dataSources: [{
      id: RELATIONSHIP_DATA_SOURCE_ID,
      label: { default: "Relationship dataset" },
      kind: "dataset",
      status: "ready",
      description: { default: "relationship test source" },
      evidence: []
    }]
  };
}

function ontologyRegistry(): OntologyRegistryResponse {
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-05-31T00:00:00.000Z",
    version: "test",
    summary: {
      nodeTypes: 1,
      linkTypes: 0,
      dataSources: 1,
      queryPatterns: 0,
      implementedLinks: 0,
      sampleNodes: 2
    },
    objectTypes: [
      {
        id: "Sales",
        label: { default: "Sales" },
        description: { default: "Sales rows" },
        category: "operational",
        primaryKey: "order_id",
        displayField: "product_name",
        dataSources: [TEST_DATA_SOURCE_ID],
        properties: [
          { id: "order_id", label: { default: "Order ID" }, type: "string", sourceField: "Order Id" },
          { id: "product_name", label: { default: "Product" }, type: "string", sourceField: "Product Name" },
          { id: "units_sold", label: { default: "Units sold" }, type: "double", sourceField: "Units Sold" },
          { id: "optional_duration", label: { default: "Duration" }, type: "double", sourceField: "Duration" }
        ],
        tools: []
      }
    ],
    links: [],
    dataSources: [
      {
        id: TEST_DATA_SOURCE_ID,
        label: { default: "Sales CSV" },
        kind: "dataset",
        status: "ready",
        description: { default: "test csv" },
        evidence: []
      }
    ],
    sourceMappings: [],
    queryPatterns: [],
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      configurable: true,
      graphDatabase: false,
      versionedDefinitions: true,
      approvalRequiredForChanges: false,
      notes: []
    },
    gaps: [],
    nextActions: []
  };
}

function pipelineOntologyRegistry(): OntologyRegistryResponse {
  return {
    ...ontologyRegistry(),
    summary: {
      ...ontologyRegistry().summary,
      sampleNodes: 1
    },
    objectTypes: [{
      id: "HauntedHouse",
      label: { default: "Haunted House" },
      description: { default: "Pipeline output rows" },
      category: "operational",
      primaryKey: "House Id",
      displayField: "Name",
      dataSources: [PIPELINE_DATA_SOURCE_ID],
      properties: [
        { id: "House Id", label: { default: "House ID" }, type: "string" },
        { id: "Name", label: { default: "Name" }, type: "string" },
        { id: "Embedding", label: { default: "Embedding" }, type: "vector" },
        { id: "Description", label: { default: "Description" }, type: "string" }
      ],
      tools: []
    }],
    dataSources: [{
      id: PIPELINE_DATA_SOURCE_ID,
      label: { default: "Pipeline output" },
      kind: "dataset",
      status: "ready",
      description: { default: "pipeline output" },
      evidence: []
    }]
  };
}

function projectService(): PlatformProjectService {
  const unsupported = async () => {
    throw new Error("unsupported test method");
  };
  return {
    listProjects: unsupported,
    getProject: async (projectId) => ({
      ok: true,
      kind: "platform_project",
      generatedAt: "2026-05-31T00:00:00.000Z",
      project: {
        projectId,
        name: "Project A",
        description: "",
        role: "owner",
        status: "active",
        icon: "folder-open",
        portfolio: "test",
        tags: [],
        members: [],
        createdAt: "2026-05-31T00:00:00.000Z",
        createdBy: "test",
        updatedAt: "2026-05-31T00:00:00.000Z",
        updatedBy: "test",
        metadata: {}
      }
    }),
    createProject: unsupported,
    listProjectMembers: unsupported,
    updateProjectMember: unsupported,
    removeProjectMember: unsupported,
    listResourceTypes: unsupported,
    listResources: unsupported,
    createResource: unsupported,
    updateResource: unsupported,
    archiveResource: unsupported,
    listResourceFiles: async (projectId, resourceId, options) => {
      assert.equal(projectId, "project-a");
      assert.equal(resourceId, "resource:with:colon");
      assert.equal(options?.actor, "verified-user");
      assert.deepEqual(options?.actorGroups, ["project-group"]);
      return {
    ok: true,
    kind: "platform_project_resource_files",
    generatedAt: "2026-05-31T00:00:00.000Z",
    total: 1,
    items: [
        {
            projectId: "project-a",
            resourceId: "resource:with:colon",
            fileId: "file-a",
            fileName: "sales.csv",
            mimeType: "text/csv",
            sizeBytes: 75,
            sha256: "test",
            createdAt: "2026-05-31T00:00:00.000Z",
            createdBy: "test"
        }
    ],
    page: { limit: 500, nextCursor: null }
};
    },
    readResourceFile: async (projectId, resourceId, _fileId, options) => {
      assert.equal(projectId, "project-a");
      assert.equal(resourceId, "resource:with:colon");
      assert.equal(options?.actor, "verified-user");
      assert.deepEqual(options?.actorGroups, ["project-group"]);
      return {
        file: {
          projectId: "project-a",
          resourceId: "resource:with:colon",
          fileId: "file-a",
          fileName: "sales.csv",
          mimeType: "text/csv",
          sizeBytes: 75,
          sha256: "test",
          createdAt: "2026-05-31T00:00:00.000Z",
          createdBy: "test"
        },
        content: Buffer.from(
          "Order Id,Product Name,Units Sold,Duration\nSO-1,Standing Desk,1,\nSO-2,Chair,2,102600000\n",
          "utf8"
        )
      };
    }
  };
}

function relationshipProjectService(csv: string): PlatformProjectService {
  return {
    ...projectService(),
    listResourceFiles: async (projectId, resourceId, options) => {
      assert.equal(projectId, "project-a");
      assert.equal(resourceId, "relationship-resource");
      assert.equal(options?.actor, "verified-user");
      return {
    ok: true,
    kind: "platform_project_resource_files",
    generatedAt: "2026-05-31T00:00:00.000Z",
    total: 1,
    items: [{
            projectId,
            resourceId,
            fileId: "relationship-file",
            fileName: "relationships.csv",
            mimeType: "text/csv",
            sizeBytes: Buffer.byteLength(csv),
            sha256: "relationship-test",
            createdAt: "2026-05-31T00:00:00.000Z",
            createdBy: "test"
        }],
    page: { limit: 500, nextCursor: null }
};
    },
    readResourceFile: async (projectId, resourceId, _fileId, options) => {
      assert.equal(projectId, "project-a");
      assert.equal(resourceId, "relationship-resource");
      assert.equal(options?.actor, "verified-user");
      return {
        file: {
          projectId,
          resourceId,
          fileId: "relationship-file",
          fileName: "relationships.csv",
          mimeType: "text/csv",
          sizeBytes: Buffer.byteLength(csv),
          sha256: "relationship-test",
          createdAt: "2026-05-31T00:00:00.000Z",
          createdBy: "test"
        },
        content: Buffer.from(csv, "utf8")
      };
    }
  };
}

function pipelineRelationshipProjectService(): PlatformProjectService {
  const source = relationshipProjectService(
    "Call Id,Vessel Id,Vessel Record Id,Vessel Name\nPC-1,V-1,VR-1,Alpha\n"
  );
  return {
    ...source,
    getResource: async (projectId, resourceId, options) => {
      assert.equal(projectId, "project-a");
      assert.equal(options?.actor, "verified-user");
      if (resourceId === "relationship-resource") {
        return {
          ok: true,
          kind: "platform_project_resource",
          generatedAt: "2026-05-31T00:00:00.000Z",
          resource: {
            projectId,
            resourceId,
            name: "Relationship dataset",
            kind: "file",
            resourceType: "upload-files",
            status: "active",
            icon: "th",
            createdAt: "2026-05-31T00:00:00.000Z",
            createdBy: "test",
            updatedAt: "2026-05-31T00:00:00.000Z",
            updatedBy: "test",
            tags: [],
            metadata: {}
          }
        };
      }
      assert.equal(resourceId, "pipeline-resource");
      return {
        ok: true,
        kind: "platform_project_resource",
        generatedAt: "2026-05-31T00:00:00.000Z",
        resource: {
          projectId,
          resourceId,
          name: "Relationship pipeline",
          kind: "workspace",
          resourceType: "data-pipeline",
          status: "active",
          icon: "flow-linear",
          createdAt: "2026-05-31T00:00:00.000Z",
          createdBy: "test",
          updatedAt: "2026-05-31T00:00:00.000Z",
          updatedBy: "test",
          tags: [],
          metadata: {
            pipelineWorkspace: {
              version: 1,
              layout: {},
              localUploads: [],
              localTransforms: [],
              localJoins: [],
              localOutputs: [{
                id: "relationship-output",
                sourceNodeId: "join-a",
                targetName: "Port call vessels",
                createdAt: "2026-05-31T00:00:00.000Z",
                preview: {
                  kind: "tabular",
                  fileName: "port-call-vessels.csv",
                  mimeType: "text/csv",
                  sizeBytes: 20,
                  columns: [],
                  rows: [],
                  rowCount: 0,
                  datasetName: "Port call vessels"
                }
              }],
              deployment: {
                status: "succeeded",
                deployedAt: "2026-05-31T00:05:00.000Z",
                deployedBy: "verified-user",
                executionId: "pipeline-relationship-a",
                artifacts: [{
                  targetId: "relationship-output",
                  nodeKind: "localOutput",
                  datasetName: "Port call vessels",
                  materializedAt: "2026-05-31T00:05:00.000Z",
                  rowCount: 1,
                  columns: [
                    { key: "Call Id", label: "Call Id", type: "String", origin: "Port call vessels" },
                    { key: "Vessel Record Id", label: "Vessel Record Id", type: "String", origin: "Port call vessels" }
                  ],
                  rows: [["PC-1", "VR-1"]],
                  provenance: {
                    provider: "pipeline_workspace_local_output",
                    sourceIds: ["relationship-source"],
                    syncIds: [],
                    security: { markings: [] },
                    diagnostics: []
                  }
                }]
              }
            }
          }
        }
      };
    }
  };
}

function pipelineProjectService(deployed = true, includeOntologyOutput = true): PlatformProjectService {
  return {
    ...projectService(),
    getResource: async (projectId, resourceId, options) => {
      assert.equal(projectId, "project-a");
      assert.equal(resourceId, "pipeline-resource");
      assert.equal(options?.actor, "verified-user");
      return {
        ok: true,
        kind: "platform_project_resource",
        generatedAt: "2026-05-31T00:00:00.000Z",
        resource: {
          projectId,
          resourceId,
          name: "Pipeline",
          kind: "workspace",
          resourceType: "data-pipeline",
          status: "draft",
          icon: "flow-linear",
          createdAt: "2026-05-31T00:00:00.000Z",
          createdBy: "test",
          updatedAt: "2026-05-31T00:00:00.000Z",
          updatedBy: "test",
          tags: [],
          metadata: {
            pipelineWorkspace: {
              version: 1,
              layout: {},
              localUploads: [],
              localTransforms: [],
              localJoins: [],
              localOutputs: [{
                id: "output-haunted-house",
                sourceNodeId: "transform-a",
                targetName: "Haunted House",
                createdAt: "2026-05-31T00:00:00.000Z",
                preview: {
                  kind: "tabular",
                  fileName: "Haunted House.csv",
                  mimeType: "text/csv",
                  sizeBytes: 100,
                  columns: [
                    { key: "House Id", label: "House Id", type: "String", origin: "Haunted House" },
                    { key: "Name", label: "Name", type: "String", origin: "Haunted House" },
                    { key: "Embedding", label: "Embedding", type: "embeddedvector", origin: "Haunted House" },
                    { key: "Description", label: "Description", type: "String", origin: "Haunted House" }
                  ],
                  rows: [["H3", "The Soggy Bog", "[0.1, 0.2, 0.3]", "A silted shack among cypress knees"]],
                  rowCount: 1,
                  datasetName: "Haunted House"
                },
                ...(includeOntologyOutput ? { ontologyOutput: {
                  objectTypeName: "Haunted House",
                  objectTypePluralName: "Haunted Houses",
                  objectTypeId: "HauntedHouse",
                  primaryKeyColumnKey: "House Id",
                  fields: []
                } } : {})
              }],
              deployment: deployed ? {
                status: "succeeded",
                deployedAt: "2026-05-31T00:05:00.000Z",
                deployedBy: "verified-user",
                executionId: "pipeline-execution-a",
                artifacts: [{
                  targetId: "output-haunted-house",
                  nodeKind: "localOutput",
                  datasetName: "Haunted House",
                  materializedAt: "2026-05-31T00:05:00.000Z",
                  rowCount: 1,
                  columns: [
                    { key: "House Id", label: "House Id", type: "String", origin: "Haunted House" },
                    { key: "Name", label: "Name", type: "String", origin: "Haunted House" },
                    { key: "Embedding", label: "Embedding", type: "embeddedvector", origin: "Haunted House" },
                    { key: "Description", label: "Description", type: "String", origin: "Haunted House" }
                  ],
                  rows: [["H3", "The Soggy Bog", "[0.1, 0.2, 0.3]", "A silted shack among cypress knees"]],
                  provenance: {
                    provider: "pipeline_workspace_local_output",
                    sourceIds: ["project-dataset-a"],
                    syncIds: [],
                    security: { markings: [] },
                    diagnostics: []
                  }
                }]
              } : { status: "idle" }
            }
          }
        }
      };
    },
    listResourceFiles: async () => {
      throw new Error("pipeline deployment artifact rows should be used before project files");
    }
  };
}

function forbiddenProjectService(): PlatformProjectService {
  const fail = async (): Promise<never> => {
    throw new Error("project files should not be read without access");
  };
  return {
    ...projectService(),
    listResourceFiles: fail,
    readResourceFile: fail
  } as unknown as PlatformProjectService;
}

function objectAccess(): PlatformObjectSetAccessRequest {
  return {
    mode: "read",
    projectId: "project-a",
    resourceId: "resource:with:colon",
    principal: {
      id: "verified-user",
      displayName: "Verified User",
      roles: [],
      groups: ["project-group"],
      permissions: [],
      source: "verified_session"
    }
  };
}

function nonDelimitedProjectService(): PlatformProjectService {
  return {
    ...projectService(),
    listResourceFiles: async () => ({
    ok: true,
    kind: "platform_project_resource_files",
    generatedAt: "2026-05-31T00:00:00.000Z",
    total: 1,
    items: [
        {
            projectId: "project-a",
            resourceId: "resource:with:colon",
            fileId: "file-pdf",
            fileName: "sales.pdf",
            mimeType: "application/pdf",
            sizeBytes: 10,
            sha256: "test",
            createdAt: "2026-05-31T00:00:00.000Z",
            createdBy: "test"
        }
    ],
    page: { limit: 500, nextCursor: null }
}),
    readResourceFile: async () => {
      throw new Error("non-delimited files should not be read as dataset rows");
    }
  };
}
