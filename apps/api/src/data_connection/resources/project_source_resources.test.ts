import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import type { PlatformProjectResourceRecord } from "../../platform/projects/platform_project_contract.js";
import {
  applyDataConnectionProjectSourceResources,
  DATA_CONNECTION_SOURCE_RESOURCE_KIND,
  DATA_CONNECTION_SOURCE_RESOURCE_TYPE,
  DATA_CONNECTION_SYNC_CONFIGURATION_RESOURCE_KIND,
  DATA_CONNECTION_SYNC_CONFIGURATION_RESOURCE_TYPE,
  dataConnectionConfiguredSourceCreateRequest,
  dataConnectionDiscoveredSourceCreateRequest,
  dataConnectionDiscoveredSourceLegacyResourceId,
  dataConnectionDiscoveredSourceResourceId,
  dataConnectionDiscoveredSourceUpdateRequest,
  dataConnectionSourceIdentityUpdateRequest,
  dataConnectionSourceSecurityPolicyFromResource,
  dataConnectionSourceSecurityResourceUpdateRequest,
  normalizeDataConnectionSourceSecurityUpdateRequest,
  validateDataConnectionCreateSourceRequest
} from "./project_source_resources.js";
import { sourceTypeConfiguration } from "../catalog/source_type_configuration.js";
import { scopeDataConnectionRegistry } from "../scope/scope.js";

describe("data connection project source resources", () => {
  it("projects resource-level markings and principal policy over connector classifications", () => {
    const registry = baseRegistry();
    registry.sources[0]!.security = {
      policyId: "connector:platform.codebeamer",
      markings: ["engineering", "alm"]
    };
    const resource = savedCodebeamerTrackerResource();
    const normalized = normalizeDataConnectionSourceSecurityUpdateRequest({
      security: {
        policyId: "policy:requirements",
        markings: ["export-controlled", "engineering"],
        read: { actors: [], groups: ["requirements-readers"] },
        operate: { actors: ["sync-operator"], groups: [] },
        manage: { actors: ["source-owner"], groups: [] }
      }
    });
    const update = dataConnectionSourceSecurityResourceUpdateRequest(resource, normalized, "source-owner");
    resource.metadata = update.metadata as Record<string, unknown>;
    const projected = applyDataConnectionProjectSourceResources(registry, [resource]);
    const source = projected.sources.find((item) => item.id === resource.resourceId);

    assert.deepEqual(dataConnectionSourceSecurityPolicyFromResource(resource), normalized.security);
    assert.deepEqual(source?.security, {
      ...normalized.security,
      markings: ["engineering", "alm", "export-controlled"]
    });
  });

  it("rejects unsupported topology and missing required configuration outside the wizard", () => {
    const sourceType = {
      id: "ptc-creo",
      name: "PTC Creo",
      family: "CAD",
      status: "experimental" as const,
      description: "Creo",
      icon: "cube",
      capabilities: [],
      workerSupport: ["agent_worker" as const, "local_runtime" as const],
      setupRequirements: []
    };
    const configuration = sourceTypeConfiguration(sourceType);
    const request = {
      sourceId: "source-00000000-0000-4000-8000-000000000001",
      sourceTypeId: sourceType.id,
      name: "Creo",
      locationPath: "/Project/raw",
      connectionMode: "direct" as const,
      egressPolicyId: "policy-creo",
      credentialMode: "runtime",
      configuration: {}
    };

    assert.throws(
      () => validateDataConnectionCreateSourceRequest(request, { ...sourceType, configuration }),
      /connectionMode direct is not supported/
    );
    assert.throws(
      () => validateDataConnectionCreateSourceRequest(
        { ...request, connectionMode: "agent" },
        { ...sourceType, configuration }
      ),
      /required configuration field.*serviceEndpoint/
    );

    const restType = {
      id: "rest-api",
      name: "REST API",
      family: "Generic connectors",
      protocol: "REST",
      status: "beta" as const,
      description: "REST API",
      icon: "globe-network",
      capabilities: [],
      workerSupport: ["foundry_worker" as const],
      setupRequirements: []
    };
    assert.throws(
      () => validateDataConnectionCreateSourceRequest({
        ...request,
        sourceTypeId: restType.id,
        connectionMode: "direct",
        credentialMode: "none",
        configuration: { endpoint: "https://data.gov.sg", paginationMode: "cursor_magic" }
      }, { ...restType, configuration: sourceTypeConfiguration(restType) }),
      /paginationMode must be one of: single, offset, next_link/
    );
  });

  it("projects a configured PostgreSQL source with an executable root snapshot sync", () => {
    const registry = baseRegistry();
    registry.sourceTypes = [{
      id: "postgresql",
      name: "PostgreSQL",
      family: "JDBC databases",
      protocol: "JDBC",
      status: "beta",
      description: "PostgreSQL",
      icon: "database",
      capabilities: ["Batch syncs"],
      workerSupport: ["foundry_worker"],
      setupRequirements: []
    }];
    registry.sources.push({
      id: "source-postgresql-local",
      name: "Platform PostgreSQL",
      kind: "postgresql",
      status: "ready",
      runtime: "postgres_client",
      system: "PostgreSQL",
      description: "Platform runtime source",
      owner: "platform",
      authMode: "basic",
      ontologyDataSources: [],
      capabilities: ["Batch syncs"],
      syncIds: [],
      agentIds: [],
      webhookIds: [],
      health: {
        configured: true,
        summary: "Platform PostgreSQL is ready.",
        diagnostics: []
      }
    });
    const resource: PlatformProjectResourceRecord = {
      resourceId: "data-connection-project-one-source-postgres",
      projectId: "project-one",
      name: "Project PostgreSQL",
      kind: "link",
      resourceType: DATA_CONNECTION_SOURCE_RESOURCE_TYPE,
      status: "active",
      icon: "database",
      tags: ["data-connection", "postgresql"],
      createdAt: "2026-07-13T00:00:00.000Z",
      createdBy: "member_user",
      updatedAt: "2026-07-13T00:00:00.000Z",
      updatedBy: "member_user",
      metadata: {
        dataConnection: {
          kind: "data_connection.configured_source",
          sourceTypeId: "postgresql",
          connectionMode: "direct",
          egressPolicyId: "policy-postgres",
          credentialMode: "basic",
          configuration: { endpoint: "db.internal:5432", database: "operations", schema: "public" },
          locationPath: "/Project/raw",
          savedAt: "2026-07-13T00:00:00.000Z"
        }
      }
    };

    const projected = applyDataConnectionProjectSourceResources(registry, [resource]);
    const source = projected.sources.find((candidate) => candidate.id === resource.resourceId);
    const syncId = `${resource.resourceId}:sync-postgresql-tables`;

    assert.deepEqual(source?.syncIds, [syncId]);
    assert.equal(source?.status, "partial");
    assert.equal(source?.health.configured, false);
    assert.equal(source?.health.summary, "Source configuration is saved; run a connection test to verify its project runtime.");
    assert.equal(projected.syncs.find((sync) => sync.id === syncId)?.sourceId, resource.resourceId);
    assert.equal(projected.syncs.find((sync) => sync.id === syncId)?.transactionType, "snapshot");
  });

  it("projects a configured REST API source with a scoped JSON snapshot sync", () => {
    const registry = baseRegistry();
    registry.sourceTypes = [{
      id: "rest-api",
      name: "REST API",
      family: "Generic connectors",
      protocol: "REST",
      status: "beta",
      description: "Read JSON records",
      icon: "globe-network",
      capabilities: ["Snapshot syncs"],
      workerSupport: ["foundry_worker"],
      setupRequirements: []
    }];
    const resource: PlatformProjectResourceRecord = {
      resourceId: "data-connection-project-one-source-rest",
      projectId: "project-one",
      name: "MPA vessel arrivals",
      kind: "link",
      resourceType: DATA_CONNECTION_SOURCE_RESOURCE_TYPE,
      status: "active",
      icon: "database",
      tags: ["data-connection", "rest-api"],
      createdAt: "2026-07-20T00:00:00.000Z",
      createdBy: "member_user",
      updatedAt: "2026-07-20T00:00:00.000Z",
      updatedBy: "member_user",
      metadata: {
        dataConnection: {
          kind: "data_connection.configured_source",
          sourceTypeId: "rest-api",
          connectionMode: "direct",
          egressPolicyId: "rest-api-egress-policy",
          credentialMode: "apiKey",
          configuration: {
            endpoint: "https://data.gov.sg",
            apiRoot: "/api/action/datastore_search",
            recordsPath: "result.records"
          },
          locationPath: "/Project/raw",
          savedAt: "2026-07-20T00:00:00.000Z"
        }
      }
    };

    const projected = applyDataConnectionProjectSourceResources(registry, [resource]);
    const source = projected.sources.find((candidate) => candidate.id === resource.resourceId);
    const syncId = `${resource.resourceId}:sync-rest-records`;
    const sync = projected.syncs.find((candidate) => candidate.id === syncId);

    assert.deepEqual(source?.syncIds, [syncId]);
    assert.equal(source?.authMode, "api_key");
    assert.equal(sync?.sourceId, resource.resourceId);
    assert.equal(sync?.transactionType, "snapshot");
    assert.deepEqual(sync?.objectRefs, ["rest:records"]);
    assert.deepEqual(sync?.tools, ["rest.get_json", "rest.snapshot"]);
  });

  it("projects one executable sync per configured school knowledge document", () => {
    const registry = baseRegistry();
    registry.sourceTypes = [{
      id: "school-knowledge-documents",
      name: "School governed knowledge documents",
      family: "Education policy and school knowledge",
      protocol: "HTTPS document allowlist",
      status: "beta",
      description: "Citation-ready school knowledge",
      icon: "book",
      capabilities: ["Citation-ready snapshots"],
      workerSupport: ["foundry_worker"],
      setupRequirements: []
    }];
    const resource: PlatformProjectResourceRecord = {
      resourceId: "data-connection-project-one-source-school-knowledge",
      projectId: "project-one",
      name: "Official school knowledge",
      kind: "link",
      resourceType: DATA_CONNECTION_SOURCE_RESOURCE_TYPE,
      status: "active",
      icon: "book",
      tags: ["data-connection", "school-knowledge-documents"],
      createdAt: "2026-08-09T00:00:00.000Z",
      createdBy: "member_user",
      updatedAt: "2026-08-09T00:00:00.000Z",
      updatedBy: "member_user",
      metadata: {
        dataConnection: {
          kind: "data_connection.configured_source",
          sourceTypeId: "school-knowledge-documents",
          connectionMode: "direct",
          egressPolicyId: "policy-school-knowledge",
          credentialMode: "none",
          configuration: {
            documentsJson: JSON.stringify([
              { id: "edb-policy", title: "EDB policy" },
              { id: "pcpd-guide", title: "PCPD guide" }
            ])
          },
          locationPath: "/Project/Knowledge",
          savedAt: "2026-08-09T00:00:00.000Z"
        }
      }
    };

    const projected = applyDataConnectionProjectSourceResources(registry, [resource]);
    const source = projected.sources.find((candidate) => candidate.id === resource.resourceId);
    assert.deepEqual(source?.syncIds, [
      `${resource.resourceId}:sync-school-knowledge-edb-policy`,
      `${resource.resourceId}:sync-school-knowledge-pcpd-guide`
    ]);
    const sync = projected.syncs.find((candidate) => candidate.connectorSyncId === "sync-school-knowledge-edb-policy");
    assert.equal(sync?.sourceId, resource.resourceId);
    assert.deepEqual(sync?.objectRefs, ["document:edb-policy"]);
    assert.deepEqual(sync?.tools, ["school-knowledge.documents", "school-knowledge.citation-chunks"]);
  });

  it("projects configured personal Gmail objects and an executable history sync", () => {
    const registry = baseRegistry();
    registry.sourceTypes = [{
      id: "gmail-personal",
      name: "Personal Gmail",
      family: "Mail communications",
      protocol: "Gmail REST / OAuth 2.0",
      status: "beta",
      description: "Governed Gmail messages",
      icon: "mail",
      capabilities: ["Message snapshots", "History-based incremental sync"],
      workerSupport: ["foundry_worker"],
      setupRequirements: []
    }];
    const resource: PlatformProjectResourceRecord = {
      resourceId: "data-connection-project-one-source-gmail-personal-owner",
      projectId: "project-one",
      name: "Personal Gmail",
      kind: "link",
      resourceType: DATA_CONNECTION_SOURCE_RESOURCE_TYPE,
      status: "active",
      icon: "mail",
      tags: ["data-connection", "gmail-personal"],
      createdAt: "2026-08-09T00:00:00.000Z",
      createdBy: "member_user",
      updatedAt: "2026-08-09T00:00:00.000Z",
      updatedBy: "member_user",
      metadata: {
        dataConnection: {
          kind: "data_connection.configured_source",
          sourceTypeId: "gmail-personal",
          connectionMode: "direct",
          egressPolicyId: "policy-google-gmail-oauth-https",
          credentialMode: "oauth2RefreshToken",
          configuration: { userId: "me", labelIds: "INBOX" },
          locationPath: "gmail://me/INBOX",
          savedAt: "2026-08-09T00:00:00.000Z"
        }
      }
    };

    const projected = applyDataConnectionProjectSourceResources(registry, [resource]);
    const source = projected.sources.find((candidate) => candidate.id === resource.resourceId);
    const sync = projected.syncs.find((candidate) => candidate.sourceId === resource.resourceId);
    assert.equal(source?.authMode, "oauth2");
    assert.deepEqual(source?.objectRefs, ["gmail:me:messages"]);
    assert.deepEqual(source?.syncIds, [`${resource.resourceId}:sync-gmail-messages-me`]);
    assert.equal(sync?.connectorSyncId, "sync-gmail-messages-me");
    assert.deepEqual(sync?.objectRefs, ["gmail:me:messages"]);
    assert.deepEqual(sync?.tools, ["gmail.users.messages", "gmail.users.history"]);
  });

  it("projects connector-declared Windchill syncs onto a configured project source", () => {
    const registry = windchillRegistry();
    registry.sourceTypes = [{
      id: "windchill-wrs",
      name: "PTC Windchill WRS/OData",
      family: "PLM",
      protocol: "OData",
      status: "beta",
      description: "Windchill",
      icon: "database",
      capabilities: ["Batch syncs"],
      workerSupport: ["foundry_worker"],
      setupRequirements: []
    }];
    const resource: PlatformProjectResourceRecord = {
      resourceId: "data-connection-project-one-source-windchill",
      projectId: "project-one",
      name: "Project Windchill",
      kind: "link",
      resourceType: DATA_CONNECTION_SOURCE_RESOURCE_TYPE,
      status: "active",
      icon: "database",
      tags: ["data-connection", "windchill-wrs"],
      createdAt: "2026-07-22T00:00:00.000Z",
      createdBy: "member_user",
      updatedAt: "2026-07-22T00:00:00.000Z",
      updatedBy: "member_user",
      metadata: {
        dataConnection: {
          kind: "data_connection.configured_source",
          sourceTypeId: "windchill-wrs",
          connectionMode: "direct",
          egressPolicyId: "policy-windchill",
          credentialMode: "username_password",
          configuration: { endpoint: "http://windchill.example" },
          locationPath: "/Project/raw",
          savedAt: "2026-07-22T00:00:00.000Z"
        }
      }
    };

    const projected = applyDataConnectionProjectSourceResources(registry, [resource]);
    const source = projected.sources.find((candidate) => candidate.id === resource.resourceId);
    const parts = projected.syncs.find((sync) => sync.connectorSyncId === "sync-windchill-parts-bom" && sync.sourceId === resource.resourceId);

    assert.equal(source?.syncIds.length, 7);
    assert.ok(source?.syncIds.every((syncId) => syncId.startsWith(`${resource.resourceId}:`)));
    assert.equal(parts?.id, `${resource.resourceId}:sync-windchill-parts-bom`);
    assert.equal(parts?.connectorSourceId, "source-windchill-wrs-core");
    assert.deepEqual(parts?.objectRefs, ["entityset:ProdMgmt/Parts"]);
  });

  it("creates an exact project source deep link and keeps it outside mutable identity updates", () => {
    const createRequest = dataConnectionConfiguredSourceCreateRequest({
      actor: "member_user",
      projectId: "project-one",
      request: {
        sourceId: "source-00000000-0000-4000-8000-000000000001",
        sourceTypeId: "postgresql",
        name: "Project PostgreSQL",
        description: "Operations database",
        locationPath: "/Project/raw",
        connectionMode: "direct",
        egressPolicyId: "policy-postgres",
        credentialMode: "username_password",
        configuration: { endpoint: "db.internal:5432", database: "operations" }
      }
    });
    const url = new URL(createRequest.sourceUrl ?? "");
    assert.equal(url.searchParams.get("section"), "dataConnection");
    assert.equal(url.searchParams.get("projectId"), "project-one");
    assert.equal(url.searchParams.get("sourceId"), createRequest.resourceId);
    assert.equal(url.searchParams.get("sourceTab"), "overview");
    assert.equal(url.searchParams.has("sourceTypeId"), false);

    const existing: PlatformProjectResourceRecord = {
      resourceId: createRequest.resourceId!,
      projectId: "project-one",
      name: createRequest.name!,
      kind: "link",
      resourceType: DATA_CONNECTION_SOURCE_RESOURCE_TYPE,
      status: "active",
      icon: "database",
      sourceUrl: createRequest.sourceUrl,
      tags: createRequest.tags as string[],
      metadata: createRequest.metadata as Record<string, unknown>,
      createdAt: "2026-07-13T00:00:00.000Z",
      createdBy: "member_user",
      updatedAt: "2026-07-13T00:00:00.000Z",
      updatedBy: "member_user"
    };
    const updateRequest = dataConnectionSourceIdentityUpdateRequest(existing, {
      name: "Renamed PostgreSQL",
      description: "Renamed display metadata"
    }, "member_user");
    assert.equal(updateRequest.sourceUrl, createRequest.sourceUrl);
    const metadata = (updateRequest.metadata as { dataConnection?: Record<string, unknown> }).dataConnection;
    assert.equal(metadata?.sourceTypeId, "postgresql");
    assert.equal(metadata?.credentialMode, "username_password");
    assert.deepEqual(metadata?.configuration, { endpoint: "db.internal:5432", database: "operations" });
  });

  it("projects saved Codebeamer object refs into project-visible virtual sources and scoped syncs", () => {
    const registry = applyDataConnectionProjectSourceResources(baseRegistry(), [savedCodebeamerTrackerResource()]);
    const scoped = scopeDataConnectionRegistry(registry, { projectId: "project-one" });

    assert.deepEqual(scoped.sources.map((source) => source.id), ["data-connection-codebeamer-rest-tracker:3253"]);
    const source = scoped.sources[0];
    assert.equal(source?.name, "System Requirements");
    assert.equal(source?.status, "partial");
    assert.equal(source?.authMode, "planned");
    assert.equal(source?.health.configured, false);
    assert.deepEqual(source?.health.diagnostics, [
      "Saved object ref: tracker:3253",
      "Codebeamer sample snapshot is available; live REST credentials are not configured."
    ]);
    assert.deepEqual(source?.objectRefs, ["tracker:3253"]);
    assert.deepEqual(source?.projectBindings?.[0], {
      projectId: "project-one",
      resourceId: "data-connection-codebeamer-rest-tracker:3253",
      resourceType: DATA_CONNECTION_SOURCE_RESOURCE_TYPE,
      origin: "configured_source",
      configurationOwner: "runtime"
    });
    assert.deepEqual(scoped.syncs.map((sync) => sync.id), [
      "data-connection-codebeamer-rest-tracker:3253:sync-codebeamer-tracker-items"
    ]);
    assert.equal(scoped.syncs[0]?.status, "partial");
    assert.equal(scoped.syncs[0]?.sourceId, "data-connection-codebeamer-rest-tracker:3253");
    assert.equal(scoped.syncs[0]?.target, "Tracker item snapshots / Official Demo/official demo project/raw");
    assert.deepEqual(scoped.syncs[0]?.blockers, ["Codebeamer sample snapshot is available; live REST credentials are not configured."]);
    assert.deepEqual(scoped.syncs[0]?.objectRefs, ["tracker:3253"]);
  });

  it("preserves connector-declared object scope on project-materialized syncs", () => {
    const registry = applyDataConnectionProjectSourceResources(windchillRegistry(), [savedWindchillRootResourceWithoutSyncIds()]);
    const scoped = scopeDataConnectionRegistry(registry, { projectId: "project-one" });
    const parts = scoped.syncs.find((sync) => sync.connectorSyncId === "sync-windchill-parts-bom");

    assert.deepEqual(parts?.objectRefs, ["entityset:ProdMgmt/Parts"]);
    assert.notDeepEqual(parts?.objectRefs, ["source-windchill-wrs-core"]);
  });

  it("projects a versioned project sync contract onto the connector sync", () => {
    const configurationResource: PlatformProjectResourceRecord = {
      resourceId: "data-connection-sync-config:project-one:source-windchill-wrs-core:sync-windchill-parts-bom",
      projectId: "project-one",
      name: "Windchill parts sync configuration",
      kind: "file",
      resourceType: DATA_CONNECTION_SYNC_CONFIGURATION_RESOURCE_TYPE,
      status: "active",
      icon: "exchange",
      createdAt: "2026-06-13T00:00:00.000Z",
      createdBy: "member_user",
      updatedAt: "2026-06-13T00:00:00.000Z",
      updatedBy: "member_user",
      tags: ["data-connection", "sync-configuration"],
      metadata: {
        dataConnection: {
          kind: DATA_CONNECTION_SYNC_CONFIGURATION_RESOURCE_KIND,
          sourceId: "source-windchill-wrs-core",
          syncId: "sync-windchill-parts-bom",
          version: 1,
          configuration: {
            version: 1,
            transactionType: "append",
            maximumDurationMs: 45_000,
            allowSchemaChanges: false
          },
          savedAt: "2026-06-13T00:00:00.000Z"
        }
      }
    };
    const registry = applyDataConnectionProjectSourceResources(windchillRegistry(), [
      savedWindchillRootResourceWithoutSyncIds(),
      configurationResource
    ]);
    const scoped = scopeDataConnectionRegistry(registry, { projectId: "project-one" });
    const parts = scoped.syncs.find((sync) => sync.connectorSyncId === "sync-windchill-parts-bom");

    assert.equal(parts?.transactionType, "append");
    assert.deepEqual(parts?.configuration, {
      version: 1,
      transactionType: "append",
      maximumDurationMs: 45_000,
      allowSchemaChanges: false
    });
  });

  it("rejects a timestamp sync contract with an invalid IANA timezone", () => {
    const configurationResource: PlatformProjectResourceRecord = {
      resourceId: "data-connection-sync-config:project-one:source-windchill-wrs-core:sync-windchill-parts-bom-invalid-timezone",
      projectId: "project-one",
      name: "Invalid timestamp sync configuration",
      kind: "file",
      resourceType: DATA_CONNECTION_SYNC_CONFIGURATION_RESOURCE_TYPE,
      status: "active",
      icon: "exchange",
      createdAt: "2026-06-13T00:00:00.000Z",
      createdBy: "member_user",
      updatedAt: "2026-06-13T00:00:00.000Z",
      updatedBy: "member_user",
      tags: ["data-connection", "sync-configuration"],
      metadata: {
        dataConnection: {
          kind: DATA_CONNECTION_SYNC_CONFIGURATION_RESOURCE_KIND,
          sourceId: "source-windchill-wrs-core",
          syncId: "sync-windchill-parts-bom",
          version: 1,
          configuration: {
            version: 1,
            transactionType: "snapshot",
            allowSchemaChanges: false,
            timestampWithoutTimezone: {
              mode: "timestamp",
              timezone: "Not/A_Timezone"
            }
          },
          savedAt: "2026-06-13T00:00:00.000Z"
        }
      }
    };
    const registry = applyDataConnectionProjectSourceResources(windchillRegistry(), [
      savedWindchillRootResourceWithoutSyncIds(),
      configurationResource
    ]);
    const scoped = scopeDataConnectionRegistry(registry, { projectId: "project-one" });
    const parts = scoped.syncs.find((sync) => sync.connectorSyncId === "sync-windchill-parts-bom");

    assert.equal(parts?.configuration, undefined);
  });

  it("projects a saved Windchill entity set from authoritative readiness instead of sibling blockers", () => {
    const registry = windchillRegistry();
    const parts = registry.syncs.find((sync) => sync.id === "sync-windchill-parts-bom");
    assert.ok(parts);
    parts.status = "blocked";
    parts.objectRefs = [];
    parts.blockers = ["PartUses and product-structure surfaces are unavailable."];
    parts.readiness = {
      requiredObjectRefs: ["entityset:ProdMgmt/Parts", "entityset:ProdMgmt/PartUses"],
      availableObjectRefs: ["entityset:ProdMgmt/Parts"],
      missingObjectRefs: ["entityset:ProdMgmt/PartUses"],
      unknownDomains: []
    };

    const scoped = scopeDataConnectionRegistry(
      applyDataConnectionProjectSourceResources(registry, [savedWindchillEntitySetResourceWithoutSyncIds()]),
      { projectId: "project-one" }
    );
    const projected = scoped.syncs.find((sync) => sync.connectorSyncId === "sync-windchill-parts-bom");

    assert.equal(projected?.status, "ready");
    assert.deepEqual(projected?.objectRefs, ["entityset:ProdMgmt/Parts"]);
    assert.deepEqual(projected?.blockers, []);
    assert.deepEqual(projected?.readiness, {
      requiredObjectRefs: ["entityset:ProdMgmt/Parts"],
      availableObjectRefs: ["entityset:ProdMgmt/Parts"],
      missingObjectRefs: [],
      unknownDomains: []
    });
  });

  it("narrows legacy saved Codebeamer tracker refs without sync ids to the tracker item sync", () => {
    const registry = applyDataConnectionProjectSourceResources(codebeamerRegistryWithTraceSync(), [
      savedCodebeamerTrackerResourceWithoutSyncIds()
    ]);
    const scoped = scopeDataConnectionRegistry(registry, { projectId: "project-one" });

    assert.deepEqual(scoped.syncs.map((sync) => sync.id), [
      "data-connection-codebeamer-rest-tracker:3253:sync-codebeamer-tracker-items"
    ]);
  });

  it("creates project link resources for saved Codebeamer refs with a valid source URL", () => {
    const createRequest = dataConnectionDiscoveredSourceCreateRequest({
      actor: "member_user",
      projectId: "project-one",
      registry: baseRegistry(),
      request: {
        sourceTypeId: "codebeamer-rest",
        objectRef: "tracker:3253",
        name: "System Requirements",
        type: "tracker",
        path: "project:2 / System Requirements"
      },
      savedAt: "2026-06-13T00:00:00.000Z"
    });

    assert.equal(createRequest.kind, "link");
    assert.equal(createRequest.resourceId, "data-connection-project-one-codebeamer-rest-tracker:3253");
    assert.equal(createRequest.resourceType, DATA_CONNECTION_SOURCE_RESOURCE_TYPE);
    assert.equal(new URL(createRequest.sourceUrl ?? "").protocol, "http:");
    assert.equal(new URL(createRequest.sourceUrl ?? "").searchParams.get("objectRef"), "tracker:3253");

    const updateRequest = dataConnectionDiscoveredSourceUpdateRequest(createRequest, savedCodebeamerTrackerResource());
    assert.equal(updateRequest.sourceUrl, createRequest.sourceUrl);
  });

  it("creates Windchill entity-set resources with only the matching sync profile", () => {
    const createRequest = dataConnectionDiscoveredSourceCreateRequest({
      actor: "member_user",
      projectId: "project-one",
      registry: windchillRegistry(),
      request: {
        sourceTypeId: "windchill-wrs",
        objectRef: "entityset:ProdMgmt/Parts",
        name: "Windchill Parts",
        type: "windchill_wrs_entity_set",
        path: "/Windchill/servlet/odata/ProdMgmt/Parts"
      },
      savedAt: "2026-06-13T00:00:00.000Z"
    });

    assert.equal(createRequest.resourceId, "data-connection-project-one-windchill-wrs-entityset:prodmgmt-parts");
    const metadata = createRequest.metadata as { dataConnection?: { syncIds?: string[] } };
    assert.deepEqual(metadata.dataConnection?.syncIds, ["sync-windchill-parts-bom"]);
  });

  it("binds discovered Windchill resources to the requested configured source instance", () => {
    const registry = windchillRegistry();
    const configuredSourceId = "data-connection-project-one-source-windchill";
    const configuredSyncId = `${configuredSourceId}:sync-windchill-parts-bom`;
    const rootPartsSync = registry.syncs.find((sync) => sync.id === "sync-windchill-parts-bom")!;
    registry.sources.push({
      ...registry.sources[0]!,
      id: configuredSourceId,
      name: "Windchill shipping test connection",
      syncIds: [configuredSyncId]
    });
    registry.syncs.push({
      ...rootPartsSync,
      id: configuredSyncId,
      sourceId: configuredSourceId,
      connectorSyncId: rootPartsSync.id
    });

    const createRequest = dataConnectionDiscoveredSourceCreateRequest({
      actor: "member_user",
      projectId: "project-one",
      registry,
      request: {
        sourceId: configuredSourceId,
        sourceTypeId: "windchill-wrs",
        objectRef: "entityset:ProdMgmt/Parts",
        name: "Windchill Parts",
        type: "windchill_wrs_entity_set",
        path: "/Windchill/servlet/odata/ProdMgmt/Parts"
      },
      savedAt: "2026-06-13T00:00:00.000Z"
    });

    const metadata = createRequest.metadata as { dataConnection?: { sourceId?: string; syncIds?: string[] } };
    assert.equal(metadata.dataConnection?.sourceId, configuredSourceId);
    assert.deepEqual(metadata.dataConnection?.syncIds, [configuredSyncId]);
  });

  it("updates saved source identity without replacing connector binding metadata", () => {
    const existing = savedCodebeamerTrackerResource();
    const updateRequest = dataConnectionSourceIdentityUpdateRequest(existing, {
      name: "Codebeamer safety requirements",
      description: "Safety tracker mirror"
    }, "member_user");

    assert.equal(updateRequest.name, "Codebeamer safety requirements");
    assert.equal(updateRequest.actor, "member_user");
    const metadata = updateRequest.metadata as { dataConnection?: Record<string, unknown> };
    assert.equal(metadata.dataConnection?.description, "Safety tracker mirror");
    assert.equal(metadata.dataConnection?.objectRef, "tracker:3253");
    assert.deepEqual(metadata.dataConnection?.syncIds, ["sync-codebeamer-tracker-items"]);
    assert.deepEqual(metadata.dataConnection?.metadata, {
      outputFolderPath: "/Official Demo/official demo project/raw/raw"
    });
  });

  it("narrows legacy saved Windchill entity-set refs without sync ids to the matching sync profile", () => {
    const registry = applyDataConnectionProjectSourceResources(windchillRegistry(), [
      savedWindchillEntitySetResourceWithoutSyncIds()
    ]);
    const scoped = scopeDataConnectionRegistry(registry, { projectId: "project-one" });

    assert.deepEqual(scoped.syncs.map((sync) => sync.id), [
      "data-connection-windchill-wrs-entityset:prodmgmt-parts:sync-windchill-parts-bom"
    ]);
    assert.equal(scoped.syncs[0]?.sourceId, "data-connection-windchill-wrs-entityset:prodmgmt-parts");
  });

  it("keeps the Windchill root sync catalog when saved entity-set sources coexist", () => {
    const registry = applyDataConnectionProjectSourceResources(windchillRegistry(), [
      savedWindchillEntitySetResourceWithoutSyncIds(),
      savedWindchillRootResourceWithoutSyncIds()
    ]);
    const scoped = scopeDataConnectionRegistry(registry, { projectId: "project-one" });
    const rootSourceId = "data-connection-windchill-wrs-source-windchill-wrs-core";
    const root = scoped.sources.find((source) => source.id === rootSourceId);
    const rootSyncs = scoped.syncs.filter((sync) => sync.sourceId === rootSourceId);

    assert.equal(rootSyncs.length, 7);
    assert.deepEqual(root?.syncIds, rootSyncs.map((sync) => sync.id));
    assert.deepEqual(rootSyncs.map((sync) => sync.connectorSyncId), [
      "sync-windchill-wrs-coverage",
      "sync-windchill-data-admin-metadata",
      "sync-windchill-parts-bom",
      "sync-windchill-documents-content",
      "sync-windchill-cad-relationships",
      "sync-windchill-change-traceability",
      "sync-windchill-principal-directory"
    ]);
  });

  it("normalizes legacy namespaced Windchill sync ids without consuming the root catalog", () => {
    const child = savedWindchillEntitySetResourceWithoutSyncIds();
    child.resourceId = "data-connection-windchill-wrs-entityset:dataadmin-containers";
    const metadata = child.metadata?.dataConnection as Record<string, unknown>;
    metadata.objectRef = "entityset:DataAdmin/Containers";
    metadata.syncIds = windchillRegistry().sources[0]!.syncIds.map((syncId) =>
      `data-connection-windchill-wrs-source-windchill-wrs-core:${syncId}`
    );
    const registry = applyDataConnectionProjectSourceResources(windchillRegistry(), [
      child,
      savedWindchillRootResourceWithoutSyncIds()
    ]);
    const scoped = scopeDataConnectionRegistry(registry, { projectId: "project-one" });
    const rootSourceId = "data-connection-windchill-wrs-source-windchill-wrs-core";

    assert.equal(scoped.syncs.filter((sync) => sync.sourceId === rootSourceId).length, 7);
    assert.deepEqual(
      scoped.syncs.filter((sync) => sync.sourceId === child.resourceId).map((sync) => sync.connectorSyncId),
      ["sync-windchill-data-admin-metadata"]
    );
  });

  it("isolates a saved source whose connector catalog did not materialize", () => {
    const registry = applyDataConnectionProjectSourceResources(baseRegistry(), [savedWindchillRootResourceWithoutSyncIds()]);

    assert.equal(registry.sources.some((source) => source.kind === "windchill-wrs"), false);
    assert.equal(registry.gaps.some((gap) => gap.includes("connector windchill-wrs did not materialize")), true);
  });

  it("keeps legacy saved source ids available while project-scoping new ids", () => {
    const request = {
      sourceTypeId: "codebeamer-rest",
      objectRef: "tracker:3253"
    };

    assert.equal(
      dataConnectionDiscoveredSourceResourceId(request, "project-two"),
      "data-connection-project-two-codebeamer-rest-tracker:3253"
    );
    assert.equal(
      dataConnectionDiscoveredSourceLegacyResourceId(request),
      "data-connection-codebeamer-rest-tracker:3253"
    );
  });

  it("projects saved REST API agents and webhook execution policy into project scope", () => {
    const registry = applyDataConnectionProjectSourceResources(restRegistry(), [savedRestResource()]);
    const scoped = scopeDataConnectionRegistry(registry, { projectId: "project-one" });

    assert.deepEqual(registry.summary, {
      sources: 1,
      syncs: 1,
      agents: 1,
      webhooks: 1,
      ready: 3,
      partial: 1,
      blocked: 0,
      planned: 0
    });
    assert.deepEqual(scoped.sources.map((source) => source.id), ["data-connection-rest-api-source-rest-api-training"]);
    assert.deepEqual(scoped.syncs.map((sync) => sync.id), [
      "data-connection-rest-api-source-rest-api-training:sync-rest-api-training-preview"
    ]);
    assert.deepEqual(scoped.agents.map((agent) => agent.id), [
      "data-connection-rest-api-source-rest-api-training:agent-rest-api-training"
    ]);
    assert.deepEqual(scoped.webhooks.map((webhook) => webhook.id), [
      "data-connection-rest-api-source-rest-api-training:webhook-rest-api-training-writeback"
    ]);
    assert.deepEqual(scoped.sources[0]?.agentIds, scoped.agents.map((agent) => agent.id));
    assert.deepEqual(scoped.sources[0]?.webhookIds, scoped.webhooks.map((webhook) => webhook.id));
    assert.equal(scoped.webhooks[0]?.sourceId, "data-connection-rest-api-source-rest-api-training");
    assert.equal(scoped.webhooks[0]?.execution?.dispatchMode, "dry_run");
  });
});

function savedCodebeamerTrackerResource(): PlatformProjectResourceRecord {
  return {
    resourceId: "data-connection-codebeamer-rest-tracker:3253",
    projectId: "project-one",
    name: "System Requirements",
    kind: "link",
    resourceType: DATA_CONNECTION_SOURCE_RESOURCE_TYPE,
    status: "active",
    icon: "data-connection",
    createdAt: "2026-06-13T00:00:00.000Z",
    createdBy: "member_user",
    updatedAt: "2026-06-13T00:00:00.000Z",
    updatedBy: "member_user",
    tags: ["data-connection", "codebeamer-rest", "tracker"],
    metadata: {
      dataConnection: {
        kind: DATA_CONNECTION_SOURCE_RESOURCE_KIND,
        sourceTypeId: "codebeamer-rest",
        sourceId: "source-codebeamer-rest",
        objectRef: "tracker:3253",
        objectType: "tracker",
        path: "project:2 / System Requirements",
        childCount: 42,
        metadata: {
          outputFolderPath: "/Official Demo/official demo project/raw/raw"
        },
        syncIds: ["sync-codebeamer-tracker-items"],
        savedAt: "2026-06-13T00:00:00.000Z"
      }
    }
  };
}

function savedCodebeamerTrackerResourceWithoutSyncIds(): PlatformProjectResourceRecord {
  const resource = savedCodebeamerTrackerResource();
  const dataConnection = resource.metadata?.dataConnection as { syncIds?: string[] } | undefined;
  if (dataConnection) dataConnection.syncIds = [];
  return resource;
}

function baseRegistry(): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-06-13T00:00:00.000Z",
    version: "test",
    summary: {
      sources: 1,
      syncs: 1,
      agents: 0,
      webhooks: 0,
      ready: 2,
      partial: 0,
      blocked: 0,
      planned: 0
    },
    sources: [{
      id: "source-codebeamer-rest",
      name: "Codebeamer ALM REST",
      kind: "codebeamer-rest",
      status: "partial",
      runtime: "external_http",
      system: "PTC Codebeamer",
      description: "Codebeamer source",
      owner: "platform",
      authMode: "planned",
      ontologyDataSources: [],
      capabilities: [],
      syncIds: ["sync-codebeamer-tracker-items"],
      agentIds: [],
      webhookIds: [],
      health: {
        configured: false,
        summary: "Codebeamer sample snapshot is available; live REST credentials are not configured.",
        diagnostics: ["Codebeamer sample snapshot is available; live REST credentials are not configured."]
      }
    }],
    sourceInstances: [],
    syncs: [{
      id: "sync-codebeamer-tracker-items",
      sourceId: "source-codebeamer-rest",
      name: "Codebeamer tracker item preview",
      mode: "batch",
      status: "partial",
      target: "Tracker item snapshots",
      description: "Tracker preview",
      schedule: "On demand",
      rows: 42,
      tools: ["codebeamer.items"],
      blockers: ["Codebeamer sample snapshot is available; live REST credentials are not configured."]
    }],
    agents: [],
    webhooks: [],
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      credentialStorage: "test",
      writebackPolicy: "read-only",
      audit: []
    },
    gaps: [],
    nextActions: []
  };
}

function codebeamerRegistryWithTraceSync(): DataConnectionRegistryResponse {
  const registry = baseRegistry();
  return {
    ...registry,
    sources: registry.sources.map((source) => ({
      ...source,
      syncIds: ["sync-codebeamer-tracker-items", "sync-codebeamer-traceability"]
    })),
    syncs: [
      ...registry.syncs,
      {
        id: "sync-codebeamer-traceability",
        sourceId: "source-codebeamer-rest",
        name: "Codebeamer traceability preview",
        mode: "batch",
        status: "partial",
        target: "Requirement/task traceability graph",
        description: "Traceability preview",
        schedule: "On demand",
        rows: 42,
        tools: ["codebeamer.traceability"],
        blockers: ["Live link expansion is limited until Codebeamer REST credentials are configured."]
      }
    ]
  };
}

function savedWindchillEntitySetResourceWithoutSyncIds(): PlatformProjectResourceRecord {
  return {
    resourceId: "data-connection-windchill-wrs-entityset:prodmgmt-parts",
    projectId: "project-one",
    name: "Windchill Parts",
    kind: "link",
    resourceType: DATA_CONNECTION_SOURCE_RESOURCE_TYPE,
    status: "active",
    icon: "data-connection",
    createdAt: "2026-06-13T00:00:00.000Z",
    createdBy: "member_user",
    updatedAt: "2026-06-13T00:00:00.000Z",
    updatedBy: "member_user",
    tags: ["data-connection", "windchill-wrs", "windchill_wrs_entity_set"],
    metadata: {
      dataConnection: {
        kind: DATA_CONNECTION_SOURCE_RESOURCE_KIND,
        sourceTypeId: "windchill-wrs",
        sourceId: "source-windchill-wrs-core",
        objectRef: "entityset:ProdMgmt/Parts",
        objectType: "windchill_wrs_entity_set",
        path: "/Windchill/servlet/odata/ProdMgmt/Parts",
        childCount: 13,
        syncIds: [],
        savedAt: "2026-06-13T00:00:00.000Z"
      }
    }
  };
}

function savedWindchillRootResourceWithoutSyncIds(): PlatformProjectResourceRecord {
  return {
    resourceId: "data-connection-windchill-wrs-source-windchill-wrs-core",
    projectId: "project-one",
    name: "PTC Windchill WRS/OData",
    kind: "link",
    resourceType: DATA_CONNECTION_SOURCE_RESOURCE_TYPE,
    status: "active",
    icon: "data-connection",
    createdAt: "2026-06-13T00:00:00.000Z",
    createdBy: "member_user",
    updatedAt: "2026-06-13T00:00:00.000Z",
    updatedBy: "member_user",
    tags: ["data-connection", "windchill-wrs", "windchill_wrs"],
    metadata: {
      dataConnection: {
        kind: DATA_CONNECTION_SOURCE_RESOURCE_KIND,
        sourceTypeId: "windchill-wrs",
        sourceId: "source-windchill-wrs-core",
        objectRef: "source-windchill-wrs-core",
        objectType: "windchill_wrs",
        path: "/Official Demo/raw",
        syncIds: [],
        savedAt: "2026-06-13T00:00:00.000Z"
      }
    }
  };
}

function windchillRegistry(): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-06-13T00:00:00.000Z",
    version: "test",
    summary: {
      sources: 1,
      syncs: 7,
      agents: 0,
      webhooks: 0,
      ready: 1,
      partial: 7,
      blocked: 0,
      planned: 0
    },
    sources: [{
      id: "source-windchill-wrs-core",
      name: "Windchill WRS/OData",
      kind: "windchill-wrs",
      status: "partial",
      runtime: "live_wrs_client",
      system: "PTC Windchill",
      description: "Windchill source",
      owner: "platform",
      authMode: "basic",
      ontologyDataSources: [],
      capabilities: [],
      syncIds: [
        "sync-windchill-wrs-coverage",
        "sync-windchill-data-admin-metadata",
        "sync-windchill-parts-bom",
        "sync-windchill-documents-content",
        "sync-windchill-cad-relationships",
        "sync-windchill-change-traceability",
        "sync-windchill-principal-directory"
      ],
      agentIds: [],
      webhookIds: [],
      health: {
        configured: true,
        summary: "Windchill WRS is configured.",
        diagnostics: []
      }
    }],
    sourceInstances: [],
    syncs: [
      windchillSync("sync-windchill-wrs-coverage", "Windchill WRS coverage preview", "Windchill WRS metadata"),
      windchillSync("sync-windchill-data-admin-metadata", "Windchill data administration metadata", "Container metadata"),
      windchillSync("sync-windchill-parts-bom", "Windchill parts and BOM", "WTPart and BOM snapshots"),
      windchillSync("sync-windchill-documents-content", "Windchill documents and content readiness", "WTDocument metadata"),
      windchillSync("sync-windchill-cad-relationships", "Windchill CAD relationships", "CAD document snapshots"),
      windchillSync("sync-windchill-change-traceability", "Windchill change traceability", "Change traceability"),
      windchillSync("sync-windchill-principal-directory", "Windchill principal directory", "Principal directory")
    ],
    agents: [],
    webhooks: [],
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      credentialStorage: "test",
      writebackPolicy: "read-only",
      audit: []
    },
    gaps: [],
    nextActions: []
  };
}

function windchillSync(id: string, name: string, target: string): DataConnectionRegistryResponse["syncs"][number] {
  return {
    id,
    sourceId: "source-windchill-wrs-core",
    name,
    mode: "batch",
    status: "partial",
    target,
    description: name,
    schedule: "On demand",
    rows: 13,
    objectRefs: id === "sync-windchill-parts-bom"
      ? ["entityset:ProdMgmt/Parts"]
      : ["source-windchill-wrs-core"],
    tools: ["windchill.connector_service"],
    blockers: []
  };
}

function savedRestResource(): PlatformProjectResourceRecord {
  return {
    resourceId: "data-connection-rest-api-source-rest-api-training",
    projectId: "project-one",
    name: "REST API writeback training",
    kind: "link",
    resourceType: DATA_CONNECTION_SOURCE_RESOURCE_TYPE,
    status: "active",
    icon: "data-connection",
    createdAt: "2026-06-13T00:00:00.000Z",
    createdBy: "member_user",
    updatedAt: "2026-06-13T00:00:00.000Z",
    updatedBy: "member_user",
    tags: ["data-connection", "rest-api"],
    metadata: {
      dataConnection: {
        kind: DATA_CONNECTION_SOURCE_RESOURCE_KIND,
        sourceTypeId: "rest-api",
        sourceId: "source-rest-api-training",
        objectRef: "source-rest-api-training",
        objectType: "rest-api",
        childCount: 6,
        syncIds: ["sync-rest-api-training-preview"],
        savedAt: "2026-06-13T00:00:00.000Z"
      }
    }
  };
}

function restRegistry(): DataConnectionRegistryResponse {
  return {
    ok: true,
    kind: "data_connection_registry",
    generatedAt: "2026-06-13T00:00:00.000Z",
    version: "test",
    summary: {
      sources: 1,
      syncs: 1,
      agents: 1,
      webhooks: 1,
      ready: 3,
      partial: 1,
      blocked: 0,
      planned: 0
    },
    sources: [{
      id: "source-rest-api-training",
      name: "Data Connection Training - REST API",
      kind: "rest-api",
      status: "ready",
      runtime: "external_http",
      system: "REST API",
      description: "REST API source",
      owner: "platform",
      authMode: "none",
      ontologyDataSources: ["local-platform"],
      capabilities: [],
      syncIds: ["sync-rest-api-training-preview"],
      agentIds: ["agent-rest-api-training"],
      webhookIds: ["webhook-rest-api-training-writeback"],
      health: {
        configured: true,
        summary: "REST API training source is available.",
        diagnostics: []
      }
    }],
    sourceInstances: [],
    syncs: [{
      id: "sync-rest-api-training-preview",
      sourceId: "source-rest-api-training",
      name: "REST API preview sample",
      mode: "batch",
      status: "ready",
      target: "Data Connection schema and preview snapshots",
      description: "REST preview",
      schedule: "On demand",
      rows: 6,
      tools: ["rest.preview"],
      blockers: []
    }],
    agents: [{
      id: "agent-rest-api-training",
      sourceId: "source-rest-api-training",
      name: "REST API HTTP client",
      runtime: "node_api",
      status: "ready",
      host: "https://api.manufacturing.example.com/v1",
      capabilities: ["webhook execution policy"],
      diagnostics: []
    }],
    webhooks: [{
      id: "webhook-rest-api-training-writeback",
      sourceId: "source-rest-api-training",
      name: "REST API writeback webhook",
      direction: "outbound",
      status: "partial",
      endpointPolicy: "Requires JSON payload validation.",
      execution: {
        dispatchMode: "dry_run",
        method: "POST",
        url: "https://api.manufacturing.example.com/v1/webhooks/writeback",
        payloadSchema: {
          contentType: "application/json",
          maxPayloadBytes: 16_384
        }
      },
      actionTypes: [],
      guardrails: ["payload schema validation required"],
      description: "Governed outbound webhook."
    }],
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      credentialStorage: "test",
      writebackPolicy: "webhook dry-run",
      audit: []
    },
    gaps: [],
    nextActions: []
  };
}
