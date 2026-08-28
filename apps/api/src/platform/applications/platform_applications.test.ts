import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ActionTypeDefinition, ActionTypeRegistryResponse, WriteProposalRecord } from "#shared/actions";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type { PlatformApplicationWorkbenchRecord } from "#shared/applications";
import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import { normalizeWorkshopDraftPayload, type WorkshopPublishedAppRecord } from "#shared/workshop";
import type {
  PlatformActionService,
  PlatformFoundryConfigService,
  PlatformObjectService,
  PlatformObjectSetAccessRequest,
  PlatformOntologyService,
  PlatformToolService,
  PlatformWriteProposalService
} from "../../core/runtime/platform_runtime_services.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createPlatformApplicationWorkbenchService } from "./platform_application_workbench.js";
import {
  createPlatformApplicationRegistryService
} from "./platform_applications.js";
import { buildOperationalApplicationBootstrap } from "./platform_operational_application_runtime.js";
import { buildOperationalApplicationSituation } from "./platform_operational_application_situation.js";
import {
  buildOperationalApplicationDecisions,
  operationalApplicationActionScope
} from "./platform_operational_application_decisions.js";
import { buildOperationalApplicationActivity } from "./platform_operational_application_activity.js";

describe("platform application registry workbench producer", () => {
  it("lists only published workbench apps in the requested project", async () => {
    const persistence = createMemoryPlatformPersistence();
    const workbench = createPlatformApplicationWorkbenchService(
      "unused",
      { namespace: "registry-workbench-list-test" },
      persistence
    );
    const first = (await workbench.create({
      title: "Operations console",
      description: "Project-scoped operations",
      projectId: "project-one",
      actor: "admin",
      bindings: [{
        kind: "ontology_object_type",
        id: "Vessel",
        label: "Vessel",
        required: true
      }]
    })).app;
    const otherProject = (await workbench.create({
      title: "Other project console",
      projectId: "project-two",
      actor: "admin"
    })).app;
    await workbench.create({
      title: "Unpublished console",
      projectId: "project-one",
      actor: "admin"
    });
    assert.ok(first);
    assert.ok(otherProject);
    await workbench.publish(first.applicationId, { actor: "publisher" });
    await workbench.publish(otherProject.applicationId, { actor: "publisher" });

    const registry = createPlatformApplicationRegistryService({ workbench });
    const response = await registry.list({
      producer: "workbench",
      projectId: "project-one"
    });

    assert.equal(response.total, 1);
    assert.equal(response.summary.workbench, 1);
    assert.equal(response.apps[0]?.applicationId, `workbench:${first.applicationId}`);
    assert.equal(response.apps[0]?.producer, "workbench");
    assert.equal(response.apps[0]?.source.capabilityId, "core.applications");
    assert.equal(response.apps[0]?.counts.objectTypes, 1);
    assert.deepEqual(response.provenance.producers, ["workbench"]);

    const bootstrap = await buildOperationalApplicationBootstrap(
      registry,
      `workbench:${first.applicationId}`,
      { projectId: "project-one" }
    );
    assert.equal(bootstrap.readiness.state, "degraded");
    assert.equal(bootstrap.readiness.declared, 1);
    assert.equal(bootstrap.scope.projectId, "project-one");
    assert.equal(bootstrap.application?.applicationId, `workbench:${first.applicationId}`);
  });

  it("returns project-scoped workbench details and preserves optional bindings", async () => {
    const persistence = createMemoryPlatformPersistence();
    const workbench = createPlatformApplicationWorkbenchService(
      "unused",
      { namespace: "registry-workbench-detail-test" },
      persistence
    );
    const created = (await workbench.create({
      title: "Decision console",
      projectId: "project-one",
      actor: "admin",
      routePath: "/foundry/?section=gotham",
      bindings: [{
        kind: "tool",
        id: "operations.explain",
        required: false
      }]
    })).app;
    assert.ok(created);
    await workbench.publish(created.applicationId, { actor: "publisher" });
    const registry = createPlatformApplicationRegistryService({ workbench });

    const detail = await registry.get(`workbench:${created.applicationId}`, {
      projectId: "project-one"
    });
    const bindingDependency = detail.app?.dependencies.find((dependency) =>
      dependency.kind === "tool" && dependency.id === "operations.explain"
    );
    assert.equal(detail.app?.projectId, "project-one");
    assert.equal(detail.app?.producerDetailRoute, "/foundry/?section=gotham");
    assert.equal(bindingDependency?.required, false);

    const crossProject = await registry.get(`workbench:${created.applicationId}`, {
      projectId: "project-two"
    });
    assert.equal(crossProject.app, null);
    assert.match(crossProject.provenance.diagnostics.join("\n"), /does not belong to project 'project-two'/);

    const missingProject = await registry.get(`workbench:${created.applicationId}`);
    assert.equal(missingProject.app, null);
    assert.match(missingProject.provenance.diagnostics.join("\n"), /requires projectId/);
  });

  it("resolves the runtime manifest through scoped Ontology, ObjectSet, Action, and Tool services", async () => {
    const persistence = createMemoryPlatformPersistence();
    const workbench = createPlatformApplicationWorkbenchService(
      "unused",
      { namespace: "registry-workbench-runtime-resolution-test" },
      persistence
    );
    const created = (await workbench.create({
      title: "Maritime operations",
      projectId: "project-one",
      actor: "admin",
      bindings: [
        { kind: "ontology_object_type", id: "Vessel", required: true },
        { kind: "saved_object_set", id: "set-vessels", required: true, operationalRole: "event" },
        { kind: "action_type", id: "review_vessel", required: true },
        { kind: "tool", id: "vessel.lookup", required: true },
        { kind: "tool", id: "optional.missing", required: false }
      ]
    })).app;
    assert.ok(created);
    await workbench.publish(created.applicationId, { actor: "publisher" });
    const registry = createPlatformApplicationRegistryService({ workbench });
    const objectSetScopes: Array<{ projectId?: string; resourceId?: string; resourceType?: string }> = [];

    const bootstrap = await buildOperationalApplicationBootstrap(
      registry,
      `workbench:${created.applicationId}`,
      { projectId: "project-one" },
      {
        ontology: operationalOntologyService(),
        objects: operationalObjectService(objectSetScopes),
        actions: operationalActionService(),
        tools: operationalToolService(),
        objectSetAccess: {
          organizationId: "platform",
          spaceId: "platform-default",
          mode: "read",
          principal: { id: "viewer-one", roles: ["admin"] },
          projectId: "project-one",
          resourceId: "runtime-one",
          resourceType: "runtime-workbench"
        },
        capabilityAvailable: (capabilityId) => capabilityId === "core.applications",
        refreshIntervalMs: 12000,
        sceneReadPolicy: {
          mode: "bounded_cursor_pages",
          pageSize: 50,
          maxObjects: 250,
          maxPages: 5
        }
      }
    );

    assert.deepEqual(bootstrap.readiness, {
      state: "ready",
      required: 7,
      available: 7,
      declared: 0,
      unavailable: 0
    });
    assert.equal(bootstrap.manifest?.schemaVersion, "platform.operational-application/v1");
    assert.equal(bootstrap.manifest?.applicationId, `workbench:${created.applicationId}`);
    assert.deepEqual(bootstrap.manifest?.refreshPolicy, {
      mode: "poll",
      intervalMs: 12000,
      pauseWhenHidden: true
    });
    assert.deepEqual(bootstrap.manifest?.sceneReadPolicy, {
      mode: "bounded_cursor_pages",
      pageSize: 50,
      maxObjects: 250,
      maxPages: 5
    });
    assert.deepEqual(bootstrap.manifest?.scope, { projectId: "project-one" });
    assert.deepEqual(bootstrap.manifest?.assets, {
      ontologyObjectTypes: ["Vessel"],
      savedObjectSets: ["set-vessels"],
      actionTypes: ["review_vessel"],
      tools: ["vessel.lookup", "optional.missing"]
    });
    assert.equal(
      bootstrap.dependencies.find((dependency) => dependency.id === "Vessel")?.resolution?.resolver,
      "core.ontology"
    );
    assert.equal(
      bootstrap.dependencies.find((dependency) => dependency.id === "set-vessels")?.resolution?.resolver,
      "core.objects"
    );
    assert.equal(
      bootstrap.dependencies.find((dependency) => dependency.id === "review_vessel")?.resolution?.resolver,
      "core.actions"
    );
    assert.equal(
      bootstrap.dependencies.find((dependency) => dependency.id === "vessel.lookup")?.resolution?.resolver,
      "core.tools"
    );
    assert.equal(
      bootstrap.dependencies.find((dependency) => dependency.id === "optional.missing")?.status,
      "unavailable"
    );
    assert.deepEqual(objectSetScopes, [{ projectId: "project-one", resourceId: undefined, resourceType: undefined }]);
    assert.equal(
      bootstrap.application?.assetReferences.find((reference) => reference.id === "set-vessels")?.operationalRole,
      "event"
    );
  });

  it("keeps a valid object type available when only unrelated registry health is degraded", async () => {
    const persistence = createMemoryPlatformPersistence();
    const workbench = createPlatformApplicationWorkbenchService(
      "unused",
      { namespace: "registry-workbench-target-health-test" },
      persistence
    );
    const created = (await workbench.create({
      title: "Target-scoped ontology health",
      projectId: "project-one",
      actor: "admin",
      bindings: [{ kind: "ontology_object_type", id: "Vessel", required: true }]
    })).app;
    assert.ok(created);
    await workbench.publish(created.applicationId, { actor: "publisher" });
    const unhealthyRegistry = operationalOntologyRegistry();
    unhealthyRegistry.ok = false;

    const bootstrap = await buildOperationalApplicationBootstrap(
      createPlatformApplicationRegistryService({ workbench }),
      `workbench:${created.applicationId}`,
      { projectId: "project-one" },
      {
        ontology: { registry: () => unhealthyRegistry },
        capabilityAvailable: () => true
      }
    );

    assert.equal(bootstrap.readiness.state, "ready");
    assert.equal(bootstrap.readiness.unavailable, 0);
    assert.equal(bootstrap.dependencies.find((dependency) => dependency.id === "Vessel")?.status, "available");
  });

  it("fails closed when the requested object type has a blocking catalog issue", async () => {
    const persistence = createMemoryPlatformPersistence();
    const workbench = createPlatformApplicationWorkbenchService(
      "unused",
      { namespace: "registry-workbench-target-block-test" },
      persistence
    );
    const created = (await workbench.create({
      title: "Blocked target ontology health",
      projectId: "project-one",
      actor: "admin",
      bindings: [{ kind: "ontology_object_type", id: "Vessel", required: true }]
    })).app;
    assert.ok(created);
    await workbench.publish(created.applicationId, { actor: "publisher" });
    const invalidRegistry = operationalOntologyRegistry();
    invalidRegistry.objectTypes[0] = { ...invalidRegistry.objectTypes[0]!, properties: [] };

    const bootstrap = await buildOperationalApplicationBootstrap(
      createPlatformApplicationRegistryService({ workbench }),
      `workbench:${created.applicationId}`,
      { projectId: "project-one" },
      {
        ontology: { registry: () => invalidRegistry },
        capabilityAvailable: () => true
      }
    );

    assert.equal(bootstrap.readiness.state, "blocked");
    assert.equal(bootstrap.readiness.unavailable, 1);
    assert.match(bootstrap.diagnostics.join("\n"), /Vessel.*blocked.*no properties/i);
  });

  it("resolves a project application Action through scoped precedence instead of registry array order", async () => {
    const persistence = createMemoryPlatformPersistence();
    const workbench = createPlatformApplicationWorkbenchService(
      "unused",
      { namespace: "registry-workbench-action-precedence-test" },
      persistence
    );
    const created = (await workbench.create({
      title: "Action precedence",
      projectId: "project-one",
      actor: "admin",
      bindings: [{ kind: "action_type", id: "review_vessel", required: true }]
    })).app;
    assert.ok(created);
    await workbench.publish(created.applicationId, { actor: "publisher" });

    const baseRegistry = operationalActionRegistry();
    const baseAction = baseRegistry.actionTypes[0]!;
    const resourceScoped = {
      ...baseAction,
      version: "action-resource-v1",
      resourceId: "action-resource",
      resourceType: "action-type",
      projectBinding: {
        projectId: "project-one",
        resourceId: "action-resource",
        resourceType: "action-type"
      }
    } satisfies ActionTypeDefinition;
    const projectScoped = {
      ...baseAction,
      version: "action-project-v2",
      projectBinding: { projectId: "project-one" }
    } satisfies ActionTypeDefinition;
    const actions = {
      registryForScope: () => ({
        ...baseRegistry,
        actionTypes: [resourceScoped, projectScoped]
      })
    } as unknown as PlatformActionService;

    const bootstrap = await buildOperationalApplicationBootstrap(
      createPlatformApplicationRegistryService({ workbench }),
      `workbench:${created.applicationId}`,
      { projectId: "project-one" },
      { actions }
    );

    const dependency = bootstrap.dependencies.find((item) => item.id === "review_vessel");
    assert.equal(dependency?.status, "available");
    assert.equal(dependency?.resolution?.version, "action-project-v2");
  });

  it("assembles a project-scoped situation stream from declared ObjectSet roles", async () => {
    const persistence = createMemoryPlatformPersistence();
    const workbench = createPlatformApplicationWorkbenchService(
      "unused",
      { namespace: "registry-workbench-situation-test" },
      persistence
    );
    const created = (await workbench.create({
      title: "Operations feed",
      projectId: "project-one",
      actor: "admin",
      bindings: [{
        kind: "saved_object_set",
        id: "set-vessels",
        label: "Arrival events",
        required: true,
        operationalRole: "event"
      }]
    })).app;
    assert.ok(created);
    await workbench.publish(created.applicationId, { actor: "publisher" });
    const scopes: string[] = [];
    const objects = {
      getSavedObjectSet: async (_objectSetId: string, access?: PlatformObjectSetAccessRequest) => {
        scopes.push(access?.projectId ?? "");
        return {
          ok: true as const,
          kind: "saved_object_set" as const,
          generatedAt: "2026-07-20T00:00:00.000Z",
          objectSet: {
            objectSetId: "set-vessels",
            sourceObjectSetId: "set-vessels",
            name: "Vessels",
            projectId: "project-one",
            query: { objectTypeId: "Vessel", projectId: "project-one" },
            objectTypeId: "Vessel",
            total: 1,
            objectIds: ["vessel-one"],
            objectIdsTotalMode: "lower_bound" as const,
            objectIdsHasMore: true,
            membershipVersion: "set-v2",
            savedAt: "2026-07-20T00:00:00.000Z",
            updatedAt: "2026-07-20T00:00:00.000Z"
          },
          records: [{
            objectTypeId: "Vessel",
            objectId: "vessel-one",
            displayName: "Fallback vessel",
            properties: { name: "Canonical vessel" }
          }]
        };
      }
    } as unknown as PlatformObjectService;

    const situation = await buildOperationalApplicationSituation(
      createPlatformApplicationRegistryService({ workbench }),
      `workbench:${created.applicationId}`,
      { projectId: "project-one" },
      {
        objects,
        ontology: operationalOntologyService(),
        objectSetAccess: {
          organizationId: "platform",
          spaceId: "platform-default",
          mode: "read",
          principal: { id: "viewer-one", roles: ["viewer"], source: "verified_session" }
        },
        limitPerSource: 10
      }
    );

    assert.equal(situation.state, "ready");
    assert.deepEqual(situation.summary, { sources: 1, available: 1, unavailable: 0, total: 1, returned: 1 });
    assert.equal(situation.sources[0]?.operationalRole, "event");
    assert.equal(situation.sources[0]?.totalMode, "lower_bound");
    assert.equal(situation.sources[0]?.items[0]?.title, "Canonical vessel");
    assert.equal(situation.sources[0]?.items[0]?.record.objectId, "vessel-one");
    assert.equal(situation.performance.sourceReferences, 1);
    assert.equal(situation.performance.uniqueSourceReads, 1);
    assert.equal(situation.performance.sourceCacheHits, 0);
    assert.equal(situation.performance.maxConcurrentSourceReads, 1);
    assert.equal(situation.performance.limitPerSource, 10);
    assert.ok(situation.performance.totalMs >= 0);
    assert.deepEqual(scopes, ["project-one"]);
  });

  it("resolves Ontology assets across resources within the application project", async () => {
    const workshopRecord: WorkshopPublishedAppRecord = {
      draftId: "cross-resource-operations",
      appId: "cross-resource-operations",
      title: "Cross-resource operations",
      projectId: "project-one",
      resourceId: "workshop-one",
      resourceType: "runtime-workshop",
      projectBinding: {
        projectId: "project-one",
        resourceId: "workshop-one",
        resourceType: "runtime-workshop"
      },
      purpose: "Resolve declared Ontology assets from the project graph.",
      payload: normalizeWorkshopDraftPayload({
        schemaVersion: 1,
        id: "cross-resource-operations",
        name: "Cross-resource operations",
        description: "Resolve declared Ontology assets from the project graph.",
        variables: [{
          id: "reporting-points",
          name: "Reporting points",
          type: { kind: "object_set", objectTypeIds: ["MaritimeReportingPoint"] },
          definition: { kind: "ontology_object_set", objectTypeIds: ["MaritimeReportingPoint"] }
        }, {
          id: "reporting-functions",
          name: "Reporting functions",
          type: { kind: "object_set", objectTypeIds: ["MaritimeReportingFunction"] },
          definition: { kind: "ontology_object_set", objectTypeIds: ["MaritimeReportingFunction"] }
        }],
        widgets: [],
        layout: {
          pages: [{ id: "main", title: "Main", root: { id: "main:root", kind: "container", direction: "columns", children: [] } }],
          overlays: []
        },
        events: [],
        settings: {
          defaultPageId: "main",
          routing: { enabled: true, preservePage: true },
          stateSaving: { enabled: false, preservePage: true },
          theme: "system"
        }
      }),
      publishedAt: "2026-07-20T00:00:00.000Z",
      publishedBy: "publisher",
      draftVersion: 1,
      version: 1,
      notes: "Published cross-resource test fixture."
    };
    const workshop = {
      getPublishedApp: async () => workshopRecord,
      listPublishedApps: async () => [workshopRecord]
    } as unknown as import("../../core/runtime/platform_runtime_services.js").PlatformWorkshopService;

    const projectBinding = {
      projectId: "project-one",
      resourceId: "maritime-ontology",
      resourceType: "ontology"
    };
    const ontologyRegistry: OntologyRegistryResponse = {
      ...operationalOntologyRegistry(),
      summary: {
        ...operationalOntologyRegistry().summary,
        nodeTypes: 2,
        linkTypes: 1,
        implementedLinks: 1
      },
      objectTypes: [{
        id: "MaritimeReportingPoint",
        label: "Reporting point",
        pluralName: "Reporting points",
        description: "A maritime reporting point",
        category: "location",
        primaryKey: "id",
        displayField: "name",
        dataSources: [],
        properties: [
          { id: "id", label: "ID", type: "string", required: true },
          { id: "name", label: "Name", type: "string" }
        ],
        tools: [],
        projectId: "project-one",
        projectBinding
      }, {
        id: "MaritimeReportingFunction",
        label: "Reporting function",
        pluralName: "Reporting functions",
        description: "A governed reporting function",
        category: "reference",
        primaryKey: "id",
        displayField: "name",
        dataSources: [],
        properties: [
          { id: "id", label: "ID", type: "string", required: true },
          { id: "name", label: "Name", type: "string" }
        ],
        tools: [],
        projectId: "project-one",
        projectBinding
      }],
      links: [{
        id: "reporting-point-position-reference-function",
        label: "Position reference function",
        description: "Relates a reporting point to its governed function",
        from: "MaritimeReportingPoint",
        to: "MaritimeReportingFunction",
        fromSide: {
          objectTypeId: "MaritimeReportingPoint",
          displayName: "Reporting point",
          pluralDisplayName: "Reporting points",
          apiName: "reportingPoints",
          visibility: "normal"
        },
        toSide: {
          objectTypeId: "MaritimeReportingFunction",
          displayName: "Reporting function",
          apiName: "reportingFunction",
          visibility: "normal"
        },
        cardinality: "many_to_one",
        dataSources: [],
        resolverTools: [],
        implemented: true,
        projectId: "project-one",
        projectBinding
      }, {
        id: "reporting-point-position-reference-function",
        label: "Position reference function",
        description: "Duplicate retained resource projection",
        from: "MaritimeReportingPoint",
        to: "MaritimeReportingFunction",
        fromSide: {
          objectTypeId: "MaritimeReportingPoint",
          displayName: "Reporting point",
          pluralDisplayName: "Reporting points",
          apiName: "reportingPoints",
          visibility: "normal"
        },
        toSide: {
          objectTypeId: "MaritimeReportingFunction",
          displayName: "Reporting function",
          apiName: "reportingFunction",
          visibility: "normal"
        },
        cardinality: "many_to_one",
        dataSources: [],
        resolverTools: [],
        implemented: true,
        projectId: "project-one",
        projectBinding
      }]
    };

    const situation = await buildOperationalApplicationSituation(
      createPlatformApplicationRegistryService({ workshop }),
      "workshop:cross-resource-operations",
      {
        projectId: "project-one",
        resourceId: "workshop-one",
        resourceType: "runtime-workshop"
      },
      { ontology: { registry: () => ontologyRegistry } }
    );

    assert.equal(situation.state, "ready");
    assert.equal(situation.ontology.coverage, "available");
    assert.deepEqual(
      situation.ontology.definitions.map((definition) => definition.objectTypeId),
      ["MaritimeReportingPoint", "MaritimeReportingFunction"]
    );
    assert.equal(situation.ontology.links[0]?.definition.id, "reporting-point-position-reference-function");
    assert.equal(situation.ontology.links.length, 1);
    assert.deepEqual(situation.scope, {
      projectId: "project-one",
      resourceId: "workshop-one",
      resourceType: "runtime-workshop"
    });

    const publishedAt = "2026-07-20T00:05:00.000Z";
    const historicalDrafts: FoundryConfigDraftRecord[] = [
      ...ontologyRegistry.objectTypes.map((definition, index): FoundryConfigDraftRecord => ({
        draftId: `cross-resource-object-${index + 1}`,
        kind: "ontology_object_type",
        title: typeof definition.label === "string" ? definition.label : definition.id,
        status: "published",
        createdAt: "2026-07-20T00:01:00.000Z",
        updatedAt: publishedAt,
        createdBy: "publisher",
        projectId: "project-one",
        resourceId: "maritime-ontology",
        resourceType: "ontology",
        projectBinding,
        payload: { ...definition },
        notes: [],
        publishedAt,
        publishedBy: "publisher",
        publishedVersion: "v1"
      })),
      {
        draftId: "cross-resource-links",
        kind: "ontology",
        title: "Maritime reporting relations",
        status: "published",
        createdAt: "2026-07-20T00:01:00.000Z",
        updatedAt: publishedAt,
        createdBy: "publisher",
        projectId: "project-one",
        resourceId: "maritime-ontology",
        resourceType: "ontology",
        projectBinding,
        payload: {
          projectId: "project-one",
          resourceId: "maritime-ontology",
          resourceType: "ontology",
          projectBinding,
          links: ontologyRegistry.links,
          queryPatterns: []
        },
        notes: [],
        publishedAt,
        publishedBy: "publisher",
        publishedVersion: "v1"
      }
    ];
    const foundryConfig = {
      listPublishedDrafts: async (
        options: Parameters<NonNullable<PlatformFoundryConfigService["listPublishedDrafts"]>>[0]
      ) => historicalDrafts.filter((record) =>
        record.kind === options.kind && (!options.publishedAtTo || record.publishedAt! <= options.publishedAtTo)
      )
    } as unknown as PlatformFoundryConfigService;
    const historicalSituation = await buildOperationalApplicationSituation(
      createPlatformApplicationRegistryService({ workshop }),
      "workshop:cross-resource-operations",
      {
        projectId: "project-one",
        resourceId: "workshop-one",
        resourceType: "runtime-workshop"
      },
      {
        at: "2026-07-20T00:10:00Z",
        ontology: { registry: () => ontologyRegistry },
        foundryConfig
      }
    );

    assert.equal(
      historicalSituation.state,
      "ready",
      JSON.stringify({
        projection: historicalSituation.projection,
        ontology: historicalSituation.ontology,
        sources: historicalSituation.sources
      }, null, 2)
    );
    assert.equal(historicalSituation.ontology.mode, "historical");
    assert.equal(historicalSituation.ontology.coverage, "available");
    assert.equal(
      historicalSituation.ontology.links[0]?.definition.id,
      "reporting-point-position-reference-function"
    );
    assert.equal(historicalSituation.ontology.links.length, 1);
  });

  it("projects declared ObjectSet roles from one retained history frame without current-state fallback", async () => {
    const persistence = createMemoryPlatformPersistence();
    const workbench = createPlatformApplicationWorkbenchService(
      "unused",
      { namespace: "registry-workbench-historical-situation-test" },
      persistence
    );
    const created = (await workbench.create({
      title: "Historical operations feed",
      projectId: "project-one",
      actor: "admin",
      bindings: [{
        kind: "saved_object_set",
        id: "set-vessels",
        label: "Arrival events",
        required: true,
        operationalRole: "event"
      }, {
        kind: "ontology_object_type",
        id: "Vessel",
        label: "Historical Vessel",
        required: true
      }]
    })).app;
    assert.ok(created);
    await workbench.publish(created.applicationId, { actor: "publisher" });
    const frameCalls: Array<{ objectSetId: string; at: string; projectId?: string }> = [];
    const objects = {
      historyFrame: async (
        objectSetId: string,
        options: { at: string },
        access?: PlatformObjectSetAccessRequest
      ) => {
        frameCalls.push({ objectSetId, at: options.at, projectId: access?.projectId });
        return {
          ok: true as const,
          kind: "object_set_history_frame" as const,
          generatedAt: "2026-07-20T01:02:04.000Z",
          objectSetId,
          objectTypeId: "Vessel",
          source: "object_index_snapshots" as const,
          coverage: "available" as const,
          query: { at: options.at },
          membership: {
            version: "members-v7",
            savedAt: "2026-07-20T00:00:00.000Z",
            total: 3
          },
          snapshot: {
            snapshotId: "snapshot-at-clock",
            indexedAt: "2026-07-20T01:02:02.000Z"
          },
          page: { limit: 25, total: 3, hasMore: false, nextCursor: null },
          items: [{
            objectTypeId: "Vessel",
            objectId: "vessel-present",
            ordinal: 0,
            state: "present" as const,
            record: {
              objectTypeId: "Vessel",
              objectId: "vessel-present",
              displayName: "Fallback vessel",
              properties: {
                historicalName: "Historical vessel",
                currentName: "CURRENT DEFINITION MUST NOT LEAK"
              }
            }
          }, {
            objectTypeId: "Vessel",
            objectId: "vessel-absent",
            ordinal: 1,
            state: "absent" as const
          }, {
            objectTypeId: "Vessel",
            objectId: "vessel-unknown",
            ordinal: 2,
            state: "unknown" as const
          }],
          diagnostics: []
        };
      }
    } as unknown as PlatformObjectService;
    const historicalOntologyDraft: FoundryConfigDraftRecord = {
      draftId: "historical-vessel-definition",
      kind: "ontology_object_type",
      title: "Historical Vessel",
      status: "published",
      createdAt: "2099-07-20T01:00:00.000Z",
      updatedAt: "2099-07-20T01:01:00.000Z",
      createdBy: "publisher",
      publishedAt: "2099-07-20T01:01:00.000Z",
      publishedBy: "publisher",
      publishedVersion: "v7",
      projectId: "project-one",
      payload: {
        id: "Vessel",
        label: "Historical Vessel",
        pluralName: "Historical Vessels",
        description: "Immutable vessel schema at replay time",
        category: "asset",
        primaryKey: "id",
        displayField: "historicalName",
        projectId: "project-one",
        dataSources: [],
        properties: [
          { id: "id", label: "ID", type: "string", required: true },
          { id: "historicalName", label: "Historical name", type: "string" }
        ],
        tools: []
      },
      notes: []
    };
    const historicalSemanticDraft: FoundryConfigDraftRecord = {
      draftId: "historical-vessel-semantics",
      kind: "ontology",
      title: "Historical vessel semantics",
      status: "published",
      createdAt: "2099-07-20T01:00:00.000Z",
      updatedAt: "2099-07-20T01:01:30.000Z",
      createdBy: "publisher",
      publishedAt: "2099-07-20T01:01:30.000Z",
      publishedVersion: "semantic-v3",
      projectId: "project-one",
      payload: {
        projectId: "project-one",
        links: [{
          id: "vessel_related_to_vessel",
          label: "Related vessel",
          description: "Historical link",
          from: "Vessel",
          to: "Vessel",
          fromSide: {
            objectTypeId: "Vessel",
            displayName: "Related vessel origin",
            pluralDisplayName: "Related vessel origins",
            apiName: "relatedVesselOrigins",
            visibility: "normal"
          },
          toSide: {
            objectTypeId: "Vessel",
            displayName: "Related vessel destination",
            pluralDisplayName: "Related vessel destinations",
            apiName: "relatedVesselDestinations",
            visibility: "normal"
          },
          cardinality: "many_to_many",
          dataSources: [],
          resolverTools: [],
          implemented: true
        }],
        queryPatterns: [{ id: "related_vessels", label: "Related vessels", description: "Historical query", startTypes: ["Vessel"], traverses: ["vessel_related_to_vessel"], tools: [], scenarioIds: [], status: "ready" }]
      },
      notes: []
    };
    const foundryConfig = {
      listPublishedDrafts: async (
        options: Parameters<NonNullable<PlatformFoundryConfigService["listPublishedDrafts"]>>[0]
      ) => [historicalOntologyDraft, historicalSemanticDraft].filter((record) =>
        record.kind === options.kind && (!options.publishedAtTo || record.publishedAt! <= options.publishedAtTo)
      )
    } as unknown as PlatformFoundryConfigService;

    const situation = await buildOperationalApplicationSituation(
      createPlatformApplicationRegistryService({ workbench }),
      `workbench:${created.applicationId}`,
      { projectId: "project-one" },
      {
        at: "2099-07-20T01:02:03Z",
        objects,
        ontology: operationalOntologyService(),
        foundryConfig,
        objectSetAccess: {
          organizationId: "platform",
          spaceId: "platform-default",
          mode: "read",
          principal: { id: "viewer-one", roles: ["viewer"], source: "verified_session" }
        },
        limitPerSource: 25
      }
    );

    assert.equal(
      situation.state,
      "ready",
      JSON.stringify({
        projection: situation.projection,
        ontology: situation.ontology,
        sources: situation.sources
      }, null, 2)
    );
    assert.deepEqual(situation.projection, {
      mode: "historical",
      source: "object_index_snapshots",
      coverage: "available",
      requestedAt: "2099-07-20T01:02:03.000Z",
      ontology: "historical",
      diagnostics: []
    });
    assert.equal(situation.ontology.coverage, "available");
    assert.equal(situation.ontology.source, "foundry_config_published_draft");
    assert.equal(situation.ontology.definitions[0]?.definition?.displayField, "historicalName");
    assert.equal(situation.ontology.definitions[0]?.temporal?.publishedVersion, "v7");
    assert.equal(situation.ontology.links[0]?.definition.id, "vessel_related_to_vessel");
    assert.equal(situation.ontology.links[0]?.temporal?.publishedVersion, "semantic-v3");
    assert.equal(situation.ontology.queryPatterns[0]?.definition.id, "related_vessels");
    assert.equal(situation.ontology.queryPatterns[0]?.temporal?.publishedVersion, "semantic-v3");
    assert.deepEqual(situation.summary, { sources: 1, available: 1, unavailable: 0, total: 3, returned: 1 });
    assert.equal(situation.sources[0]?.items[0]?.title, "Historical vessel");
    assert.deepEqual(situation.sources[0]?.history, {
      requestedAt: "2099-07-20T01:02:03.000Z",
      coverage: "available",
      snapshot: { snapshotId: "snapshot-at-clock", indexedAt: "2026-07-20T01:02:02.000Z" },
      membershipVersion: "members-v7",
      loadedMembers: 3,
      totalMembers: 3,
      present: 1,
      absent: 1,
      unknown: 1,
      page: { limit: 25, total: 3, hasMore: false, nextCursor: null }
    });
    assert.deepEqual(frameCalls, [{
      objectSetId: "set-vessels",
      at: "2099-07-20T01:02:03.000Z",
      projectId: "project-one"
    }]);
    await assert.rejects(
      buildOperationalApplicationSituation(
        createPlatformApplicationRegistryService({ workbench }),
        `workbench:${created.applicationId}`,
        { projectId: "project-one" },
        { at: "not-a-time", objects }
      ),
      /at must be an ISO-8601 timestamp/
    );
  });

  it("blocks a published application when a required scoped asset is unavailable", async () => {
    const persistence = createMemoryPlatformPersistence();
    const workbench = createPlatformApplicationWorkbenchService(
      "unused",
      { namespace: "registry-workbench-runtime-block-test" },
      persistence
    );
    const created = (await workbench.create({
      title: "Blocked operations",
      projectId: "project-one",
      actor: "admin",
      bindings: [{ kind: "ontology_object_type", id: "MissingType", required: true }]
    })).app;
    assert.ok(created);
    await workbench.publish(created.applicationId, { actor: "publisher" });

    const bootstrap = await buildOperationalApplicationBootstrap(
      createPlatformApplicationRegistryService({ workbench }),
      `workbench:${created.applicationId}`,
      { projectId: "project-one" },
      {
        ontology: operationalOntologyService(),
        capabilityAvailable: () => true
      }
    );

    assert.equal(bootstrap.readiness.state, "blocked");
    assert.equal(bootstrap.readiness.unavailable, 1);
    assert.equal(bootstrap.readiness.declared, 0);
    assert.match(bootstrap.diagnostics.join("\n"), /MissingType.*not available in project 'project-one'/);
  });
});

describe("platform application historical version resolution", () => {
  it("selects immutable Workbench publish snapshots and ignores later edits to a published record", async () => {
    const persistence = createMemoryPlatformPersistence();
    const namespace = "registry-workbench-version-at-test";
    const v1 = workbenchVersionRecord({
      version: 1,
      draftVersion: 1,
      updatedAt: "2026-07-20T01:00:00.000Z",
      publishedAt: "2026-07-20T01:00:00.000Z",
      bindingId: "set-v1"
    });
    const edited = workbenchVersionRecord({
      version: 1,
      draftVersion: 2,
      updatedAt: "2026-07-20T02:00:00.000Z",
      publishedAt: "2026-07-20T01:00:00.000Z",
      bindingId: "set-unpublished-edit"
    });
    const v2 = workbenchVersionRecord({
      version: 2,
      draftVersion: 2,
      updatedAt: "2026-07-20T03:00:00.000Z",
      publishedAt: "2026-07-20T03:00:00.000Z",
      bindingId: "set-v2"
    });
    for (const record of [v1, edited, v2]) {
      await persistence.writeBatch([{ kind: "application-workbench.upsert", namespace, record }]);
    }
    const workbench = createPlatformApplicationWorkbenchService("unused", { namespace }, persistence);
    const registry = createPlatformApplicationRegistryService({ workbench });

    const before = await registry.getAt("workbench:history-app", "2026-07-20T00:59:59Z", { projectId: "project-one" });
    const atV1 = await registry.getAt("workbench:history-app", "2026-07-20T02:30:00Z", { projectId: "project-one" });
    const atV2 = await registry.getAt("workbench:history-app", "2026-07-20T03:30:00Z", { projectId: "project-one" });

    assert.equal(before.app, null);
    assert.equal(before.temporal?.coverage, "unavailable");
    assert.equal(atV1.app?.version, 1);
    assert.deepEqual(atV1.app?.references.savedObjectSets, ["set-v1"]);
    assert.equal(atV1.temporal?.source, "resource_kernel_versions");
    assert.equal(atV1.temporal?.resolvedAt, "2026-07-20T01:00:00.000Z");
    assert.equal(atV2.app?.version, 2);
    assert.deepEqual(atV2.app?.references.savedObjectSets, ["set-v2"]);
  });

  it("selects Workshop payload and audit data from the retained publication version", async () => {
    const current = workshopVersionedRecord();
    const workshop = {
      getPublishedApp: async () => current,
      listPublishedApps: async () => [current]
    } as unknown as import("../../core/runtime/platform_runtime_services.js").PlatformWorkshopService;
    const registry = createPlatformApplicationRegistryService({ workshop });
    const filters = { projectId: "project-one", resourceId: "workshop-one", resourceType: "runtime-workshop" };

    const early = await registry.getAt("workshop:workshop-app", "2026-07-20T01:30:00Z", filters);
    const late = await registry.getAt("workshop:workshop-app", "2026-07-20T02:30:00Z", filters);

    assert.equal(early.app?.version, 1);
    assert.deepEqual(early.app?.references.savedObjectSets, ["set-workshop-v1"]);
    assert.deepEqual(early.app?.references.actionTypes, ["action-workshop-v1"]);
    assert.equal(early.app?.auditTrail?.length, 1);
    assert.equal(early.app?.access?.updatedAt, "2026-07-20T01:00:00.000Z");
    assert.equal(early.temporal?.source, "workshop_version_history");
    assert.equal(late.app?.version, 2);
    assert.deepEqual(late.app?.references.savedObjectSets, ["set-workshop-v2"]);
  });

  it("does not fall back to the current Agent application when history is not retained", async () => {
    const registry = createPlatformApplicationRegistryService({
      producers: [{
        producer: "agent",
        capabilityId: "core.agents",
        route: "/api/agents/apps",
        unavailableMessage: "Agent unavailable",
        list: async () => [],
        get: async () => null
      }]
    });
    const response = await registry.getAt(
      "agent:agent-one",
      "2026-07-20T01:00:00Z",
      { projectId: "project-one", resourceId: "agent-one", resourceType: "runtime-agent" }
    );
    assert.equal(response.app, null);
    assert.equal(response.temporal?.coverage, "unavailable");
    assert.equal(response.temporal?.source, "unavailable");
    assert.match(response.provenance.diagnostics.join("\n"), /current application state was not used/);
  });

  it("drives historical Situation and Decisions from the resolved Workbench version", async () => {
    const persistence = createMemoryPlatformPersistence();
    const namespace = "registry-workbench-version-consumers-test";
    for (const record of [
      workbenchVersionRecord({ version: 1, draftVersion: 1, updatedAt: "2026-07-20T01:00:00.000Z", publishedAt: "2026-07-20T01:00:00.000Z", bindingId: "set-v1", actionId: "action-v1" }),
      workbenchVersionRecord({ version: 2, draftVersion: 2, updatedAt: "2026-07-20T03:00:00.000Z", publishedAt: "2026-07-20T03:00:00.000Z", bindingId: "set-v2", actionId: "action-v2" })
    ]) {
      await persistence.writeBatch([{ kind: "application-workbench.upsert", namespace, record }]);
    }
    const registry = createPlatformApplicationRegistryService({
      workbench: createPlatformApplicationWorkbenchService("unused", { namespace }, persistence)
    });
    const frameIds: string[] = [];
    const objects = {
      historyFrame: async (objectSetId: string, options: { at: string }) => {
        frameIds.push(objectSetId);
        return {
          ok: true as const,
          kind: "object_set_history_frame" as const,
          generatedAt: options.at,
          objectSetId,
          objectTypeId: "Vessel",
          source: "object_index_snapshots" as const,
          coverage: "available" as const,
          query: { at: options.at },
          membership: { version: `members-${objectSetId}`, savedAt: options.at, total: 0 },
          page: { limit: 25, total: 0, hasMore: false, nextCursor: null },
          items: [],
          diagnostics: []
        };
      }
    } as unknown as PlatformObjectService;
    const earlySituation = await buildOperationalApplicationSituation(registry, "workbench:history-app", { projectId: "project-one" }, { at: "2026-07-20T02:00:00Z", objects });
    const lateSituation = await buildOperationalApplicationSituation(registry, "workbench:history-app", { projectId: "project-one" }, { at: "2026-07-20T04:00:00Z", objects });
    const earlyDecisions = await buildOperationalApplicationDecisions(registry, "workbench:history-app", { projectId: "project-one" }, { at: "2026-07-20T02:00:00Z", persistence, persistenceNamespace: namespace });
    const lateDecisions = await buildOperationalApplicationDecisions(registry, "workbench:history-app", { projectId: "project-one" }, { at: "2026-07-20T04:00:00Z", persistence, persistenceNamespace: namespace });

    assert.deepEqual(frameIds, ["set-v1", "set-v2"]);
    assert.equal(earlySituation.applicationVersion, 1);
    assert.equal(lateSituation.applicationVersion, 2);
    assert.deepEqual(earlyDecisions.actions.map((action) => action.actionTypeId), ["action-v1"]);
    assert.deepEqual(lateDecisions.actions.map((action) => action.actionTypeId), ["action-v2"]);
  });
});

describe("platform operational application decisions", () => {
  it("returns only current-project proposals for Action types declared by the application", async () => {
    const persistence = createMemoryPlatformPersistence();
    const workbench = createPlatformApplicationWorkbenchService(
      "unused",
      { namespace: "operational-decisions-test" },
      persistence
    );
    const created = (await workbench.create({
      title: "Decision console",
      projectId: "project-one",
      actor: "publisher",
      bindings: [
        { kind: "action_type", id: "review_vessel", label: "Review vessel", required: true, operationalRole: "decision" },
        { kind: "saved_object_set", id: "set-evidence", label: "Evidence", required: false, operationalRole: "evidence" },
        { kind: "saved_object_set", id: "set-decisions", label: "Decisions", required: false, operationalRole: "decision" }
      ]
    })).app;
    assert.ok(created);
    await workbench.publish(created.applicationId, { actor: "publisher" });
    const registry = createPlatformApplicationRegistryService({ workbench });
    const proposalFilters: unknown[] = [];
    const proposalService = {
      list: async (_limit: number, filters = {}) => {
        proposalFilters.push(filters);
        return [
          operationalProposal({ proposalId: "proposal-visible" }),
          operationalProposal({ proposalId: "proposal-other-action", actionTypeId: "other_action" }),
          operationalProposal({ proposalId: "proposal-other-project", projectId: "project-two" })
        ];
      }
    } as unknown as PlatformWriteProposalService;

    const response = await buildOperationalApplicationDecisions(
      registry,
      `workbench:${created.applicationId}`,
      { projectId: "project-one" },
      {
        actions: operationalActionService(),
        proposals: proposalService,
        projectAccess: { actor: "viewer" },
        objectSetAccess: {
          mode: "read",
          projectId: "project-one",
          scope: "project",
          principal: { id: "viewer", groups: [], roles: [], permissions: [], source: "verified_session" }
        }
      }
    );

    assert.equal(response.state, "ready");
    assert.equal(response.actions.length, 1);
    assert.equal(response.actions[0]?.status, "available");
    assert.deepEqual(response.proposals.map((proposal) => proposal.proposalId), ["proposal-visible"]);
    assert.equal(response.approvalQueue.mode, "current");
    assert.deepEqual(response.approvalQueue.principal, { id: "viewer", verified: true });
    assert.deepEqual(response.approvalQueue.summary, {
      pending: 1,
      ready: 1,
      blocked: 0,
      requesterConflicts: 0
    });
    assert.deepEqual(response.approvalQueue.tasks.map((task) => ({
      proposalId: task.proposalId,
      state: task.state,
      canDecide: task.canDecide
    })), [{ proposalId: "proposal-visible", state: "ready", canDecide: true }]);
    assert.deepEqual(proposalFilters, [{
      projectId: "project-one",
      actor: "viewer",
      actionTypeIds: ["review_vessel"]
    }]);
    assert.deepEqual(response.summary, {
      actions: 1,
      availableActions: 1,
      unavailableActions: 0,
      proposals: 1,
      draft: 1,
      approved: 0,
      rejected: 0,
      withdrawn: 0,
      executed: 0,
      failed: 0,
      evidenceSources: 1,
      decisionSources: 1
    });
  });

  it("projects only decisions with exact selected-object evidence and pushes focus into proposal storage", async () => {
    const persistence = createMemoryPlatformPersistence();
    const workbench = createPlatformApplicationWorkbenchService(
      "unused",
      { namespace: "operational-focused-decisions-test" },
      persistence
    );
    const created = (await workbench.create({
      title: "Focused decision console",
      projectId: "project-one",
      actor: "publisher",
      bindings: [
        { kind: "action_type", id: "review_vessel", required: true, operationalRole: "decision" }
      ]
    })).app;
    assert.ok(created);
    await workbench.publish(created.applicationId, { actor: "publisher" });
    const proposalFilters: unknown[] = [];
    const proposals = {
      list: async (_limit: number, filters = {}) => {
        proposalFilters.push(filters);
        return [
          operationalProposal({
            proposalId: "proposal-object-one",
            parameters: { vessel: "vessel-one" }
          }),
          operationalProposal({
            proposalId: "proposal-object-two",
            parameters: { vessel: "vessel-two" }
          }),
          operationalProposal({
            proposalId: "proposal-saved-set",
            executionTarget: {
              kind: "saved_object_set",
              savedObjectSetId: "selected-vessels",
              objectTypeId: "Vessel",
              total: 1,
              objectIdPreview: ["vessel-one"]
            }
          }),
          operationalProposal({
            proposalId: "proposal-unproven-text",
            target: "vessel-one",
            executionTarget: { kind: "free_text", target: "vessel-one" }
          })
        ];
      }
    } as unknown as PlatformWriteProposalService;
    const registry = createPlatformApplicationRegistryService({ workbench });
    const focus = { objectTypeId: "Vessel", objectId: "vessel-one" };

    const response = await buildOperationalApplicationDecisions(
      registry,
      `workbench:${created.applicationId}`,
      { projectId: "project-one" },
      {
        actions: operationalActionService(),
        proposals,
        projectAccess: { actor: "viewer" },
        objectSetAccess: {
          mode: "read",
          projectId: "project-one",
          scope: "project",
          principal: { id: "viewer", groups: [], roles: [], permissions: [], source: "verified_session" }
        },
        focus
      }
    );

    assert.deepEqual(response.focus, focus);
    assert.deepEqual(response.actions.map((action) => action.actionTypeId), ["review_vessel"]);
    assert.deepEqual(
      response.proposals.map((proposal) => proposal.proposalId).sort(),
      ["proposal-object-one", "proposal-saved-set"]
    );
    assert.deepEqual(response.summary, {
      actions: 1,
      availableActions: 1,
      unavailableActions: 0,
      proposals: 2,
      draft: 2,
      approved: 0,
      rejected: 0,
      withdrawn: 0,
      executed: 0,
      failed: 0,
      evidenceSources: 0,
      decisionSources: 0
    });
    assert.deepEqual(proposalFilters, [{
      projectId: "project-one",
      actor: "viewer",
      actionTypeIds: ["review_vessel"],
      objectFocus: {
        objectTypeId: "Vessel",
        objectId: "vessel-one",
        objectReferenceParameterIdsByActionType: {
          review_vessel: ["vessel"]
        }
      }
    }]);
    await assert.rejects(
      buildOperationalApplicationDecisions(
        registry,
        `workbench:${created.applicationId}`,
        { projectId: "project-one" },
        { focus, at: "2026-07-20T01:00:00Z" }
      ),
      /cannot be combined/
    );
  });

  it("projects an actor-aware approval work queue without weakening decision authority", async () => {
    const persistence = createMemoryPlatformPersistence();
    const workbench = createPlatformApplicationWorkbenchService(
      "unused",
      { namespace: "operational-approval-queue-test" },
      persistence
    );
    const created = (await workbench.create({
      title: "Approval console",
      projectId: "project-one",
      actor: "publisher",
      bindings: [{ kind: "action_type", id: "review_vessel", required: true, operationalRole: "decision" }]
    })).app;
    assert.ok(created);
    await workbench.publish(created.applicationId, { actor: "publisher" });
    const proposals = {
      list: async () => [
        operationalProposal({ proposalId: "proposal-self", requestedBy: "viewer", approvalGroups: ["maritime-approvers"] }),
        operationalProposal({ proposalId: "proposal-peer", requestedBy: "operator", approvalGroups: ["maritime-approvers"] })
      ]
    } as unknown as PlatformWriteProposalService;
    const registry = createPlatformApplicationRegistryService({ workbench });
    const buildFor = (id: string, groups: string[]) => buildOperationalApplicationDecisions(
      registry,
      `workbench:${created.applicationId}`,
      { projectId: "project-one" },
      {
        actions: operationalActionService(),
        proposals,
        projectAccess: { actor: id },
        objectSetAccess: {
          mode: "read",
          projectId: "project-one",
          scope: "project",
          principal: { id, groups, roles: [], permissions: [], source: "verified_session" }
        }
      }
    );

    const viewer = await buildFor("viewer", []);
    assert.deepEqual(viewer.approvalQueue.summary, {
      pending: 2,
      ready: 0,
      blocked: 2,
      requesterConflicts: 1
    });
    assert.equal(viewer.approvalQueue.tasks.find((task) => task.proposalId === "proposal-self")?.state, "requester_conflict");
    assert.deepEqual(
      viewer.approvalQueue.tasks.find((task) => task.proposalId === "proposal-peer")?.blockedChecks,
      ["approval_group"]
    );

    const approver = await buildFor("approver", ["maritime-approvers"]);
    assert.deepEqual(approver.approvalQueue.summary, {
      pending: 2,
      ready: 2,
      blocked: 0,
      requesterConflicts: 0
    });
    assert.equal(approver.approvalQueue.tasks.every((task) => task.canDecide), true);
  });

  it("resolves current Actions from the project graph instead of treating the application resource as the Action owner", async () => {
    assert.deepEqual(operationalApplicationActionScope({
      projectId: "project-one",
      resourceId: "workshop-resource",
      resourceType: "runtime-workshop"
    }), {
      projectId: "project-one",
      scope: "project"
    });
    const persistence = createMemoryPlatformPersistence();
    const workbench = createPlatformApplicationWorkbenchService(
      "unused",
      { namespace: "operational-cross-resource-action-test" },
      persistence
    );
    const created = (await workbench.create({
      title: "Cross-resource Action console",
      projectId: "project-one",
      actor: "publisher",
      bindings: [{ kind: "action_type", id: "review_vessel", required: true, operationalRole: "decision" }]
    })).app;
    assert.ok(created);
    await workbench.publish(created.applicationId, { actor: "publisher" });
    const observedResourceFilters: Array<string | undefined> = [];
    const foundryConfig = {
      listPublishedDrafts: async (
        options: Parameters<NonNullable<PlatformFoundryConfigService["listPublishedDrafts"]>>[0]
      ) => {
        observedResourceFilters.push(options.resourceId);
        const selected = historicalActionDraft(
          "2099-01-03T00:00:00.000Z",
          options.resourceId ? "v1" : "v2",
          options.resourceId ? "low" : "high"
        );
        return [{
          ...selected,
          resourceId: options.resourceId ?? "action-resource",
          resourceType: "ontology-action-type"
        }];
      }
    } as unknown as PlatformFoundryConfigService;

    const response = await buildOperationalApplicationDecisions(
      createPlatformApplicationRegistryService({ workbench }),
      `workbench:${created.applicationId}`,
      { projectId: "project-one" },
      { actions: operationalActionService(), foundryConfig }
    );

    assert.notEqual(response.state, "blocked");
    assert.equal(response.actions[0]?.definition?.version, "v2");
    assert.equal(response.actions[0]?.definition?.riskLevel, "high");
    assert.ok(observedResourceFilters.length > 0);
    assert.equal(observedResourceFilters.every((resourceId) => resourceId === undefined), true);
  });

  it("projects proposal status at the requested time from the immutable governed-write ledger", async () => {
    const persistence = createMemoryPlatformPersistence();
    const workbench = createPlatformApplicationWorkbenchService(
      "unused",
      { namespace: "operational-historical-decisions-test" },
      persistence
    );
    const created = (await workbench.create({
      title: "Historical decision console",
      projectId: "project-one",
      actor: "publisher",
      bindings: [
        { kind: "action_type", id: "review_vessel", label: "Review vessel", required: true, operationalRole: "decision" },
        { kind: "saved_object_set", id: "set-evidence", label: "Evidence", required: false, operationalRole: "evidence" }
      ]
    })).app;
    assert.ok(created);
    await workbench.publish(created.applicationId, { actor: "publisher" });
    for (const event of [
      {
        eventType: "governed_write.proposal.created",
        payload: { proposalId: "proposal-history", projectId: "project-one", actionTypeId: "review_vessel", requestedBy: "operator", status: "draft" }
      },
      {
        eventType: "governed_write.proposal.approved",
        payload: { proposalId: "proposal-history", projectId: "project-one", actionTypeId: "review_vessel", requestedBy: "operator", status: "approved" }
      },
      {
        eventType: "governed_write.proposal.shadow_execution_recorded",
        payload: {
          proposalId: "proposal-history",
          projectId: "project-one",
          actionTypeId: "review_vessel",
          recordedBy: "operator",
          shadowExecutionId: "shadow-history",
          inputDigest: `sha256:${"a".repeat(64)}`,
          externalWriteSubmitted: false,
          actualOutcomeStatus: "not_observed"
        }
      },
      {
        eventType: "governed_write.proposal.outcome_observed",
        payload: {
          proposalId: "proposal-history",
          projectId: "project-one",
          actionTypeId: "review_vessel",
          recordedBy: "outcome-signer",
          observationId: "outcome-history",
          shadowExecutionId: "shadow-history",
          actualOutcomeStatus: "observed"
        }
      },
      {
        eventType: "governed_write.proposal.decision_reviewed",
        payload: {
          proposalId: "proposal-history",
          projectId: "project-one",
          actionTypeId: "review_vessel",
          reviewedBy: "decision-reviewer",
          reviewId: "review-history",
          shadowExecutionId: "shadow-history",
          assessment: "partially_confirmed",
          actualOutcomeStatus: "reviewed"
        }
      },
      {
        eventType: "governed_write.execution_outbox.drained",
        payload: { proposalId: "proposal-history", projectId: "project-one", actionTypeId: "review_vessel", outboxId: "outbox-history", outboxStatus: "executed" }
      }
    ]) {
      await persistence.appendEvent({
        namespace: "operational-historical-decisions-test",
        area: "governed-write",
        eventType: event.eventType,
        recordId: "proposal-history",
        payload: event.payload
      });
    }
    let proposalReads = 0;
    const response = await buildOperationalApplicationDecisions(
      createPlatformApplicationRegistryService({ workbench }),
      `workbench:${created.applicationId}`,
      { projectId: "project-one" },
      {
        at: "2099-07-20T01:02:03Z",
        actions: operationalActionService(),
        persistence,
        persistenceNamespace: "operational-historical-decisions-test",
        proposals: { list: async () => { proposalReads += 1; return []; } } as unknown as PlatformWriteProposalService
      }
    );

    assert.equal(response.state, "degraded");
    assert.equal(response.actions.length, 1);
    assert.equal(response.actions[0]?.status, "unavailable");
    assert.deepEqual(response.proposals, []);
    assert.equal(proposalReads, 0);
    assert.equal(response.projection.mode, "historical");
    assert.equal(response.projection.coverage, "unavailable");
    assert.equal(response.projection.requestedAt, "2099-07-20T01:02:03.000Z");
    assert.equal(response.projection.actions, "unavailable");
    assert.equal(response.projection.proposals, "historical");
    assert.equal(response.history?.coverage, "available");
    assert.equal(response.history?.scannedEvents, 6);
    assert.equal(response.history?.transitions.length, 6);
    assert.equal(response.history?.proposals[0]?.proposalId, "proposal-history");
    assert.equal(response.history?.proposals[0]?.status, "executed");
    assert.equal(response.history?.proposals[0]?.outboxId, "outbox-history");
    assert.equal(response.history?.proposals[0]?.shadowExecutionId, "shadow-history");
    assert.equal(response.history?.proposals[0]?.externalWriteSubmitted, false);
    assert.equal(response.history?.proposals[0]?.actualOutcomeStatus, "reviewed");
    assert.equal(response.history?.proposals[0]?.outcomeObservationId, "outcome-history");
    assert.equal(response.history?.proposals[0]?.outcomeObservationCount, 1);
    assert.equal(response.history?.proposals[0]?.decisionReviewId, "review-history");
    assert.equal(response.history?.proposals[0]?.decisionReviewCount, 1);
    assert.equal(response.history?.proposals[0]?.decisionReviewAssessment, "partially_confirmed");
    assert.equal(response.summary.actions, 1);
    assert.equal(response.summary.proposals, 1);
    assert.equal(response.summary.executed, 1);
    assert.equal(response.summary.evidenceSources, 1);
  });

  it("resolves the Action schema, rules, and risk from the publication visible at the replay time", async () => {
    const persistence = createMemoryPlatformPersistence();
    const workbench = createPlatformApplicationWorkbenchService("unused", { namespace: "operational-historical-action-test" }, persistence);
    const created = (await workbench.create({
      title: "Historical Action console",
      projectId: "project-one",
      actor: "publisher",
      bindings: [{ kind: "action_type", id: "review_vessel", required: true, operationalRole: "decision" }]
    })).app;
    assert.ok(created);
    await workbench.publish(created.applicationId, { actor: "publisher" });
    const v1 = historicalActionDraft("2099-01-01T00:00:00.000Z", "v1", "low");
    const v2 = historicalActionDraft("2099-01-03T00:00:00.000Z", "v2", "high");
    const observedCutoffs: string[] = [];
    const foundryConfig = {
      listPublishedDrafts: async (
        options: Parameters<NonNullable<PlatformFoundryConfigService["listPublishedDrafts"]>>[0]
      ) => {
        if (options.publishedAtTo) observedCutoffs.push(options.publishedAtTo);
        if (options.kind !== "action_type") return [];
        return [v2, v1].filter((draft) => !options.publishedAtTo || draft.publishedAt! <= options.publishedAtTo);
      }
    } as unknown as PlatformFoundryConfigService;
    const common = {
      actions: operationalActionService(),
      foundryConfig,
      persistence,
      persistenceNamespace: "operational-historical-action-test"
    };

    const before = await buildOperationalApplicationDecisions(
      createPlatformApplicationRegistryService({ workbench }),
      `workbench:${created.applicationId}`,
      { projectId: "project-one" },
      { ...common, at: "2098-12-31T00:00:00Z" }
    );
    const atV1 = await buildOperationalApplicationDecisions(
      createPlatformApplicationRegistryService({ workbench }),
      `workbench:${created.applicationId}`,
      { projectId: "project-one" },
      { ...common, at: "2099-01-02T00:00:00Z" }
    );
    const atV2 = await buildOperationalApplicationDecisions(
      createPlatformApplicationRegistryService({ workbench }),
      `workbench:${created.applicationId}`,
      { projectId: "project-one" },
      { ...common, at: "2099-01-04T00:00:00Z" }
    );

    assert.equal(before.actions[0]?.status, "unavailable");
    assert.equal(before.actions[0]?.definition, undefined);
    assert.equal(before.projection.actions, "historical");
    assert.equal(before.projection.coverage, "partial");
    assert.equal(atV1.state, "ready");
    assert.equal(atV1.projection.actions, "historical");
    assert.equal(atV1.projection.coverage, "available");
    assert.equal(atV1.actions[0]?.definition?.version, "v1");
    assert.equal(atV1.actions[0]?.definition?.riskLevel, "low");
    assert.equal(atV1.actions[0]?.definition?.validationRules[0]?.expression, "target.readiness == 'ready'");
    assert.equal(atV1.actions[0]?.temporal?.source, "foundry_config_published_draft");
    assert.equal(atV1.actions[0]?.temporal?.publishedVersion, "v1");
    assert.equal(atV2.actions[0]?.definition?.version, "v2");
    assert.equal(atV2.actions[0]?.definition?.riskLevel, "high");
    assert.equal(atV2.actions[0]?.temporal?.publishedVersion, "v2");
    assert.equal(observedCutoffs.includes("2099-01-02T00:00:00.000Z"), true);
    assert.equal(observedCutoffs.includes("2099-01-04T00:00:00.000Z"), true);
  });

  it("marks historical decision coverage partial when the configured ledger safety bound is reached", async () => {
    const persistence = createMemoryPlatformPersistence();
    const workbench = createPlatformApplicationWorkbenchService("unused", { namespace: "operational-history-bound-test" }, persistence);
    const created = (await workbench.create({
      title: "Bounded decision history",
      projectId: "project-one",
      actor: "publisher",
      bindings: [{ kind: "action_type", id: "review_vessel", required: true, operationalRole: "decision" }]
    })).app;
    assert.ok(created);
    await workbench.publish(created.applicationId, { actor: "publisher" });
    for (const status of ["draft", "approved"]) {
      await persistence.appendEvent({
        namespace: "operational-history-bound-test",
        area: "governed-write",
        eventType: status === "draft" ? "governed_write.proposal.created" : "governed_write.proposal.approved",
        recordId: "proposal-bounded",
        payload: { proposalId: "proposal-bounded", projectId: "project-one", actionTypeId: "review_vessel", status }
      });
    }
    const response = await buildOperationalApplicationDecisions(
      createPlatformApplicationRegistryService({ workbench }),
      `workbench:${created.applicationId}`,
      { projectId: "project-one" },
      { at: "2099-01-01T00:00:00Z", persistence, persistenceNamespace: "operational-history-bound-test", historyEventLimit: 1 }
    );
    assert.equal(response.history?.coverage, "partial");
    assert.equal(response.history?.truncated, true);
    assert.equal(response.history?.scannedEvents, 1);
    assert.match(response.history?.diagnostics[0] ?? "", /1-event safety bound/);
  });

  it("blocks when a required application Action type is unavailable", async () => {
    const persistence = createMemoryPlatformPersistence();
    const workbench = createPlatformApplicationWorkbenchService(
      "unused",
      { namespace: "operational-decisions-blocked-test" },
      persistence
    );
    const created = (await workbench.create({
      title: "Blocked decision console",
      projectId: "project-one",
      actor: "publisher",
      bindings: [{ kind: "action_type", id: "missing_action", required: true }]
    })).app;
    assert.ok(created);
    await workbench.publish(created.applicationId, { actor: "publisher" });
    const response = await buildOperationalApplicationDecisions(
      createPlatformApplicationRegistryService({ workbench }),
      `workbench:${created.applicationId}`,
      { projectId: "project-one" },
      { actions: operationalActionService() }
    );

    assert.equal(response.state, "blocked");
    assert.equal(response.summary.unavailableActions, 1);
    assert.match(response.actions[0]?.diagnostic ?? "", /not available to the current principal/);
  });

});

describe("platform operational application activity", () => {
  it("separates immutable audit events from scoped current object snapshots", async () => {
    const persistence = createMemoryPlatformPersistence();
    const workbench = createPlatformApplicationWorkbenchService(
      "unused",
      { namespace: "operational-activity-workbench-test" },
      persistence
    );
    const created = (await workbench.create({
      title: "Operations replay",
      projectId: "project-one",
      actor: "publisher",
      bindings: [
        { kind: "action_type", id: "review_vessel", label: "Review vessel", required: true },
        { kind: "saved_object_set", id: "set-vessels", label: "Vessel events", required: true, operationalRole: "event" }
      ]
    })).app;
    assert.ok(created);
    await workbench.publish(created.applicationId, { actor: "publisher" });
    await persistence.appendEvent({
      namespace: "operational-activity-test",
      area: "governed-write",
      eventType: "governed_write.proposal.created",
      recordId: "proposal-visible",
      payload: {
        proposalId: "proposal-visible",
        projectId: "project-one",
        actionTypeId: "review_vessel",
        requestedBy: "operator",
        status: "draft"
      }
    });
    await persistence.appendEvent({
      namespace: "operational-activity-test",
      area: "governed-write",
      eventType: "governed_write.proposal.created",
      recordId: "proposal-other-project",
      payload: {
        proposalId: "proposal-other-project",
        projectId: "project-two",
        actionTypeId: "review_vessel"
      }
    });
    const objects = {
      getSavedObjectSet: async () => ({
        ok: true as const,
        kind: "saved_object_set" as const,
        generatedAt: "2026-07-20T02:00:00.000Z",
        objectSet: {
          objectSetId: "set-vessels",
          sourceObjectSetId: "set-vessels",
          name: "Vessels",
          projectId: "project-one",
          query: { objectTypeId: "Vessel", projectId: "project-one" },
          objectTypeId: "Vessel",
          total: 1,
          objectIds: ["vessel-one"],
          membershipVersion: "set-v2",
          savedAt: "2026-07-20T02:00:00.000Z",
          updatedAt: "2026-07-20T02:00:00.000Z"
        },
        records: [{
          objectTypeId: "Vessel",
          objectId: "vessel-one",
          properties: { name: "Canonical vessel" },
          updatedAt: "2026-07-20T02:00:00.000Z"
        }]
      })
    } as unknown as PlatformObjectService;
    const proposals = {
      list: async () => [operationalProposal({ proposalId: "proposal-visible" })]
    } as unknown as PlatformWriteProposalService;

    const activity = await buildOperationalApplicationActivity(
      createPlatformApplicationRegistryService({ workbench }),
      `workbench:${created.applicationId}`,
      { projectId: "project-one" },
      {
        ontology: operationalOntologyService(),
        objects,
        actions: operationalActionService(),
        proposals,
        persistence,
        persistenceNamespace: "operational-activity-test",
        activityLimit: 100
      }
    );

    assert.equal(activity.state, "degraded");
    assert.equal(activity.summary.governanceAuditEvents, 1);
    assert.equal(activity.summary.objectSnapshots, 1);
    assert.equal(activity.summary.applicationAuditEvents, 0);
    assert.equal(activity.summary.historicalAuditEvents, 1);
    assert.equal(activity.items.some((item) => item.activityId === "object:Vessel:vessel-one:2026-07-20T02:00:00.000Z"), true);
    assert.equal(activity.items.some((item) => item.proposalId === "proposal-visible"), true);
    assert.equal(activity.items.some((item) => item.proposalId === "proposal-other-project"), false);
    assert.deepEqual(activity.coverage, {
      applicationAudit: "degraded",
      governanceAudit: "available",
      objectSnapshots: "available"
    });
    assert.deepEqual(activity.replay, {
      mode: "audit_only",
      state: "partial",
      loadedEvents: 1,
      availableEvents: 1,
      firstAt: activity.items.find((item) => item.proposalId === "proposal-visible")?.at,
      lastAt: activity.items.find((item) => item.proposalId === "proposal-visible")?.at,
      objectHistory: "unavailable",
      excludedCurrentSnapshots: 1
    });

    const firstPage = await buildOperationalApplicationActivity(
      createPlatformApplicationRegistryService({ workbench }),
      `workbench:${created.applicationId}`,
      { projectId: "project-one" },
      {
        ontology: operationalOntologyService(),
        objects,
        actions: operationalActionService(),
        proposals,
        persistence,
        persistenceNamespace: "operational-activity-test",
        activityLimit: 1
      }
    );
    assert.equal(firstPage.page.nextCursor !== null, true);
    assert.ok(firstPage.page.nextCursor);
    assert.equal(firstPage.items.length, 1);

    const secondPage = await buildOperationalApplicationActivity(
      createPlatformApplicationRegistryService({ workbench }),
      `workbench:${created.applicationId}`,
      { projectId: "project-one" },
      {
        ontology: operationalOntologyService(),
        objects,
        actions: operationalActionService(),
        proposals,
        persistence,
        persistenceNamespace: "operational-activity-test",
        activityLimit: 1,
        activityCursor: firstPage.page.nextCursor
      }
    );
    assert.equal(secondPage.query.cursor, firstPage.page.nextCursor);
    assert.equal(secondPage.page.nextCursor !== null, false);
    assert.equal(secondPage.items.length, 1);
    assert.notEqual(secondPage.items[0]?.activityId, firstPage.items[0]?.activityId);
  });
});

function operationalOntologyService(): PlatformOntologyService {
  return { registry: () => operationalOntologyRegistry() };
}

function operationalOntologyRegistry(): OntologyRegistryResponse {
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-07-20T00:00:00.000Z",
    version: "maritime-v1",
    summary: {
      nodeTypes: 1,
      linkTypes: 0,
      dataSources: 0,
      queryPatterns: 0,
      implementedLinks: 0,
      sampleNodes: 0
    },
    objectTypes: [{
      id: "Vessel",
      label: "Vessel",
      description: "Project vessel",
      category: "asset",
      primaryKey: "id",
      displayField: "name",
      dataSources: [],
      properties: [
        { id: "id", label: "ID", type: "string", required: true },
        { id: "name", label: "Name", type: "string" }
      ],
      tools: [],
      projectId: "project-one"
    }],
    links: [],
    dataSources: [],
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
      approvalRequiredForChanges: true,
      notes: []
    },
    gaps: [],
    nextActions: []
  };
}

function operationalObjectService(
  scopes: Array<{ projectId?: string; resourceId?: string; resourceType?: string }>
): PlatformObjectService {
  return {
    getSavedObjectSet: async (_objectSetId: string, access?: PlatformObjectSetAccessRequest) => {
      scopes.push({
        projectId: access?.projectId,
        resourceId: access?.resourceId,
        resourceType: access?.resourceType
      });
      return {
        ok: true,
        kind: "saved_object_set",
        generatedAt: "2026-07-20T00:00:00.000Z",
        objectSet: {
          objectSetId: "set-vessels",
          sourceObjectSetId: "set-vessels",
          name: "Vessels",
          projectId: "project-one",
          query: { objectTypeId: "Vessel", projectId: "project-one" },
          objectTypeId: "Vessel",
          total: 0,
          objectIds: [],
          membershipVersion: "set-v1",
          savedAt: "2026-07-20T00:00:00.000Z",
          updatedAt: "2026-07-20T00:00:00.000Z"
        },
        records: [],
        access: {
          ok: true,
          mode: "read",
          checkedAt: "2026-07-20T00:00:00.000Z"
        }
      };
    }
  } as unknown as PlatformObjectService;
}

function operationalActionService(): PlatformActionService {
  const registry = operationalActionRegistry();
  return {
    registryForScope: () => registry
  } as unknown as PlatformActionService;
}

function historicalActionDraft(
  publishedAt: string,
  publishedVersion: "v1" | "v2",
  riskLevel: "low" | "high"
): FoundryConfigDraftRecord {
  return {
    draftId: "review-vessel-action",
    kind: "action_type",
    title: `Review vessel ${publishedVersion}`,
    status: "published",
    createdAt: "2026-07-20T00:00:00.000Z",
    updatedAt: publishedAt,
    createdBy: "publisher",
    publishedAt,
    publishedBy: "publisher",
    publishedVersion,
    projectId: "project-one",
    payload: {
      id: "review_vessel",
      version: publishedVersion,
      title: `Review vessel ${publishedVersion}`,
      description: `Retained ${publishedVersion} definition`,
      operation: "review_vessel",
      objectTypes: ["Vessel"],
      ontology: {
        primaryObjectType: "Vessel",
        affectedObjectTypes: ["Vessel"],
        effectObjectTypes: []
      },
      riskLevel,
      executionMode: "proposal_only",
      approvalRequired: true,
      parameters: [{ id: "reason", label: "Reason", type: "string", required: true }],
      validationRules: [{
        id: `readiness-${publishedVersion}`,
        phase: "proposal",
        severity: riskLevel,
        expression: "target.readiness == 'ready'",
        message: "Vessel readiness must be ready"
      }],
      effects: [],
      requiredToolboxes: [],
      executor: { name: "proposal", supported: false, notes: [] },
      guardrails: [`retained-${publishedVersion}`]
    },
    notes: []
  };
}

function operationalActionRegistry(): ActionTypeRegistryResponse {
  const action: ActionTypeDefinition = {
    id: "review_vessel",
    version: "action-v1",
    title: "Review vessel",
    description: "Review vessel",
    projectId: "project-one",
    operation: "review_vessel",
    objectTypes: ["Vessel"],
    ontology: {
      primaryObjectType: "Vessel",
      affectedObjectTypes: ["Vessel"],
      effectObjectTypes: []
    },
    riskLevel: "low",
    executionMode: "proposal_only",
    approvalRequired: true,
    realWriteEnvironmentFlag: "REAL_WRITE_ENABLED",
    parameters: [{
      id: "vessel",
      label: "Vessel",
      type: "object_ref",
      objectType: "Vessel",
      required: true
    }],
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    executor: { name: "proposal", supported: false, notes: [] },
    guardrails: []
  };
  return {
    ok: true,
    kind: "action_type_registry",
    generatedAt: "2026-07-20T00:00:00.000Z",
    version: "actions-v1",
    summary: {
      actionTypes: 1,
      executorV0Supported: 0,
      blocked: 0,
      approvalRequired: 1,
      roleProtected: 0,
      markingProtected: 0
    },
    actionTypes: [action],
    configuration: {
      configured: true,
      root: "test",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] }
    },
    governance: {
      configurable: true,
      versionedDefinitions: true,
      approvalRequiredForChanges: true,
      roleBasedAuthorization: true,
      markingBasedAuthorization: true,
      notes: []
    },
    gaps: [],
    nextActions: []
  };
}

function operationalToolService(): PlatformToolService {
  return {
    describe: (toolName: string) => toolName === "vessel.lookup"
      ? {
          name: toolName,
          description: "Vessel lookup",
          permission: "read",
          category: "search",
          toolboxId: "operations"
        }
      : null
  } as unknown as PlatformToolService;
}

function operationalProposal(overrides: Partial<WriteProposalRecord> = {}): WriteProposalRecord {
  return {
    proposalId: "proposal-one",
    projectId: "project-one",
    requestedBy: "operator",
    createdAt: "2026-07-20T01:00:00.000Z",
    status: "draft",
    mode: "write_proposed",
    riskLevel: "low",
    title: "Review vessel",
    question: "Should this vessel be reviewed?",
    operation: "unknown",
    actionTypeId: "review_vessel",
    actionTypeVersion: "action-v1",
    target: "vessel-one",
    rationale: "Operational review",
    evidencePreview: [],
    actions: [],
    approvalRequired: true,
    blockedReason: "Approval required",
    ...overrides
  };
}

function workbenchVersionRecord(options: {
  version: number;
  draftVersion: number;
  updatedAt: string;
  publishedAt: string;
  bindingId: string;
  actionId?: string;
}): PlatformApplicationWorkbenchRecord {
  const bindings = [
    { kind: "saved_object_set" as const, id: options.bindingId, required: true, operationalRole: "event" as const },
    ...(options.actionId
      ? [{ kind: "action_type" as const, id: options.actionId, required: true, operationalRole: "decision" as const }]
      : [])
  ];
  return {
    applicationId: "history-app",
    title: `Historical app v${options.version}`,
    description: "Immutable Workbench publication snapshot.",
    projectId: "project-one",
    status: "published",
    icon: "applications",
    template: "operations",
    routePath: "/foundry/?section=gotham",
    previewUrl: "/foundry/?section=applications&app=history-app&mode=preview",
    createdAt: "2026-07-20T00:00:00.000Z",
    createdBy: "author",
    updatedAt: options.updatedAt,
    updatedBy: "publisher",
    draftVersion: options.draftVersion,
    version: options.version,
    publishedAt: options.publishedAt,
    publishedBy: "publisher",
    references: {
      ontologyObjectTypes: [],
      savedObjectSets: [options.bindingId],
      actionTypes: options.actionId ? [options.actionId] : [],
      tools: []
    },
    bindings
  };
}

function workshopVersionedRecord(): WorkshopPublishedAppRecord {
  const payload = (savedObjectSetId: string, actionId: string) => normalizeWorkshopDraftPayload({
    schemaVersion: 1 as const,
    id: `historical-${savedObjectSetId}`,
    name: "Historical Workshop application",
    description: "Historical Workshop application.",
    variables: [{
      id: `events-${savedObjectSetId}`,
      name: "Events",
      type: { kind: "object_set", objectTypeIds: ["Vessel"] },
      definition: { kind: "ontology_object_set", objectTypeIds: ["Vessel"], savedObjectSetId },
      settings: { operationalRole: "event" as const }
    }],
    widgets: [{
      id: `decision-${actionId}`,
      kind: "actionForm" as const,
      name: "Decision",
      inputs: {},
      outputs: {},
      configuration: { actionTypeId: actionId }
    }],
    layout: {
      pages: [{
        id: "main",
        title: "Main",
        root: {
          id: "main:root",
          kind: "container",
          direction: "columns",
          children: [{ id: `decision-${actionId}:slot`, kind: "widget", widgetId: `decision-${actionId}` }]
        }
      }],
      overlays: []
    },
    events: [],
    settings: {
      defaultPageId: "main",
      routing: { enabled: true, preservePage: true },
      stateSaving: { enabled: false, preservePage: true },
      theme: "system"
    }
  });
  const v1Payload = payload("set-workshop-v1", "action-workshop-v1");
  const v2Payload = payload("set-workshop-v2", "action-workshop-v2");
  return {
    draftId: "workshop-app",
    appId: "workshop-app",
    projectId: "project-one",
    resourceId: "workshop-one",
    resourceType: "runtime-workshop",
    projectBinding: { projectId: "project-one", resourceId: "workshop-one", resourceType: "runtime-workshop" },
    title: "Workshop v2",
    purpose: "Historical Workshop application.",
    payload: v2Payload,
    publishedAt: "2026-07-20T02:00:00.000Z",
    publishedBy: "publisher-two",
    draftVersion: 2,
    version: 2,
    notes: "v2",
    sharePolicy: {
      mode: "explicit_members",
      inheritedProjectAccess: false,
      members: [{ principalId: "future-user", role: "viewer" }],
      updatedAt: "2026-07-20T02:15:00.000Z",
      updatedBy: "future-admin"
    },
    auditTrail: [{ eventId: "publish-v1", eventType: "published", at: "2026-07-20T01:00:00.000Z", actor: "publisher-one", version: 1 }, {
      eventId: "publish-v2", eventType: "published", at: "2026-07-20T02:00:00.000Z", actor: "publisher-two", version: 2
    }],
    versionHistory: [{
      version: 1,
      draftVersion: 1,
      title: "Workshop v1",
      purpose: "Historical Workshop application.",
      payload: v1Payload,
      publishedAt: "2026-07-20T01:00:00.000Z",
      publishedBy: "publisher-one",
      notes: "v1"
    }, {
      version: 2,
      draftVersion: 2,
      title: "Workshop v2",
      purpose: "Historical Workshop application.",
      payload: v2Payload,
      publishedAt: "2026-07-20T02:00:00.000Z",
      publishedBy: "publisher-two",
      notes: "v2"
    }]
  };
}
