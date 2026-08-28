import { describe, expect, it } from "vitest";
import type { DataConnectionSourcePreviewResponse, DataConnectionSourceSchemaResponse } from "#shared/data-connection";
import type { DataConnectionRegistryResponse } from "../../../shared/types";
import { sourceExploreResources, sourceExploreSyncPlanSteps, type Agent, type Source, type SourceField, type Sync, type Webhook } from "./dataConnectionModel";
import {
  activePreviewForSource,
  activeSchemaForSource,
  activeSourceDetailPanelData,
  filterSourceFields,
  previewPanelModel,
  previewRequestModel,
  previewSummary
} from "./dataConnectionPreviewModel";

const labels = {
  authMode: "Auth mode",
  endpoint: "Endpoint",
  health: "Health",
  lastCheckedAt: "Last checked",
  notAvailable: "N/A",
  owner: "Owner",
  sourceId: "Source ID",
  runtime: "Runtime",
  system: "System",
  configuredStatus: "Configured"
};

function field(name: string, type: string, origin: string, linked = 1): SourceField {
  return { name, type, origin, linked };
}

function makeSource(overrides: Partial<Source> = {}): Source {
  return {
    id: "source-1",
    name: "Source One",
    kind: "postgres",
    status: "ready",
    runtime: "postgres_client",
    system: "Postgres",
    description: "Source description",
    owner: "data-owner",
    authMode: "basic",
    ontologyDataSources: ["ods-1"],
    capabilities: ["read"],
    syncIds: [],
    agentIds: [],
    webhookIds: [],
    health: {
      configured: true,
      lastCheckedAt: "2026-05-24T00:00:00.000Z",
      diagnostics: []
    },
    ...overrides
  };
}

function makeSync(id: string, sourceId = "source-1"): Sync {
  return {
    id,
    sourceId,
    name: id,
    mode: "batch",
    status: "ready",
    target: `target-${id}`,
    description: `Sync ${id}`,
    schedule: "manual",
    tools: [],
    blockers: []
  };
}

function makeAgent(id: string, sourceId = "source-1"): Agent {
  return {
    id,
    sourceId,
    name: id,
    runtime: "local_store",
    status: "ready",
    host: "localhost",
    capabilities: [],
    diagnostics: []
  };
}

function makeWebhook(id: string, sourceId = "source-1"): Webhook {
  return {
    id,
    sourceId,
    name: id,
    direction: "inbound",
    status: "ready",
    endpointPolicy: "signed",
    actionTypes: [],
    guardrails: [],
    description: `Webhook ${id}`
  };
}

function makeRegistry(source: Source, overrides: Partial<DataConnectionRegistryResponse> = {}): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-05-24T00:00:00.000Z",
    version: "test",
    summary: {
      sources: 1,
      syncs: 0,
      agents: 0,
      webhooks: 0,
      ready: 1,
      partial: 0,
      blocked: 0,
      planned: 0
    },
    sources: [source],
    sourceInstances: [],
    syncs: [],
    agents: [],
    webhooks: [],
    configuration: {
      configured: true,
      root: ".",
      mode: "configured_overlay",
      files: [],
      validation: {
        ok: true,
        errors: [],
        warnings: []
      }
    },
    governance: {
      credentialStorage: "local",
      writebackPolicy: "disabled",
      audit: []
    },
    gaps: [],
    nextActions: [],
    ...overrides
  };
}

function makePreview(overrides: Partial<DataConnectionSourcePreviewResponse> = {}): DataConnectionSourcePreviewResponse {
  return {
    ok: true,
    kind: "data_connection_source_preview",
    generatedAt: "2026-05-24T00:00:00.000Z",
    sourceId: "source-1",
    sourceName: "Source One",
    sampledAt: "2026-05-24T01:00:00.000Z",
    fields: [field("preview_name", "string", "preview")],
    rows: [["value"]],
    rowCount: 12,
    masked: false,
    provenance: {
      provider: "connector_preview",
      actionable: true,
      actionability: "actionable_snapshot",
      syncIds: [],
      ontologyDataSources: []
    },
    ...overrides
  };
}

describe("dataConnectionPreviewModel", () => {
  it("filters source fields with the existing query semantics and column limit", () => {
    const fields = [
      field("Part Number", "string", "public.parts"),
      field("Owner Email", "string", "private.users"),
      field("Created At", "timestamp", "public.parts")
    ];

    expect(filterSourceFields(fields, "PUBLIC string", 5).map((item) => item.name)).toEqual(["Part Number"]);
    expect(filterSourceFields(fields, "parts", 1).map((item) => item.name)).toEqual(["Part Number"]);
    expect(filterSourceFields(fields, "", 2).map((item) => item.name)).toEqual(["Part Number", "Owner Email"]);
  });

  it("builds preview request fields, field names, and stable key from visible fields", () => {
    const fields = Array.from({ length: 10 }, (_, index) => field(`field_${index + 1}`, "string", "source"));

    const capped = previewRequestModel(fields, 50);
    expect(capped.fields.map((item) => item.name)).toEqual([
      "field_1",
      "field_2",
      "field_3",
      "field_4",
      "field_5",
      "field_6",
      "field_7",
      "field_8",
      "field_9",
      "field_10"
    ]);
    expect(capped.fieldNames).toEqual(capped.fields.map((item) => item.name));
    expect(capped.fieldNamesKey).toBe("field_1|field_2|field_3|field_4|field_5|field_6|field_7|field_8|field_9|field_10");
    expect(capped.limit).toBe(20);

    expect(previewRequestModel(fields, 3).fieldNames).toEqual(["field_1", "field_2", "field_3"]);
  });

  it("ignores stale schema and preview responses from another source", () => {
    const schema: DataConnectionSourceSchemaResponse = {
      ok: true,
      kind: "data_connection_source_schema",
      generatedAt: "2026-05-24T00:00:00.000Z",
      sourceId: "source-1",
      sourceName: "Source One",
      sampledAt: "2026-05-24T00:00:00.000Z",
      fields: [field("id", "string", "source")],
      provenance: {
        provider: "connector_snapshot",
        actionable: true,
        actionability: "actionable_snapshot",
        syncIds: [],
        ontologyDataSources: []
      }
    };
    const preview = makePreview();

    expect(activeSchemaForSource(schema, "source-1")).toBe(schema);
    expect(activeSchemaForSource(schema, "source-2")).toBeNull();
    expect(activePreviewForSource(preview, "source-1")).toBe(preview);
    expect(activePreviewForSource(preview, "source-2")).toBeNull();
  });

  it("computes preview summary and table data without UI branching", () => {
    const preview = makePreview();

    expect(previewSummary({
      status: "loading",
      preview,
      errorLabel: "Unavailable",
      loadingLabel: "Loading",
      noRowsLoadedLabel: "No rows"
    })).toBe("Loading");

    const model = previewPanelModel({
      preview,
      status: "ready",
      errorLabel: "Unavailable",
      loadingLabel: "Loading",
      noRowsLoadedLabel: "No rows"
    });

    expect(model.status).toBe("ready");
    expect(model.fields).toBe(preview.fields);
    expect(model.rows).toEqual([["value"]]);
    expect(model.rowCount).toBe(12);
    expect(model.summary).toBe("connector_preview / actionable_snapshot - 2026-05-24T01:00:00.000Z");

    expect(previewPanelModel({
      preview: null,
      status: "error",
      errorLabel: "Unavailable",
      loadingLabel: "Loading",
      noRowsLoadedLabel: "No rows"
    })).toMatchObject({
      status: "error",
      fields: [],
      rows: [],
      rowCount: null,
      summary: "Unavailable"
    });

    expect(() => previewPanelModel({
      preview: null,
      status: "ready",
      errorLabel: "Unavailable",
      loadingLabel: "Loading",
      noRowsLoadedLabel: "No rows"
    })).toThrow("requires connector preview evidence");
  });

  it("precomputes active source detail panel data from registry relationships", () => {
    const source = makeSource({
      endpoint: undefined,
      health: {
        configured: true,
        lastCheckedAt: "2026-05-24T02:00:00.000Z",
        diagnostics: ["slow"],
      },
      syncIds: ["sync-b"],
      agentIds: ["agent-a"],
      webhookIds: ["webhook-a"],
      capabilities: ["read", "sample"],
      ontologyDataSources: ["ods-a"],
      projectBindings: [{
        projectId: "project-one",
        resourceId: "resource-sales",
        dataSourceId: "dataset:project-one:resource-sales",
        origin: "ontology_dataset"
      }]
    });
    const registry = makeRegistry(source, {
      syncs: [makeSync("sync-a"), makeSync("sync-b"), makeSync("sync-other", "source-2")],
      agents: [makeAgent("agent-a"), makeAgent("agent-other", "source-2")],
      webhooks: [makeWebhook("webhook-a")]
    });

    const detail = activeSourceDetailPanelData(registry, source, labels);

    expect(detail.syncs.map((sync) => sync.id)).toEqual(["sync-b"]);
    expect(detail.agents.map((agent) => agent.id)).toEqual(["agent-a"]);
    expect(detail.webhooks.map((webhook) => webhook.id)).toEqual(["webhook-a"]);
    expect(detail.relationCount).toBe(3);
    expect(detail.rows).toEqual([
      ["Source ID", "source-1"],
      ["Owner", "data-owner"],
      ["System", "Postgres"],
      ["Runtime", "postgres_client"],
      ["Auth mode", "Username and password"],
      ["Endpoint", "N/A"],
      ["Health", "Not available"],
      ["Last checked", "2026-05-24T02:00:00.000Z"]
    ]);
    expect(detail.capabilities).toEqual(["read", "sample"]);
    expect(detail.ontologyDataSources).toEqual(["ods-a"]);
    expect(detail.projectBindings).toEqual(["project-one / resource-sales"]);
    expect(detail.diagnostics).toEqual(["slow"]);
  });

  it("uses backend-projected sync ids for saved Windchill entity-set source details", () => {
    const source = makeSource({
      id: "data-connection-windchill-users",
      kind: "windchill-wrs",
      runtime: "external_http",
      system: "PTC Windchill",
      syncIds: ["sync-windchill-wrs-coverage"],
      objectRefs: ["entityset:PrincipalMgmt/Users"]
    });
    const registry = makeRegistry(source, {
      syncs: [
        makeSync("sync-windchill-wrs-coverage", "source-windchill-wrs-core"),
        makeSync("sync-windchill-principal-directory", "source-windchill-wrs-core")
      ]
    });

    const detail = activeSourceDetailPanelData(registry, source, labels);

    expect(detail.syncs.map((sync) => sync.id)).toEqual(["sync-windchill-wrs-coverage"]);
  });

  it("preserves the connector-reported endpoint and health summary in source details", () => {
    const source = makeSource({
      endpoint: "http://127.0.0.1:9000",
      health: {
        configured: true,
        summary: "Connected to http://127.0.0.1:9000",
        diagnostics: []
      }
    });

    const detail = activeSourceDetailPanelData(makeRegistry(source), source, labels);

    expect(detail.rows).toContainEqual(["Endpoint", "http://127.0.0.1:9000"]);
    expect(detail.rows).toContainEqual(["Health", "Connected to http://127.0.0.1:9000"]);
  });

  it("preserves provider identities and endpoints without display aliases", () => {
    const s3 = makeSource({
      id: "source-s3-minio-local",
      name: "S3-compatible Object Storage",
      kind: "s3",
      system: "MinIO S3",
      runtime: "s3_client",
      endpoint: "http://127.0.0.1:9000/foundry-platform-demo/foundry/source/",
      health: {
        configured: true,
        diagnostics: ["Using local MinIO as an S3-compatible development endpoint."]
      }
    });
    const seed = makeSource({
      id: "source-manufacturing-erp-seed",
      name: "ERP",
      kind: "synthetic_seed",
      system: "ERP",
      runtime: "local_filesystem",
      authMode: "none",
      endpoint: "D:\\foundry_seed\\manufacturing_demo\\erp.json"
    });

    const s3Detail = activeSourceDetailPanelData(makeRegistry(s3), s3, labels);
    const seedDetail = activeSourceDetailPanelData(makeRegistry(seed), seed, labels);

    expect(s3Detail.rows).toContainEqual(["Source ID", "source-s3-minio-local"]);
    expect(s3Detail.rows).toContainEqual(["System", "MinIO S3"]);
    expect(s3Detail.rows).toContainEqual(["Runtime", "s3_client"]);
    expect(s3Detail.rows).toContainEqual(["Endpoint", "http://127.0.0.1:9000/foundry-platform-demo/foundry/source/"]);
    expect(s3Detail.diagnostics).toEqual(["Using local MinIO as an S3-compatible development endpoint."]);
    expect(seedDetail.rows).toContainEqual(["Source ID", "source-manufacturing-erp-seed"]);
    expect(seedDetail.rows).toContainEqual(["Runtime", "local_filesystem"]);
    expect(seedDetail.rows).toContainEqual(["Endpoint", "D:\\foundry_seed\\manufacturing_demo\\erp.json"]);
  });

  it("returns empty detail data when no source is active", () => {
    expect(activeSourceDetailPanelData(makeRegistry(makeSource()), null, labels)).toMatchObject({
      source: null,
      syncs: [],
      agents: [],
      webhooks: [],
      relationCount: 0,
      rows: []
    });
  });

  it("models selected resources as sync planning scope instead of sync creation", () => {
    expect(sourceExploreSyncPlanSteps.map((step) => step.id)).toEqual(["scope", "contract", "asset"]);
    expect(sourceExploreSyncPlanSteps.map((step) => step.titleKey)).toEqual([
      "dataConnection.syncPlanScopeTitle",
      "dataConnection.syncPlanContractTitle",
      "dataConnection.syncPlanAssetTitle"
    ]);
  });

  it("maps discovered Codebeamer tracker refs into source explorer resources", () => {
    const source = makeSource({
      id: "source-codebeamer-rest",
      kind: "codebeamer_rest",
      runtime: "external_http",
      system: "PTC Codebeamer"
    });
    const resources = sourceExploreResources(source, [], null, [{
      objectRef: "tracker:4322",
      name: "Requirements",
      type: "tracker",
      path: "DPT / Requirements",
      childCount: 12,
      metadata: { trackerId: "4322" }
    }], "en-US", (count) => `${count} rows`);

    expect(resources[0]).toMatchObject({
      id: "tracker:4322",
      name: "Requirements",
      path: "DPT / Requirements",
      size: "12 rows",
      kind: "table",
      objectRef: "tracker:4322"
    });
    expect(resources[0]?.lastUpdated).toContain("May 24, 2026");
  });

  it("keeps saved Codebeamer tracker refs selectable when discovery has no exact match", () => {
    const source = makeSource({
      id: "data-connection-codebeamer-rest-tracker:3253",
      kind: "codebeamer-rest",
      runtime: "external_http",
      system: "PTC Codebeamer",
      objectRefs: ["tracker:3253"]
    });
    const sync = {
      ...makeSync("sync-codebeamer-tracker-items", source.id),
      name: "Codebeamer tracker item preview",
      target: "Tracker item snapshots / official demo/raw",
      rows: 5,
      objectRefs: ["tracker:3253"]
    };
    const resources = sourceExploreResources(source, [sync], null, [], "en-US", (count) => `${count} rows`);

    expect(resources).toEqual([expect.objectContaining({
      id: "tracker:3253",
      name: "Codebeamer tracker item preview",
      path: "Tracker item snapshots / official demo/raw",
      size: "5 rows",
      kind: "table",
      objectRef: "tracker:3253"
    })]);
  });

  it("uses the authoritative sync target for Postgres explorer resources", () => {
    const source = makeSource({ id: "source-postgres-orders" });
    const sync = {
      ...makeSync("sync-postgres-orders", source.id),
      target: "warehouse.customer_orders",
      rows: 42
    };
    const resources = sourceExploreResources(source, [sync], null, [], "en-US", (count) => `${count} rows`);

    expect(resources).toEqual([expect.objectContaining({
      id: "source-postgres-orders:warehouse.customer_orders",
      name: "customer_orders",
      path: "warehouse.customer_orders",
      size: "42 rows",
      kind: "table"
    })]);
    expect(resources[0]?.path).not.toContain("foundry_platform_connector_demo");
  });

  it("does not synthesize a Postgres table without preview or sync evidence", () => {
    const source = makeSource({ id: "source-postgres-empty" });
    const resources = sourceExploreResources(source, [], null, [], "en-US", (count) => `${count} rows`);

    expect(resources).toEqual([]);
  });

  it("does not synthesize S3 or Redis resource identities for rows without keys", () => {
    const s3 = makeSource({ runtime: "s3_client" });
    const redis = makeSource({ runtime: "redis_client" });
    const s3Preview = {
      ...makePreview(),
      fields: [field("Object Key", "string", "S3")],
      rows: [[""]],
      rowCount: 1
    };
    const redisPreview = {
      ...makePreview(),
      fields: [field("Key", "string", "Redis")],
      rows: [[""]],
      rowCount: 1
    };

    expect(sourceExploreResources(s3, [], s3Preview, [], "en-US", String)).toEqual([]);
    expect(sourceExploreResources(redis, [], redisPreview, [], "en-US", String)).toEqual([]);
  });

  it("maps discovered Windchill WRS domain and entity-set refs into source explorer resources", () => {
    const source = makeSource({
      id: "source-windchill-wrs-core",
      kind: "windchill-wrs",
      runtime: "external_http",
      system: "PTC Windchill"
    });
    const resources = sourceExploreResources(source, [], null, [{
      objectRef: "domain:ProdMgmt",
      name: "ProdMgmt domain",
      type: "windchill_wrs_domain",
      path: "/Windchill/servlet/odata/ProdMgmt",
      childCount: 1,
      metadata: { domain: "ProdMgmt", entitySetCount: "1" }
    }, {
      objectRef: "entityset:ProdMgmt/Parts",
      name: "Parts",
      type: "windchill_wrs_entity_set",
      path: "/Windchill/servlet/odata/ProdMgmt/Parts",
      metadata: { domain: "ProdMgmt", entitySet: "Parts", discovery: "metadata" }
    }], "en-US", (count) => `${count} rows`);

    expect(resources).toEqual([
      expect.objectContaining({
        id: "domain:ProdMgmt",
        name: "ProdMgmt domain",
        path: "/Windchill/servlet/odata/ProdMgmt",
        size: "1 rows",
        kind: "resource",
        objectRef: "domain:ProdMgmt"
      }),
      expect.objectContaining({
        id: "entityset:ProdMgmt/Parts",
        name: "Parts",
        path: "/Windchill/servlet/odata/ProdMgmt/Parts",
        size: "",
        kind: "table",
        objectRef: "entityset:ProdMgmt/Parts"
      })
    ]);
  });
});
