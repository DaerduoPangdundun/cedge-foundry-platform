import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import type { PlatformProjectResourceRecord } from "../../platform/projects/platform_project_contract.js";
import {
  configuredSourceRuntimeAdapter,
  configuredSourceRuntimeAdapters,
  CONFIGURED_SOURCE_RUNTIME_LOOKUP_CONCURRENCY
} from "./configured_source_runtime.js";

const TEST_SCOPE = { projectId: "project-one", organizationId: "org-one", spaceId: "space-one" } as const;

describe("configured source runtime adapter", () => {
  it("bounds configured source lookups while preserving source order", async () => {
    const sourceIds = Array.from({ length: 24 }, (_, index) => `source-${index}`);
    let activeLookups = 0;
    let peakLookups = 0;

    const adapters = await configuredSourceRuntimeAdapters({
      sourceIds,
      scope: TEST_SCOPE,
      registry: registry(sourceIds[0]!)
    }, async ({ sourceId }) => {
      activeLookups += 1;
      peakLookups = Math.max(peakLookups, activeLookups);
      await Promise.resolve();
      activeLookups -= 1;
      return { sourceIds: [sourceId] } as never;
    });

    assert.equal(peakLookups, CONFIGURED_SOURCE_RUNTIME_LOOKUP_CONCURRENCY);
    assert.deepEqual(adapters.map((adapter) => adapter.sourceIds?.[0]), sourceIds);
  });

  it("materializes only the requested project PostgreSQL source from its resource and secret", async () => {
    const sourceId = "data-connection-project-one-source-postgres-one";
    const resource: PlatformProjectResourceRecord = {
      projectId: "project-one",
      resourceId: sourceId,
      resourceType: "data-connection-source",
      name: "Project PostgreSQL",
      kind: "link",
      icon: "database",
      status: "active",
      tags: ["data-connection"],
      createdAt: "2026-07-13T00:00:00.000Z",
      updatedAt: "2026-07-13T00:00:00.000Z",
      createdBy: "member_user",
      updatedBy: "member_user",
      metadata: {
        dataConnection: {
          kind: "data_connection.configured_source",
          sourceTypeId: "postgresql",
          connectionMode: "direct",
          credentialMode: "basic",
          egressPolicyId: "policy-postgres",
          configuration: {
            endpoint: "db.internal:5432",
            database: "operations",
            schema: "public"
          },
          locationPath: "/Project/raw",
          savedAt: "2026-07-13T00:00:00.000Z"
        }
      }
    };
    let secretReads = 0;
    let secretTenant: { organizationId?: string; spaceId?: string } | undefined;
    const adapter = await configuredSourceRuntimeAdapter({
      sourceId,
      scope: {
        projectId: "project-one",
        organizationId: "org-one",
        spaceId: "space-one"
      },
      registry: registry(sourceId),
      persistence: {
        projectResources: {
          getResource: async () => resource
        }
      } as never,
      secrets: {
        getSecret: async (_ref: unknown, tenant: { organizationId?: string; spaceId?: string }) => {
          secretReads += 1;
          secretTenant = tenant;
          return JSON.stringify({ username: "project_user", password: "project_password" });
        }
      } as never
    });

    assert.ok(adapter);
    assert.deepEqual(adapter.sourceIds, [sourceId]);
    assert.equal(adapter.manifest.id, `platform.postgresql.instance.${sourceId}`);
    assert.equal(adapter.manifest.sourceTypeId, "postgresql");
    assert.deepEqual(
      adapter.capabilityContracts?.find((contract) => contract.kind === "batch_sync")?.transactionTypes,
      ["snapshot"]
    );
    assert.equal(
      adapter.capabilityContracts?.find((contract) => contract.kind === "cdc_sync")?.availability,
      "planned"
    );
    assert.equal(secretReads, 1);
    assert.deepEqual(secretTenant, { organizationId: "org-one", spaceId: "space-one" });
    assert.deepEqual((await adapter.catalog("2026-07-13T00:00:00.000Z")).sources, []);
  });

  it("does not materialize an instance adapter for a different connector ecosystem", async () => {
    const registryResponse = registry("source-windchill");
    registryResponse.sources[0]!.kind = "windchill-wrs";
    assert.equal(await configuredSourceRuntimeAdapter({
      sourceId: "source-windchill",
      scope: TEST_SCOPE,
      registry: registryResponse
    }), null);
  });

  it("materializes a public REST API source without reading the secret store", async () => {
    const sourceId = "data-connection-project-one-source-rest-one";
    const registryResponse = registry(sourceId);
    registryResponse.sources[0]!.kind = "rest-api";
    registryResponse.sources[0]!.authMode = "none";
    const resource: PlatformProjectResourceRecord = {
      projectId: "project-one",
      resourceId: sourceId,
      resourceType: "data-connection-source",
      name: "Public government API",
      kind: "link",
      icon: "database",
      status: "active",
      tags: ["data-connection"],
      createdAt: "2026-07-20T00:00:00.000Z",
      updatedAt: "2026-07-20T00:00:00.000Z",
      createdBy: "member_user",
      updatedBy: "member_user",
      metadata: {
        dataConnection: {
          kind: "data_connection.configured_source",
          sourceTypeId: "rest-api",
          connectionMode: "direct",
          credentialMode: "none",
          egressPolicyId: "rest-api-egress-policy",
          configuration: {
            endpoint: "https://data.gov.sg",
            apiRoot: "/api/action/datastore_search",
            queryParameters: "{\"resource_id\":\"dataset-one\"}",
            recordsPath: "result.records"
          },
          locationPath: "/Project/raw",
          savedAt: "2026-07-20T00:00:00.000Z"
        }
      }
    };
    let secretReads = 0;
    const adapter = await configuredSourceRuntimeAdapter({
      sourceId,
      scope: TEST_SCOPE,
      registry: registryResponse,
      persistence: { projectResources: { getResource: async () => resource } } as never,
      secrets: { getSecret: async () => { secretReads += 1; return null; } } as never
    });

    assert.ok(adapter);
    assert.equal(adapter.manifest.sourceTypeId, "rest-api");
    assert.equal(adapter.manifest.status, "beta");
    assert.deepEqual(adapter.sourceIds, [sourceId]);
    assert.equal(secretReads, 0);
  });

  it("materializes an OCEANS-X OAuth2 source with its dedicated manifest", async () => {
    const sourceId = "data-connection-project-one-source-oceans-x-weather";
    const registryResponse = registry(sourceId);
    registryResponse.sources[0]!.kind = "oceans-x-weather";
    registryResponse.sourceTypes = [{
      id: "oceans-x-weather",
      name: "OCEANS-X Weather",
      vendor: "Maritime and Port Authority of Singapore",
      family: "Weather and environment",
      protocol: "REST",
      status: "beta",
      description: "Test source type",
      icon: "globe-network",
      capabilities: ["Record preview"],
      workerSupport: ["foundry_worker"],
      setupRequirements: ["Subscription"]
    }];
    const resource: PlatformProjectResourceRecord = {
      projectId: "project-one",
      resourceId: sourceId,
      resourceType: "data-connection-source",
      name: "OCEANS-X weather",
      kind: "link",
      icon: "globe-network",
      status: "active",
      tags: ["data-connection", "oceans-x"],
      createdAt: "2026-07-23T00:00:00.000Z",
      updatedAt: "2026-07-23T00:00:00.000Z",
      createdBy: "member_user",
      updatedBy: "member_user",
      metadata: {
        dataConnection: {
          kind: "data_connection.configured_source",
          sourceTypeId: "oceans-x-weather",
          connectionMode: "direct",
          credentialMode: "oauth2ClientCredentials",
          egressPolicyId: "oceans-x-egress-policy",
          configuration: {
            endpoint: "https://oceans-x.mpa.gov.sg",
            apiRoot: "/api/weather/forecast/1.0.0/2hour-forecasts",
            recordsPath: "data.records",
            tokenEndpoint: "/oauth2/token",
            minimumRequestIntervalMs: "1000"
          },
          locationPath: "/Project/raw",
          savedAt: "2026-07-23T00:00:00.000Z"
        }
      }
    };
    let weatherCredentialRef = "";
    const adapter = await configuredSourceRuntimeAdapter({
      sourceId,
      scope: {
        ...TEST_SCOPE,
        projectId: "project-one",
        resourceId: "pipeline-weather",
        resourceType: "data-pipeline"
      },
      registry: registryResponse,
      persistence: { projectResources: { getResource: async () => resource } } as never,
      secrets: {
        getSecret: async (ref: { ref: string }) => {
          weatherCredentialRef = ref.ref;
          return JSON.stringify({
            consumerKey: "consumer-key",
            consumerSecret: "consumer-secret"
          });
        }
      } as never
    });

    assert.ok(adapter);
    assert.equal(adapter.manifest.sourceTypeId, "oceans-x-weather");
    assert.equal(adapter.manifest.vendor, "Maritime and Port Authority of Singapore");
    assert.ok(adapter.manifest.tags.includes("oceans-x"));
    assert.match(weatherCredentialRef, /project:project-one:source:/u);
    assert.doesNotMatch(weatherCredentialRef, /pipeline-weather/u);

    registryResponse.sourceTypes = [];
    const syncScopedAdapter = await configuredSourceRuntimeAdapter({
      sourceId,
      scope: TEST_SCOPE,
      registry: registryResponse,
      persistence: { projectResources: { getResource: async () => resource } } as never,
      secrets: {
        getSecret: async () => JSON.stringify({
          consumerKey: "consumer-key",
          consumerSecret: "consumer-secret"
        })
      } as never
    });
    assert.ok(syncScopedAdapter);
    assert.equal(syncScopedAdapter.manifest.sourceTypeId, "oceans-x-weather");
    assert.equal(syncScopedAdapter.manifest.vendor, "Generic");
  });

  it("materializes an OCEANS-X Vessel API-key source through the REST runtime", async () => {
    const sourceId = "data-connection-project-one-source-oceans-x-vessel";
    const registryResponse = registry(sourceId);
    registryResponse.sources[0]!.kind = "oceans-x-vessel";
    registryResponse.sources[0]!.authMode = "api_key";
    registryResponse.sourceTypes = [{
      id: "oceans-x-vessel",
      name: "OCEANS-X Vessel",
      vendor: "Maritime and Port Authority of Singapore",
      family: "Maritime and vessel operations",
      protocol: "REST",
      status: "beta",
      description: "Test source type",
      icon: "globe-network",
      capabilities: ["Record preview"],
      workerSupport: ["foundry_worker"],
      setupRequirements: ["Subscription"]
    }];
    const resource: PlatformProjectResourceRecord = {
      projectId: "project-one",
      resourceId: sourceId,
      resourceType: "data-connection-source",
      name: "OCEANS-X vessel positions",
      kind: "link",
      icon: "globe-network",
      status: "active",
      tags: ["data-connection", "oceans-x"],
      createdAt: "2026-07-23T00:00:00.000Z",
      updatedAt: "2026-07-23T00:00:00.000Z",
      createdBy: "member_user",
      updatedBy: "member_user",
      metadata: {
        dataConnection: {
          kind: "data_connection.configured_source",
          sourceTypeId: "oceans-x-vessel",
          connectionMode: "direct",
          credentialMode: "apiKey",
          egressPolicyId: "oceans-x-vessel-egress-policy",
          configuration: {
            endpoint: "https://oceans-x.mpa.gov.sg",
            apiRoot: "/api/v1/vessel/positions/snapshot",
            apiKeyHeader: "ApiKey",
            minimumRequestIntervalMs: "1000"
          },
          locationPath: "/Project/raw",
          savedAt: "2026-07-23T00:00:00.000Z"
        }
      }
    };
    const adapter = await configuredSourceRuntimeAdapter({
      sourceId,
      scope: TEST_SCOPE,
      registry: registryResponse,
      persistence: { projectResources: { getResource: async () => resource } } as never,
      secrets: { getSecret: async () => JSON.stringify({ apiKey: "production-api-key" }) } as never
    });

    assert.ok(adapter);
    assert.equal(adapter.manifest.sourceTypeId, "oceans-x-vessel");
    assert.equal(adapter.manifest.vendor, "Maritime and Port Authority of Singapore");
    assert.ok(adapter.manifest.tags.includes("vessel"));
    assert.equal(adapter.manifest.auth.mode, "platform_secret");
  });

  it("materializes OpenApply from project configuration and the project-scoped token", async () => {
    const sourceId = "data-connection-project-one-source-openapply";
    const registryResponse = registry(sourceId);
    registryResponse.sources[0]!.kind = "openapply-public-api";
    registryResponse.sources[0]!.authMode = "api_key";
    const resource: PlatformProjectResourceRecord = {
      projectId: "project-one",
      resourceId: sourceId,
      resourceType: "data-connection-source",
      name: "School OpenApply",
      kind: "link",
      icon: "database",
      status: "active",
      tags: ["data-connection", "openapply"],
      createdAt: "2026-08-09T00:00:00.000Z",
      updatedAt: "2026-08-09T00:00:00.000Z",
      createdBy: "member_user",
      updatedBy: "member_user",
      metadata: {
        dataConnection: {
          kind: "data_connection.configured_source",
          sourceTypeId: "openapply-public-api",
          connectionMode: "direct",
          credentialMode: "apiToken",
          egressPolicyId: "openapply-school-one",
          configuration: {
            endpoint: "https://school-one.example.test",
            apiRoot: "/public-api",
            resourceConfigJson: "[]"
          },
          locationPath: "/Project/raw",
          savedAt: "2026-08-09T00:00:00.000Z"
        }
      }
    };
    let credentialRef = "";
    const adapter = await configuredSourceRuntimeAdapter({
      sourceId,
      scope: TEST_SCOPE,
      registry: registryResponse,
      persistence: { projectResources: { getResource: async () => resource } } as never,
      secrets: {
        getSecret: async (ref: { ref: string }) => {
          credentialRef = ref.ref;
          return JSON.stringify({ token: "school-one-token" });
        }
      } as never
    });

    assert.ok(adapter);
    assert.deepEqual(adapter.sourceIds, [sourceId]);
    assert.equal(adapter.manifest.sourceTypeId, "openapply-public-api");
    assert.match(credentialRef, /project:project-one:source:/u);
  });

  it("materializes Microsoft Graph from project scope and its source credential", async () => {
    const sourceId = "data-connection-project-one-source-graph";
    const registryResponse = registry(sourceId);
    registryResponse.sources[0]!.kind = "microsoft-graph-education";
    registryResponse.sources[0]!.authMode = "oauth2";
    const resource = configuredResource(sourceId, "microsoft-graph-education", "oauth2ClientCredentials", {
      tenantId: "tenant-a",
      clientId: "client-a",
      mailboxUserIds: "admissions@school.test",
      evidencePolicyId: "communications-v1",
      evidenceRetentionPolicyId: "records-24m",
      evidenceCollectionAuthority: "school-approved-purpose",
      evidenceResidency: "hong-kong"
    });
    let credentialRef = "";
    const adapter = await configuredSourceRuntimeAdapter({
      sourceId,
      scope: TEST_SCOPE,
      registry: registryResponse,
      persistence: { projectResources: { getResource: async () => resource } } as never,
      secrets: { getSecret: async (ref: { ref: string }) => { credentialRef = ref.ref; return JSON.stringify({ clientSecret: "secret-a" }); } } as never
    });
    assert.ok(adapter);
    assert.deepEqual(adapter.sourceIds, [sourceId]);
    assert.equal(adapter.manifest.sourceTypeId, "microsoft-graph-education");
    assert.match(credentialRef, /project:project-one:source:/u);
  });

  it("materializes personal Gmail from project scope without exposing OAuth secrets", async () => {
    const sourceId = "data-connection-project-one-source-gmail";
    const registryResponse = registry(sourceId);
    registryResponse.sources[0]!.kind = "gmail-personal";
    registryResponse.sources[0]!.authMode = "oauth2";
    const resource = configuredResource(sourceId, "gmail-personal", "oauth2RefreshToken", {
      clientId: "client-a",
      userId: "me",
      labelIds: "INBOX",
      evidencePolicyId: "communications-v1",
      evidenceRetentionPolicyId: "records-90d",
      evidenceCollectionAuthority: "account-owner-consent",
      evidenceResidency: "local-demo"
    });
    let credentialRef = "";
    const adapter = await configuredSourceRuntimeAdapter({
      sourceId,
      scope: TEST_SCOPE,
      registry: registryResponse,
      persistence: { projectResources: { getResource: async () => resource } } as never,
      secrets: {
        getSecret: async (ref: { ref: string }) => {
          credentialRef = ref.ref;
          return JSON.stringify({ clientSecret: "client-secret-a", refreshToken: "refresh-token-a" });
        }
      } as never
    });
    assert.ok(adapter);
    assert.deepEqual(adapter.sourceIds, [sourceId]);
    assert.equal(adapter.manifest.sourceTypeId, "gmail-personal");
    assert.deepEqual(
      adapter.capabilityContracts?.find((contract) => contract.kind === "batch_sync")?.transactionTypes,
      ["snapshot"]
    );
    assert.match(credentialRef, /project:project-one:source:/u);
  });

  it("materializes public school knowledge without reading a credential", async () => {
    const sourceId = "data-connection-project-one-source-knowledge";
    const registryResponse = registry(sourceId);
    registryResponse.sources[0]!.kind = "school-knowledge-documents";
    registryResponse.sources[0]!.authMode = "none";
    const resource = configuredResource(sourceId, "school-knowledge-documents", "none", {
      documentsJson: "[]"
    });
    let secretReads = 0;
    const adapter = await configuredSourceRuntimeAdapter({
      sourceId,
      scope: TEST_SCOPE,
      registry: registryResponse,
      persistence: { projectResources: { getResource: async () => resource } } as never,
      secrets: { getSecret: async () => { secretReads += 1; return null; } } as never
    });
    assert.ok(adapter);
    assert.deepEqual(adapter.sourceIds, [sourceId]);
    assert.equal(adapter.manifest.sourceTypeId, "school-knowledge-documents");
    assert.equal(secretReads, 0);
  });
});

function configuredResource(
  sourceId: string,
  sourceTypeId: string,
  credentialMode: string,
  configuration: Record<string, string>
): PlatformProjectResourceRecord {
  return {
    projectId: "project-one", resourceId: sourceId, resourceType: "data-connection-source",
    name: sourceId, kind: "link", icon: "database", status: "active", tags: ["data-connection"],
    createdAt: "2026-08-09T00:00:00.000Z", updatedAt: "2026-08-09T00:00:00.000Z",
    createdBy: "member_user", updatedBy: "member_user",
    metadata: { dataConnection: {
      kind: "data_connection.configured_source", sourceTypeId, connectionMode: "direct",
      credentialMode, egressPolicyId: `${sourceTypeId}-policy`, configuration,
      locationPath: "/Project/raw", savedAt: "2026-08-09T00:00:00.000Z"
    } }
  };
}

function registry(sourceId: string): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-07-13T00:00:00.000Z",
    version: "test",
    summary: { sources: 1, syncs: 0, agents: 0, webhooks: 0, ready: 0, partial: 1, blocked: 0, planned: 0 },
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    sources: [{
      id: sourceId,
      name: "Project PostgreSQL",
      kind: "postgresql",
      status: "partial",
      runtime: "postgres_client",
      system: "PostgreSQL",
      description: "Project source",
      owner: "member_user",
      authMode: "basic",
      ontologyDataSources: [],
      capabilities: [],
      syncIds: [],
      agentIds: [],
      webhookIds: [],
      health: { configured: false, diagnostics: [] },
      projectBindings: [{
        projectId: "project-one",
        resourceId: sourceId,
        resourceType: "data-connection-source",
        origin: "configured_source"
      }]
    }],
    sourceInstances: [],
    sourceTypes: [],
    syncs: [],
    agents: [],
    webhooks: [],
    governance: { credentialStorage: "test", writebackPolicy: "read-only", audit: [] },
    gaps: [],
    nextActions: []
  };
}
