import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DataConnectionMirroredDatasetRowRecord } from "#shared/data-connection";
import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type { PlatformFoundryConfigService } from "../../core/runtime/platform_runtime_services.js";
import type { DataConnectionMirrorDatasetPersistence } from "../../data_connection/storage/data_connection_mirror_dataset_persistence.js";
import type { PlatformProjectService } from "../projects/platform_project_contract.js";
import {
  queryValidatedDraftObjectPreviewPage,
  traverseValidatedDraftObjectPreview,
  ValidatedDraftObjectPreviewError
} from "./platform_validated_draft_object_preview.js";

describe("validated draft object preview", () => {
  it("projects a published project object type over its governed mirror Dataset", async () => {
    let observedOptions: Parameters<DataConnectionMirrorDatasetPersistence["listRowsPage"]>[1];
    const persistence = mirrorPersistence(async (_namespace, options) => {
      observedOptions = options;
      return {
        rows: [mirrorRow("rest:records")],
        limit: options?.limit ?? 100,
        summary: { total: 24, active: 24, deleted: 0 }
      };
    });
    const publishedDraft = draft("project-hk", true, "HongKongSchool");
    const publishedObjectType = (publishedDraft.payload as { objectTypes: OntologyRegistryResponse["objectTypes"] }).objectTypes[0]!;
    publishedObjectType.dataSources = ["dataset:project-hk:school-source"];
    const ontology = emptyRegistry();
    ontology.objectTypes = [publishedObjectType];

    const response = await queryValidatedDraftObjectPreviewPage({
      persistence,
      foundryConfig: foundryConfig([]),
      ontology,
      namespace: "runtime-one",
      tenant: { organizationId: "org-one", spaceId: "space-one" },
      projectId: "project-hk",
      query: { objectTypeId: "HongKongSchool", projectId: "project-hk", limit: 100 }
    });

    assert.deepEqual(observedOptions?.filters, {
      projectId: "project-hk",
      resourceId: "school-source"
    });
    assert.equal(response.total, 24);
    assert.equal(response.items[0]?.objectTypeId, "HongKongSchool");
  });

  it("projects a validated project draft over scoped mirror rows with an opaque advancing cursor", async () => {
    let observedOptions: Parameters<DataConnectionMirrorDatasetPersistence["listRowsPage"]>[1];
    const persistence = mirrorPersistence(async (_namespace, options) => {
      observedOptions = options;
      return {
        rows: [mirrorRow("HongKongSchool")],
        limit: options?.limit ?? 100,
        nextCursor: { updatedAt: "2026-08-08T00:01:00.000Z", rowId: "row-next" },
        summary: { total: 42, active: 42, deleted: 0 }
      };
    });
    const response = await queryValidatedDraftObjectPreviewPage({
      persistence,
      foundryConfig: foundryConfig([draft("project-hk", true, "HongKongSchool")]),
      ontology: emptyRegistry(),
      namespace: "runtime-one",
      tenant: { organizationId: "org-one", spaceId: "space-one" },
      projectId: "project-hk",
      query: { objectTypeId: "HongKongSchool", projectId: "project-hk", limit: 2_000 }
    });

    assert.deepEqual(observedOptions?.filters, {
      projectId: "project-hk",
      targetObjectTypeId: "HongKongSchool"
    });
    assert.equal(response.total, 42);
    assert.equal(response.page.nextCursor !== null, true);
    assert.ok(response.page.nextCursor);
    assert.equal(response.items[0]?.displayName, "Harbour School");
    assert.equal(response.items[0]?.properties.longitude, 114.173225);
    assert.equal(response.items[0]?.properties.latitude, 22.31465);
    assert.equal(response.items[0]?.spatial?.pointBindings[0]?.bindingId, "school-position");
  });

  it("resolves a draft semantic object through its materialized project Dataset resource", async () => {
    let observedOptions: Parameters<DataConnectionMirrorDatasetPersistence["listRowsPage"]>[1];
    const persistence = mirrorPersistence(async (_namespace, options) => {
      observedOptions = options;
      return {
        rows: [mirrorRow("rest:records")],
        limit: options?.limit ?? 100,
        summary: { total: 1, active: 1, deleted: 0 }
      };
    });
    const boundDraft = draft("project-hk", true, "HongKongSchool");
    const objectType = (boundDraft.payload as { objectTypes: Array<{ dataSources: string[] }> }).objectTypes[0]!;
    objectType.dataSources = ["dataset:project-hk:school-source"];

    const response = await queryValidatedDraftObjectPreviewPage({
      persistence,
      foundryConfig: foundryConfig([boundDraft]),
      ontology: emptyRegistry(),
      namespace: "runtime-one",
      tenant: { organizationId: "org-one", spaceId: "space-one" },
      projectId: "project-hk",
      query: { objectTypeId: "HongKongSchool", projectId: "project-hk", limit: 100 }
    });

    assert.deepEqual(observedOptions?.filters, {
      projectId: "project-hk",
      resourceId: "school-source"
    });
    assert.equal(response.total, 1);
    assert.equal(response.items[0]?.objectTypeId, "HongKongSchool");
    assert.equal(response.items[0]?.properties.targetObjectTypeId, "rest:records");
    assert.equal(response.items[0]?.displayName, "Harbour School");
  });

  it("pages a validated pipeline-output draft over every active project Dataset CSV file", async () => {
    let mirrorCalls = 0;
    const persistence = mirrorPersistence(async () => {
      mirrorCalls += 1;
      return { rows: [], limit: 100 };
    });
    const boundDraft = draft("project-hk", true, "HongKongSchool");
    const objectType = (boundDraft.payload as { objectTypes: Array<Record<string, unknown>> }).objectTypes[0]!;
    objectType.dataSources = ["dataset:project-hk:audio-review-queue"];
    objectType.sourceBlueprint = { kind: "pipeline_output", outputName: "HongKongSchool" };
    const projects = {
      listResourceFiles: async (_projectId: string, _resourceId: string, options?: { cursor?: string }) => ({
        items: [projectFile(options?.cursor ? "file-two" : "file-one")],
        page: { limit: 100, nextCursor: options?.cursor ? null : "page-two" }
      }),
      readResourceFile: async (_projectId: string, _resourceId: string, fileId: string) => ({
        file: projectFile(fileId),
        content: Buffer.from(fileId === "file-one"
          ? "SCHOOL ID,SCHOOL NAME,LONGITUDE,LATITUDE\nS-1,First School,114.1,22.1\n"
          : "SCHOOL ID,SCHOOL NAME,LONGITUDE,LATITUDE\nS-2,Second School,114.2,22.2\n", "utf8")
      })
    } as unknown as PlatformProjectService;
    const base = {
      persistence,
      foundryConfig: foundryConfig([boundDraft]),
      ontology: emptyRegistry(),
      projects,
      objectAccess: { mode: "read" as const, projectId: "project-hk", principal: { id: "reviewer", permissions: [] } },
      namespace: "runtime-one",
      tenant: { organizationId: "org-one", spaceId: "space-one" },
      projectId: "project-hk"
    };
    const first = await queryValidatedDraftObjectPreviewPage({
      ...base,
      query: { objectTypeId: "HongKongSchool", projectId: "project-hk", limit: 1 }
    });
    const second = await queryValidatedDraftObjectPreviewPage({
      ...base,
      query: { objectTypeId: "HongKongSchool", projectId: "project-hk", limit: 1, cursor: first.page.nextCursor ?? undefined }
    });

    assert.equal(mirrorCalls, 0);
    assert.equal(first.total, 2);
    assert.equal(first.page.nextCursor !== null, true);
    assert.equal(first.items[0]?.displayName, "First School");
    assert.equal(second.page.nextCursor !== null, false);
    assert.equal(second.items[0]?.displayName, "Second School");
  });

  it("fails closed for unvalidated, cross-project, filtered, and cursor-rebound reads", async () => {
    let persistenceCalls = 0;
    const persistence = mirrorPersistence(async (_namespace, options) => {
      persistenceCalls += 1;
      return {
        rows: [],
        limit: options?.limit ?? 100,
        nextCursor: { updatedAt: "2026-08-08T00:01:00.000Z", rowId: "row-next" }
      };
    });
    const tenant = { organizationId: "org-one", spaceId: "space-one" };
    const base = {
      persistence,
      ontology: emptyRegistry(),
      namespace: "runtime-one",
      tenant,
      projectId: "project-hk"
    };
    await assert.rejects(
      queryValidatedDraftObjectPreviewPage({
        ...base,
        foundryConfig: foundryConfig([draft("project-hk", false, "HongKongSchool")]),
        query: { objectTypeId: "HongKongSchool", projectId: "project-hk", limit: 100 }
      }),
      (error: unknown) => error instanceof ValidatedDraftObjectPreviewError
        && error.statusCode === 404
    );
    await assert.rejects(
      queryValidatedDraftObjectPreviewPage({
        ...base,
        foundryConfig: foundryConfig([draft("project-other", true, "HongKongSchool")]),
        query: { objectTypeId: "HongKongSchool", projectId: "project-hk", limit: 100 }
      }),
      /validated project draft object type not found/
    );
    await assert.rejects(
      queryValidatedDraftObjectPreviewPage({
        ...base,
        foundryConfig: foundryConfig([draft("project-hk", true, "HongKongSchool")]),
        query: {
          objectTypeId: "HongKongSchool",
          projectId: "project-hk",
          limit: 100,
          filterExpression: { kind: "object_ids", objectIds: ["school-one"] }
        }
      }),
      /complete object type pages only/
    );
    assert.equal(persistenceCalls, 0);

    const first = await queryValidatedDraftObjectPreviewPage({
      ...base,
      foundryConfig: foundryConfig([
        draft("project-hk", true, "HongKongSchool"),
        draft("project-hk", true, "HongKongSchoolCampus")
      ]),
      query: { objectTypeId: "HongKongSchool", projectId: "project-hk", limit: 100 }
    });
    await assert.rejects(
      queryValidatedDraftObjectPreviewPage({
        ...base,
        foundryConfig: foundryConfig([
          draft("project-hk", true, "HongKongSchool"),
          draft("project-hk", true, "HongKongSchoolCampus")
        ]),
        query: {
          objectTypeId: "HongKongSchoolCampus",
          projectId: "project-hk",
          limit: 100,
          cursor: first.page.nextCursor ?? undefined
        }
      }),
      /cursor does not match/
    );
  });

  it("resolves validated project relationship drafts to target object ids", async () => {
    const persistence = mirrorPersistence(async (_namespace, options) => {
      const objectTypeId = options?.filters?.targetObjectTypeId;
      return {
        rows: objectTypeId === "HongKongSchoolSubset"
          ? [mirrorRow("HongKongSchoolSubset")]
          : objectTypeId === "HongKongSchool"
            ? [relationshipTargetRow("HongKongSchool")]
            : [],
        limit: options?.limit ?? 100,
        summary: { total: 1, active: 1, deleted: 0 }
      };
    });
    const response = await queryValidatedDraftObjectPreviewPage({
      persistence,
      foundryConfig: foundryConfig([
        draft("project-hk", true, "HongKongSchoolSubset"),
        draft("project-hk", true, "HongKongSchool"),
        relationshipDraft("project-hk", "subset-school-master", "HongKongSchoolSubset", "HongKongSchool")
      ]),
      ontology: emptyRegistry(),
      namespace: "runtime-one",
      tenant: { organizationId: "org-one", spaceId: "space-one" },
      projectId: "project-hk",
      query: { objectTypeId: "HongKongSchoolSubset", projectId: "project-hk", limit: 100 }
    });

    assert.deepEqual(response.items[0]?.links, {
      "subset-school-master": ["school-master-one"]
    });
  });

  it("fails closed when a many-to-one draft relationship resolves multiple targets", async () => {
    const persistence = mirrorPersistence(async (_namespace, options) => ({
      rows: options?.filters?.targetObjectTypeId === "HongKongSchoolSubset"
        ? [mirrorRow("HongKongSchoolSubset")]
        : [
            relationshipTargetRow("HongKongSchool", "school-master-one"),
            relationshipTargetRow("HongKongSchool", "school-master-two")
          ],
      limit: options?.limit ?? 100,
      summary: { total: 2, active: 2, deleted: 0 }
    }));

    await assert.rejects(queryValidatedDraftObjectPreviewPage({
      persistence,
      foundryConfig: foundryConfig([
        draft("project-hk", true, "HongKongSchoolSubset"),
        draft("project-hk", true, "HongKongSchool"),
        relationshipDraft("project-hk", "subset-school-master", "HongKongSchoolSubset", "HongKongSchool")
      ]),
      ontology: emptyRegistry(),
      namespace: "runtime-one",
      tenant: { organizationId: "org-one", spaceId: "space-one" },
      projectId: "project-hk",
      query: { objectTypeId: "HongKongSchoolSubset", projectId: "project-hk", limit: 100 }
    }), (error: unknown) => error instanceof ValidatedDraftObjectPreviewError
      && error.statusCode === 409
      && error.message.includes("resolved multiple targets"));
  });

  it("traverses validated draft relationships in both directions", async () => {
    const persistence = mirrorPersistence(async (_namespace, options) => ({
      rows: options?.filters?.targetObjectTypeId === "HongKongSchoolSubset"
        ? [mirrorRow("HongKongSchoolSubset")]
        : options?.filters?.targetObjectTypeId === "HongKongSchool"
          ? [relationshipTargetRow("HongKongSchool")]
          : [],
      limit: options?.limit ?? 100,
      summary: { total: 1, active: 1, deleted: 0 }
    }));
    const input = {
      persistence,
      foundryConfig: foundryConfig([
        draft("project-hk", true, "HongKongSchoolSubset"),
        draft("project-hk", true, "HongKongSchool"),
        relationshipDraft("project-hk", "subset-school-master", "HongKongSchoolSubset", "HongKongSchool")
      ]),
      ontology: emptyRegistry(),
      namespace: "runtime-one",
      tenant: { organizationId: "org-one", spaceId: "space-one" },
      projectId: "project-hk"
    };
    const outgoing = await traverseValidatedDraftObjectPreview({
      ...input,
      request: {
        projectId: "project-hk",
        objectTypeId: "HongKongSchoolSubset",
        objectId: "school-one",
        linkTypeId: "subset-school-master",
        direction: "outgoing"
      }
    });
    const incoming = await traverseValidatedDraftObjectPreview({
      ...input,
      request: {
        projectId: "project-hk",
        objectTypeId: "HongKongSchool",
        objectId: "school-master-one",
        linkTypeId: "subset-school-master",
        direction: "incoming"
      }
    });

    assert.deepEqual(outgoing.objectIds, ["school-master-one"]);
    assert.deepEqual(incoming.objectIds, ["school-one"]);
    assert.equal(outgoing.source?.objectId, "school-one");
    assert.equal(incoming.source?.objectId, "school-master-one");
  });
});

function mirrorPersistence(
  listRowsPage: DataConnectionMirrorDatasetPersistence["listRowsPage"]
): DataConnectionMirrorDatasetPersistence {
  return {
    listRows: async () => [],
    listRowsPage,
    listRowEvents: async () => []
  };
}

function projectFile(fileId: string) {
  return {
    projectId: "project-hk",
    resourceId: "audio-review-queue",
    fileId,
    fileName: `${fileId}.csv`,
    mimeType: "text/csv",
    sizeBytes: 100,
    sha256: fileId,
    createdAt: "2026-08-10T00:00:00.000Z",
    createdBy: "test"
  };
}

function foundryConfig(drafts: FoundryConfigDraftRecord[]): PlatformFoundryConfigService {
  return {
    listDrafts: async () => drafts
  } as unknown as PlatformFoundryConfigService;
}

function draft(projectId: string, validationOk: boolean, id: string): FoundryConfigDraftRecord {
  return {
    draftId: `draft-${projectId}-${id}`,
    kind: "ontology",
    title: id,
    status: "validated",
    createdAt: "2026-08-08T00:00:00.000Z",
    updatedAt: "2026-08-08T00:00:00.000Z",
    createdBy: "test",
    projectId,
    projectBinding: { projectId },
    payload: {
      projectId,
      objectTypes: [{
        id,
        projectId,
        label: id,
        description: "Draft school",
        category: "entity",
        primaryKey: "schoolId",
        displayField: "schoolName",
        dataSources: ["data-connection:mirror"],
        properties: [
          { id: "schoolId", label: "School ID", type: "string", sourceField: "SCHOOL ID" },
          { id: "schoolName", label: "School name", type: "string", sourceField: "SCHOOL NAME" },
          { id: "longitude", label: "Longitude", type: "double", sourceField: "LONGITUDE" },
          { id: "latitude", label: "Latitude", type: "double", sourceField: "LATITUDE" }
        ],
        spatial: { pointBindings: [{
          bindingId: "school-position",
          longitudePropertyId: "longitude",
          latitudePropertyId: "latitude",
          spatialReference: { srid: 4326, axisOrder: "longitude_latitude" }
        }] },
        tools: []
      }]
    },
    notes: [],
    validation: {
      ok: validationOk,
      checkedAt: "2026-08-08T00:00:00.000Z",
      errors: validationOk ? [] : ["invalid"],
      warnings: []
    }
  };
}

function relationshipDraft(
  projectId: string,
  id: string,
  from: string,
  to: string
): FoundryConfigDraftRecord {
  return {
    draftId: `draft-${projectId}-${id}`,
    kind: "ontology",
    title: id,
    status: "validated",
    createdAt: "2026-08-08T00:00:00.000Z",
    updatedAt: "2026-08-08T00:00:00.000Z",
    createdBy: "test",
    projectId,
    projectBinding: { projectId },
    payload: {
      projectId,
      links: [{
        id,
        projectId,
        projectBinding: { projectId },
        label: id,
        from,
        to,
        joinMethod: "property",
        cardinality: "many_to_one",
        sourceProperty: "schoolId",
        targetProperty: "schoolId",
        unresolvedTargetPolicy: "omit",
        description: "Validated preview relationship",
        dataSources: ["data-connection:mirror"],
        resolverTools: [],
        implemented: false
      }]
    },
    notes: [],
    validation: {
      ok: true,
      checkedAt: "2026-08-08T00:00:00.000Z",
      errors: [],
      warnings: []
    }
  };
}

function mirrorRow(objectTypeId: string): DataConnectionMirroredDatasetRowRecord {
  return {
    rowId: "row-school-one",
    mirrorId: "mirror-school",
    projectId: "project-hk",
    resourceId: "school-source",
    resourceType: "data-connection-source",
    sourceId: "school-source",
    sourcePrimaryKey: "school-one",
    targetDatasetId: "dataset:schools",
    targetObjectTypeId: objectTypeId,
    payload: {
      "SCHOOL ID": "school-one",
      "SCHOOL NAME": "Harbour School",
      LONGITUDE: "114.173225",
      LATITUDE: "22.314650"
    },
    contentDigest: "sha256:school-one",
    searchText: "Harbour School",
    latestEventId: "event-one",
    lastRunId: "run-one",
    active: true,
    firstSeenAt: "2026-08-08T00:00:00.000Z",
    updatedAt: "2026-08-08T00:00:00.000Z",
    diagnostics: [],
    provenance: { provider: "source_mirror", sourceSystem: "data-gov-hk" }
  };
}

function relationshipTargetRow(
  objectTypeId: string,
  sourcePrimaryKey = "school-master-one"
): DataConnectionMirroredDatasetRowRecord {
  return {
    ...mirrorRow(objectTypeId),
    rowId: `row-${sourcePrimaryKey}`,
    sourcePrimaryKey,
    payload: {
      "SCHOOL ID": "school-one",
      "SCHOOL NAME": "Harbour School master",
      LONGITUDE: "114.173225",
      LATITUDE: "22.314650"
    }
  };
}

function emptyRegistry(): OntologyRegistryResponse {
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-08-08T00:00:00.000Z",
    version: "test",
    objectTypes: [],
    links: [],
    dataSources: [],
    sourceMappings: [],
    queryPatterns: [],
    sharedProperties: [],
    groups: [],
    interfaces: [],
    valueTypes: [],
    ontologyCodeRepositories: [],
    summary: { nodeTypes: 0, linkTypes: 0, dataSources: 0, queryPatterns: 0, implementedLinks: 0, sampleNodes: 0 },
    configuration: {
      configured: true,
      mode: "configured_overlay",
      root: "test",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: { configurable: true, graphDatabase: false, versionedDefinitions: true, approvalRequiredForChanges: true, notes: [] },
    gaps: [],
    nextActions: []
  };
}
