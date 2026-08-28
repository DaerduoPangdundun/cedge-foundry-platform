import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import JSZip from "jszip";
import type { ActionTypeRegistryResponse } from "#shared/actions";
import type { DeveloperApplicationBindingRecord } from "#shared/developer-applications";
import type { LogicRegistryResponse } from "#shared/logic";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type { PlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformSecretStore } from "../secrets/platform_secret_store.js";
import type { PlatformProjectResourcePersistence } from "../projects/platform_project_resource_persistence.js";
import {
  DeveloperApplicationError,
  createDeveloperApplicationService,
} from "./developer_application_service.js";
import {
  createMemoryDeveloperApplicationPersistence,
  type DeveloperApplicationPersistence,
} from "./developer_application_persistence.js";

const ACCESS = {
  actor: "developer-1",
  actorMarkingIds: ["INTERNAL"],
  organizationId: "organization-1",
  spaceId: "space-1",
};

describe("Developer Application OSDK control plane", () => {
  it("preserves combined client and backend applications and enforces the 1000-resource ceiling", async () => {
    const service = createFixtureService(memoryBlobStore());
    const created = await service.create(
      {
        projectId: "project-coffee",
        displayName: "Combined application",
        icon: "globe-network",
        iconColor: "#16b99a",
        applicationType: "client_and_backend",
      },
      ACCESS,
    );
    assert.equal(created.applicationType, "client_and_backend");
    assert.equal(created.authorizationProfile.mode, "service_principal");
    assert.deepEqual(created.authorizationProfile.modes, [
      "user_delegated",
      "service_principal",
    ]);
    assert.equal(created.icon, "globe-network");
    assert.equal(created.iconColor, "#16b99a");
    const publicClient = await service.createAuthorizationClient(
      created.applicationId,
      {
        displayName: "Combined public client",
        authorizationMode: "user_delegated",
      },
      ACCESS,
    );
    const confidentialClient = await service.createAuthorizationClient(
      created.applicationId,
      {
        displayName: "Combined confidential client",
        authorizationMode: "service_principal",
        principalId: ACCESS.actor,
      },
      ACCESS,
    );
    assert.equal(publicClient.client.clientType, "public");
    assert.equal(confidentialClient.client.clientType, "confidential");
    assert.ok(confidentialClient.clientSecret);
    await assert.rejects(
      () =>
        service.update(
          created.applicationId,
          {
            expectedRevision: created.revision,
            hosting: { subdomain: "combined-app" },
          },
          ACCESS,
        ),
      (error: unknown) =>
        error instanceof DeveloperApplicationError &&
        error.details.code === "HOSTING_CLIENT_APPLICATION_REQUIRED",
    );

    await assert.rejects(
      () =>
        service.replaceResources(
          created.applicationId,
          {
            expectedRevision: created.revision,
            resources: {
              objectTypeIds: Array.from(
                { length: 1_001 },
                (_, index) => `object-${index}`,
              ),
            },
          },
          ACCESS,
        ),
      (error: unknown) =>
        error instanceof DeveloperApplicationError &&
        error.status === 400 &&
        error.details.code === "RESOURCE_SELECTION_LIMIT_EXCEEDED" &&
        error.details.limit === 1_000,
    );
  });

  it("persists standalone OAuth clients as unrestricted legacy records", async () => {
    const service = createFixtureService(memoryBlobStore());
    const created = await service.create(
      {
        projectId: "project-coffee",
        displayName: "Legacy dashboard client",
        applicationType: "client",
        legacyOauthClient: true,
        authorizationProfile: {
          mode: "user_delegated",
          restrictionMode: "restricted",
          redirectUris: ["https://dashboard.example.com/auth/callback"],
          corsOrigins: ["https://dashboard.example.com"],
        },
      },
      ACCESS,
    );

    assert.equal(created.legacyOauthClient, true);
    assert.equal(created.authorizationProfile.restrictionMode, "unrestricted");
    const credential = await service.createAuthorizationClient(
      created.applicationId,
      {
        displayName: "Legacy dashboard public client",
        redirectUris: created.authorizationProfile.redirectUris,
        corsOrigins: created.authorizationProfile.corsOrigins,
      },
      ACCESS,
    );
    assert.equal(credential.client.clientType, "public");
    assert.equal(credential.client.authorizationMode, "user_delegated");
    assert.equal(credential.clientSecret, undefined);
  });

  it("validates explicit dependencies and generates a durable deterministic SDK artifact", async () => {
    const blobStore = memoryBlobStore();
    const service = createFixtureService(blobStore);
    const created = await service.create(
      {
        projectId: "project-coffee",
        displayName: "Coffee Operating Picture",
        applicationType: "client",
      },
      ACCESS,
    );

    const incomplete = await service.replaceResources(
      created.applicationId,
      {
        expectedRevision: created.revision,
        resources: {
          objectTypeIds: ["delivery-log"],
          actionTypeIds: ["confirm-delivery"],
          logicFunctionIds: ["recalculate-supplier-health"],
          platformOperations: ["objects.query"],
        },
      },
      ACCESS,
    );
    const invalid = await service.validate(created.applicationId, ACCESS);
    assert.equal(invalid.ok, false);
    assert.equal(
      invalid.issues.some((issue) => issue.dependencyId === "objects.read"),
      true,
    );
    assert.equal(
      invalid.issues.some((issue) => issue.dependencyId === "actions.propose"),
      true,
    );
    assert.equal(
      invalid.issues.some((issue) => issue.dependencyId === "logic.run"),
      true,
    );

    const selected = await service.replaceResources(
      created.applicationId,
      {
        expectedRevision: incomplete.revision,
        resources: {
          objectTypeIds: ["delivery-log"],
          actionTypeIds: ["confirm-delivery"],
          logicFunctionIds: ["recalculate-supplier-health"],
          platformOperations: [
            "objects.query",
            "objects.read",
            "actions.validate",
            "actions.propose",
            "logic.run",
          ],
        },
      },
      ACCESS,
    );
    const valid = await service.validate(created.applicationId, ACCESS);
    assert.equal(valid.ok, true);

    const generation = await service.generate(
      created.applicationId,
      {
        semver: "0.1.0",
        expectedApplicationRevision: selected.revision,
        idempotencyKey: "coffee-sdk-generation-0001",
      },
      ACCESS,
    );
    assert.equal(generation.status, "succeeded");
    assert.equal(
      generation.version?.resourceManifest.objectTypes[0]?.id,
      "delivery-log",
    );
    assert.equal(
      generation.version?.resourceManifest.actionTypes[0]?.id,
      "confirm-delivery",
    );
    assert.equal(
      generation.version?.resourceManifest.logicFunctions[0]?.id,
      "recalculate-supplier-health",
    );
    assert.match(generation.version?.artifact.sha256 ?? "", /^[a-f0-9]{64}$/);

    const artifact = await service.readArtifact(
      created.applicationId,
      "0.1.0",
      ACCESS,
    );
    assert.equal(artifact.content[0], 0x1f);
    assert.equal(artifact.content[1], 0x8b);
    assert.equal(artifact.content.length, generation.version?.artifact.bytes);
    const pythonArtifact = await service.readArtifact(
      created.applicationId,
      "0.1.0",
      ACCESS,
      "python",
    );
    assert.equal(pythonArtifact.artifact.mimeType, "application/zip");
    assert.equal(pythonArtifact.content.readUInt32LE(0), 0x04034b50);
    const javaArtifact = await service.readArtifact(
      created.applicationId,
      "0.1.0",
      ACCESS,
      "java",
    );
    assert.equal(javaArtifact.artifact.mimeType, "application/zip");
    assert.equal(javaArtifact.content.readUInt32LE(0), 0x04034b50);
    assert.deepEqual(
      generation.version?.artifacts?.map((entry) => entry.language),
      ["typescript", "python", "java"],
    );
    const generatedBlobRef = generation.version?.artifact.blobRef;
    assert.ok(generatedBlobRef);
    const generatedBlob = blobStoreState(blobStore).blobs.get(generatedBlobRef);
    assert.ok(generatedBlob);
    blobStoreState(blobStore).blobs.set(
      generatedBlobRef,
      Buffer.concat([
        generatedBlob,
        Buffer.from("unexpected trailing content"),
      ]),
    );
    await assert.rejects(
      () => service.readArtifact(created.applicationId, "0.1.0", ACCESS),
      (error: unknown) =>
        error instanceof DeveloperApplicationError &&
        error.status === 500 &&
        error.details.code === "ARTIFACT_INTEGRITY_FAILED",
    );

    const replay = await service.generate(
      created.applicationId,
      {
        semver: "0.1.0",
        expectedApplicationRevision: selected.revision,
        idempotencyKey: "coffee-sdk-generation-0001",
      },
      ACCESS,
    );
    assert.equal(replay.generationId, generation.generationId);
    assert.equal(blobStoreState(blobStore).writes, 3);
    assert.deepEqual(
      (await service.listVersions(created.applicationId, 10, ACCESS)).map(
        (version) => version.semver,
      ),
      ["0.1.0"],
    );
    const registry = await service.listRegistryPackages("project-coffee", 10, {
      ...ACCESS,
      projectId: "project-coffee",
    });
    assert.equal(registry.length, 1);
    assert.equal(registry[0]?.latestVersion, "0.1.0");
    assert.equal(
      registry[0]?.versions[0]?.integrity.startsWith("sha256-"),
      true,
    );
    assert.match(
      registry[0]?.versions[0]?.artifactPath ?? "",
      /^\/api\/osdk-registry\/packages\//,
    );
    assert.deepEqual(
      registry[0]?.versions[0]?.artifacts?.map((entry) => entry.language),
      ["typescript", "python", "java"],
    );

    const wrongProject = { ...ACCESS, projectId: "project-other" };
    assert.equal(await service.get(created.applicationId, wrongProject), null);
    assert.equal(
      await service.getGeneration(generation.generationId, wrongProject),
      null,
    );
    await assert.rejects(
      () => service.readArtifact(created.applicationId, "0.1.0", wrongProject),
      (error: unknown) =>
        error instanceof DeveloperApplicationError &&
        error.status === 404 &&
        error.details.code === "APPLICATION_NOT_FOUND",
    );
  });

  it("does not delete content-addressed artifacts when generation fails", async () => {
    const backing = memoryBlobStore();
    const deletedBlobRefs: string[] = [];
    let writes = 0;
    const blobStore: PlatformBlobStore = {
      ...backing,
      write: async (input) => {
        writes += 1;
        if (writes === 2)
          throw new Error("python artifact storage unavailable");
        return backing.write(input);
      },
      delete: async (blobRef) => {
        deletedBlobRefs.push(blobRef);
        return backing.delete(blobRef);
      },
    };
    const service = createFixtureService(blobStore);
    const created = await service.create(
      { projectId: "project-coffee", displayName: "Coffee" },
      ACCESS,
    );
    const selected = await service.replaceResources(
      created.applicationId,
      {
        expectedRevision: created.revision,
        resources: {
          objectTypeIds: ["delivery-log"],
          platformOperations: ["objects.query", "objects.read"],
        },
      },
      ACCESS,
    );

    await assert.rejects(
      service.generate(
        created.applicationId,
        {
          semver: "0.1.0",
          expectedApplicationRevision: selected.revision,
          idempotencyKey: "coffee-sdk-generation-storage-failure",
        },
        ACCESS,
      ),
      (error: unknown) =>
        error instanceof DeveloperApplicationError &&
        error.details.code === "GENERATION_FAILED",
    );

    assert.deepEqual(deletedBlobRefs, []);
  });

  it("keeps every SDK version in the registry package beyond the first resource page", async () => {
    const store = createMemoryDeveloperApplicationPersistence();
    const service = createFixtureService(memoryBlobStore(), { store });
    const created = await service.create(
      { projectId: "project-coffee", displayName: "Coffee" },
      ACCESS,
    );
    const selected = await service.replaceResources(
      created.applicationId,
      {
        expectedRevision: created.revision,
        resources: {
          objectTypeIds: ["delivery-log"],
          platformOperations: ["objects.query", "objects.read"],
        },
      },
      ACCESS,
    );
    await service.generate(
      created.applicationId,
      {
        semver: "0.1.0",
        expectedApplicationRevision: selected.revision,
        idempotencyKey: "coffee-sdk-generation-registry-pagination",
      },
      ACCESS,
    );
    const base = (
      await store.listVersions("default", created.applicationId, 1, ACCESS)
    )[0]!;
    for (let index = 1; index <= 501; index += 1) {
      const semver = `0.1.${index}`;
      await store.saveVersion(
        "default",
        {
          ...base,
          versionId: `osdk-version-${index}`,
          semver,
          packageName: `@foundry-apps/${created.slug}`,
          createdAt: new Date(
            Date.parse(base.createdAt) + index * 1_000,
          ).toISOString(),
        },
        { ...ACCESS, createOnly: true },
      );
    }

    const registryPackage = await service.getRegistryPackage(
      created.applicationId,
      ACCESS,
    );

    assert.equal(registryPackage?.versions.length, 502);
    assert.equal(
      registryPackage?.versions.some((version) => version.semver === "0.1.0"),
      true,
    );
    assert.equal(
      registryPackage?.versions.some((version) => version.semver === "0.1.501"),
      true,
    );
  });

  it("does not expose a partial SDK version when the success commit fails", async () => {
    const backingStore = createMemoryDeveloperApplicationPersistence();
    const store: DeveloperApplicationPersistence = {
      ...backingStore,
      commitGenerationSuccess: async () => {
        throw new Error("injected generation success commit failure");
      },
    };
    const service = createFixtureService(memoryBlobStore(), { store });
    const created = await service.create(
      { projectId: "project-coffee", displayName: "Coffee" },
      ACCESS,
    );
    const selected = await service.replaceResources(
      created.applicationId,
      {
        expectedRevision: created.revision,
        resources: {
          objectTypeIds: ["delivery-log"],
          platformOperations: ["objects.query", "objects.read"],
        },
      },
      ACCESS,
    );

    await assert.rejects(
      service.generate(
        created.applicationId,
        {
          semver: "0.1.0",
          expectedApplicationRevision: selected.revision,
          idempotencyKey: "coffee-sdk-generation-atomic-failure",
        },
        ACCESS,
      ),
      (error: unknown) =>
        error instanceof DeveloperApplicationError &&
        error.details.code === "GENERATION_FAILED",
    );

    assert.deepEqual(
      await service.listVersions(created.applicationId, 10, ACCESS),
      [],
    );
    assert.equal(
      (await service.get(created.applicationId, ACCESS))?.latestReadySdkVersion,
      undefined,
    );
    const replay = await service.generate(
      created.applicationId,
      {
        semver: "0.1.0",
        expectedApplicationRevision: selected.revision,
        idempotencyKey: "coffee-sdk-generation-atomic-failure",
      },
      ACCESS,
    );
    assert.equal(replay.status, "failed");
  });

  it("rolls back a generated SDK version when its success audit cannot commit", async () => {
    const store = createMemoryDeveloperApplicationPersistence({
      appendAudit: async (event) => {
        if (event.eventType === "osdk.generation.succeeded")
          throw new Error("audit sink unavailable");
      },
    });
    const service = createFixtureService(memoryBlobStore(), { store });
    const created = await service.create(
      { projectId: "project-coffee", displayName: "Coffee" },
      ACCESS,
    );
    const selected = await service.replaceResources(
      created.applicationId,
      {
        expectedRevision: created.revision,
        resources: {
          objectTypeIds: ["delivery-log"],
          platformOperations: ["objects.query", "objects.read"],
        },
      },
      ACCESS,
    );

    await assert.rejects(
      () =>
        service.generate(
          created.applicationId,
          {
            semver: "0.1.0",
            expectedApplicationRevision: selected.revision,
            idempotencyKey: "coffee-sdk-generation-audit-failure",
          },
          ACCESS,
        ),
      (error: unknown) =>
        error instanceof DeveloperApplicationError &&
        error.details.code === "GENERATION_FAILED",
    );

    assert.equal(
      (await service.get(created.applicationId, ACCESS))?.latestReadySdkVersion,
      undefined,
    );
    assert.deepEqual(
      await service.listVersions(created.applicationId, 10, ACCESS),
      [],
    );
    const replay = await service.generate(
      created.applicationId,
      {
        semver: "0.1.0",
        expectedApplicationRevision: selected.revision,
        idempotencyKey: "coffee-sdk-generation-audit-failure",
      },
      ACCESS,
    );
    assert.equal(replay.status, "failed");
  });

  it("rolls back application lifecycle mutations when their audit cannot commit", async () => {
    let auditAvailable = false;
    const store = createMemoryDeveloperApplicationPersistence({
      appendAudit: async () => {
        if (!auditAvailable) throw new Error("audit sink unavailable");
      },
    });
    const service = createFixtureService(memoryBlobStore(), { store });

    await assert.rejects(
      () =>
        service.create(
          { projectId: "project-coffee", displayName: "Uncommitted" },
          ACCESS,
        ),
      /audit sink unavailable/,
    );
    assert.deepEqual(await service.list("project-coffee", 10, ACCESS), []);

    auditAvailable = true;
    const created = await service.create(
      { projectId: "project-coffee", displayName: "Coffee" },
      ACCESS,
    );
    auditAvailable = false;
    await assert.rejects(
      () =>
        service.update(
          created.applicationId,
          {
            expectedRevision: created.revision,
            description: "Must not commit",
          },
          ACCESS,
        ),
      /audit sink unavailable/,
    );
    assert.equal(
      (await service.get(created.applicationId, ACCESS))?.description,
      "",
    );

    await assert.rejects(
      () =>
        service.replaceResources(
          created.applicationId,
          {
            expectedRevision: created.revision,
            resources: {
              objectTypeIds: ["delivery-log"],
              platformOperations: ["objects.query", "objects.read"],
            },
          },
          ACCESS,
        ),
      /audit sink unavailable/,
    );
    assert.deepEqual(
      (await service.get(created.applicationId, ACCESS))?.resourceSelection
        .objectTypeIds,
      [],
    );

    await assert.rejects(
      () =>
        service.archive(
          created.applicationId,
          { expectedRevision: created.revision },
          ACCESS,
        ),
      /audit sink unavailable/,
    );
    assert.equal(
      (await service.get(created.applicationId, ACCESS))?.status,
      "draft",
    );
  });

  it("rolls back authorization-client lifecycle mutations when their audit cannot commit", async () => {
    let auditAvailable = true;
    const store = createMemoryDeveloperApplicationPersistence({
      appendAudit: async () => {
        if (!auditAvailable) throw new Error("audit sink unavailable");
      },
    });
    const service = createFixtureService(memoryBlobStore(), { store });
    const application = await service.create(
      { projectId: "project-coffee", displayName: "Coffee" },
      ACCESS,
    );

    auditAvailable = false;
    await assert.rejects(
      () =>
        service.createAuthorizationClient(
          application.applicationId,
          { displayName: "Uncommitted client" },
          ACCESS,
        ),
      /audit sink unavailable/,
    );
    assert.deepEqual(
      await service.listAuthorizationClients(
        application.applicationId,
        10,
        ACCESS,
      ),
      [],
    );

    auditAvailable = true;
    const credential = await service.createAuthorizationClient(
      application.applicationId,
      { displayName: "Browser client" },
      ACCESS,
    );
    auditAvailable = false;
    await assert.rejects(
      () =>
        service.revokeAuthorizationClient(
          application.applicationId,
          credential.client.clientId,
          ACCESS,
        ),
      /audit sink unavailable/,
    );
    const clients = await service.listAuthorizationClients(
      application.applicationId,
      10,
      ACCESS,
    );
    assert.equal(clients[0]?.status, "active");
    assert.equal(
      clients[0]?.credentialVersion,
      credential.client.credentialVersion,
    );
  });

  it("rolls back compatibility and version lifecycle state when audit persistence fails", async () => {
    let rejectedEventType: string | undefined;
    const store = createMemoryDeveloperApplicationPersistence({
      appendAudit: async (event) => {
        if (event.eventType === rejectedEventType)
          throw new Error("audit sink unavailable");
      },
    });
    const service = createFixtureService(memoryBlobStore(), { store });
    const created = await service.create(
      { projectId: "project-coffee", displayName: "Coffee" },
      ACCESS,
    );
    const selected = await service.replaceResources(
      created.applicationId,
      {
        expectedRevision: created.revision,
        resources: {
          objectTypeIds: ["delivery-log"],
          platformOperations: ["objects.query", "objects.read"],
        },
      },
      ACCESS,
    );
    await service.generate(
      created.applicationId,
      {
        semver: "0.1.0",
        expectedApplicationRevision: selected.revision,
        idempotencyKey: "coffee-sdk-lifecycle-audit-failure",
      },
      ACCESS,
    );

    rejectedEventType = "osdk.compatibility-audited";
    await assert.rejects(
      () => service.auditCompatibility(created.applicationId, "0.1.0", ACCESS),
      /audit sink unavailable/,
    );
    assert.deepEqual(
      await service.listCompatibilityAudits(
        created.applicationId,
        "0.1.0",
        10,
        ACCESS,
      ),
      [],
    );

    rejectedEventType = "osdk.version.deprecated";
    await assert.rejects(
      () =>
        service.updateVersionStatus(
          created.applicationId,
          "0.1.0",
          "deprecated",
          ACCESS,
        ),
      /audit sink unavailable/,
    );
    assert.equal(
      (await service.getVersion(created.applicationId, "0.1.0", ACCESS))
        ?.status,
      "ready",
    );
  });

  it("rolls back application binding lifecycle state when audit persistence fails", async () => {
    let auditAvailable = true;
    const store = createMemoryDeveloperApplicationPersistence({
      appendAudit: async () => {
        if (!auditAvailable) throw new Error("audit sink unavailable");
      },
    });
    const service = createFixtureService(memoryBlobStore(), {
      store,
      projectResources: projectResourcePersistence(),
    });
    const application = await service.create(
      { projectId: "project-coffee", displayName: "Coffee" },
      ACCESS,
    );
    const request = {
      kind: "code_repository" as const,
      targetResourceId: "coffee-repository",
    };

    auditAvailable = false;
    await assert.rejects(
      () => service.createBinding(application.applicationId, request, ACCESS),
      /audit sink unavailable/,
    );
    assert.deepEqual(
      await service.listBindings(application.applicationId, 10, ACCESS),
      [],
    );

    auditAvailable = true;
    const binding = await service.createBinding(
      application.applicationId,
      request,
      ACCESS,
    );
    auditAvailable = false;
    await assert.rejects(
      () =>
        service.removeBinding(
          application.applicationId,
          binding.bindingId,
          ACCESS,
        ),
      /audit sink unavailable/,
    );
    assert.equal(
      (await service.listBindings(application.applicationId, 10, ACCESS))[0]
        ?.status,
      "active",
    );
  });

  it("rejects a duplicate slug even when the matching application is older than the list page", async () => {
    const service = createFixtureService(memoryBlobStore());
    await service.create(
      { projectId: "project-coffee", displayName: "Reserved Slug" },
      ACCESS,
    );
    for (let index = 0; index < 501; index += 1) {
      await service.create(
        {
          projectId: "project-coffee",
          displayName: `Newer Application ${index}`,
        },
        ACCESS,
      );
    }

    await assert.rejects(
      service.create(
        { projectId: "project-coffee", displayName: "Reserved Slug" },
        ACCESS,
      ),
      (error: unknown) =>
        error instanceof DeveloperApplicationError &&
        error.status === 409 &&
        error.details.code === "APPLICATION_SLUG_CONFLICT",
    );
  });

  it("serializes concurrent creates for the same project slug", async () => {
    const store = createMemoryDeveloperApplicationPersistence();
    let lockTail = Promise.resolve();
    const persistence = {
      developerApplications: store,
      appendEvent: async () => undefined,
      withAdvisoryLock: async <T>(
        _key: string,
        task: () => Promise<T>,
      ): Promise<T> => {
        const previous = lockTail;
        let release!: () => void;
        lockTail = new Promise<void>((resolve) => {
          release = resolve;
        });
        await previous;
        try {
          return await task();
        } finally {
          release();
        }
      },
    } as unknown as PlatformPersistenceService;
    const service = createFixtureService(memoryBlobStore(), {
      persistence,
      store,
    });

    const results = await Promise.allSettled([
      service.create(
        { projectId: "project-coffee", displayName: "Concurrent App" },
        ACCESS,
      ),
      service.create(
        { projectId: "project-coffee", displayName: "Concurrent App" },
        ACCESS,
      ),
    ]);

    assert.equal(
      results.filter((result) => result.status === "fulfilled").length,
      1,
    );
    const rejected = results.find(
      (result): result is PromiseRejectedResult => result.status === "rejected",
    );
    assert.equal(rejected?.reason instanceof DeveloperApplicationError, true);
    assert.equal(
      (rejected?.reason as DeveloperApplicationError).details.code,
      "APPLICATION_SLUG_CONFLICT",
    );
    assert.equal((await service.list("project-coffee", 10, ACCESS)).length, 1);
  });

  it("enforces optimistic revisions, immutable versions, and semantic compatibility", async () => {
    const service = createFixtureService(memoryBlobStore());
    const created = await service.create(
      { projectId: "project-coffee", displayName: "Coffee" },
      ACCESS,
    );
    const selected = await service.replaceResources(
      created.applicationId,
      {
        expectedRevision: created.revision,
        resources: {
          objectTypeIds: ["delivery-log"],
          actionTypeIds: ["confirm-delivery"],
          logicFunctionIds: ["recalculate-supplier-health"],
          platformOperations: [
            "objects.query",
            "objects.read",
            "actions.validate",
            "actions.propose",
            "logic.run",
          ],
        },
      },
      ACCESS,
    );
    await assert.rejects(
      () =>
        service.replaceResources(
          created.applicationId,
          { expectedRevision: created.revision, resources: {} },
          ACCESS,
        ),
      (error: unknown) =>
        error instanceof DeveloperApplicationError && error.status === 409,
    );
    await service.generate(
      created.applicationId,
      {
        semver: "0.1.0",
        expectedApplicationRevision: selected.revision,
        idempotencyKey: "coffee-sdk-generation-0002",
      },
      ACCESS,
    );
    const active = await service.get(created.applicationId, ACCESS);
    assert.ok(active);
    const reduced = await service.replaceResources(
      created.applicationId,
      {
        expectedRevision: active.revision,
        resources: {
          objectTypeIds: ["delivery-log"],
          platformOperations: ["objects.query", "objects.read"],
        },
      },
      ACCESS,
    );
    await assert.rejects(
      () =>
        service.generate(
          created.applicationId,
          {
            semver: "0.2.0",
            expectedApplicationRevision: reduced.revision,
            idempotencyKey: "coffee-sdk-generation-0003",
          },
          ACCESS,
        ),
      (error: unknown) =>
        error instanceof DeveloperApplicationError &&
        error.status === 409 &&
        error.details.code === "SDK_VERSION_BUMP_REQUIRED",
    );
    const failed = await service.getGeneration(
      (await findFailedGeneration(service, created.applicationId)).generationId,
      ACCESS,
    );
    assert.equal(failed?.status, "failed");

    const major = await service.generate(
      created.applicationId,
      {
        semver: "1.0.0",
        expectedApplicationRevision: reduced.revision,
        idempotencyKey: "coffee-sdk-generation-0004",
      },
      ACCESS,
    );
    assert.equal(major.version?.compatibility.requiredBump, "major");
    assert.equal(
      major.version?.compatibility.changes.some(
        (change) => change.kind === "removed",
      ),
      true,
    );
    const deprecated = await service.updateVersionStatus(
      created.applicationId,
      "1.0.0",
      "deprecated",
      ACCESS,
    );
    assert.equal(deprecated.status, "deprecated");
    const revoked = await service.updateVersionStatus(
      created.applicationId,
      "1.0.0",
      "revoked",
      ACCESS,
    );
    assert.equal(revoked.status, "revoked");
  });

  it("persists live compatibility audits and detects governed registry drift", async () => {
    let ontology = ontologyRegistry();
    const service = createFixtureService(memoryBlobStore(), {
      ontology: () => ontology,
    });
    const created = await service.create(
      { projectId: "project-coffee", displayName: "Coffee" },
      ACCESS,
    );
    const selected = await service.replaceResources(
      created.applicationId,
      {
        expectedRevision: created.revision,
        resources: {
          objectTypeIds: ["delivery-log"],
          platformOperations: ["objects.query", "objects.read"],
        },
      },
      ACCESS,
    );
    await service.generate(
      created.applicationId,
      {
        semver: "0.1.0",
        expectedApplicationRevision: selected.revision,
        idempotencyKey: "coffee-compatibility-audit",
      },
      ACCESS,
    );
    const compatible = await service.auditCompatibility(
      created.applicationId,
      "0.1.0",
      ACCESS,
    );
    assert.equal(compatible.status, "compatible");

    ontology = {
      ...ontology,
      version: "ontology-v2",
      objectTypes: [],
    };
    const incompatible = await service.auditCompatibility(
      created.applicationId,
      "0.1.0",
      ACCESS,
    );
    assert.equal(incompatible.status, "incompatible");
    assert.equal(
      incompatible.compatibility.changes.some(
        (change) => change.kind === "removed",
      ),
      true,
    );
    assert.equal(
      incompatible.validationIssues.some(
        (issue) => issue.code === "resource_not_found",
      ),
      true,
    );
    const history = await service.listCompatibilityAudits(
      created.applicationId,
      "0.1.0",
      10,
      ACCESS,
    );
    assert.deepEqual(
      history.map((audit) => audit.status),
      ["incompatible", "compatible"],
    );
  });

  it("governs bindings to project code repositories and hosted Workshop applications", async () => {
    const resources = projectResourcePersistence();
    const service = createFixtureService(memoryBlobStore(), {
      projectResources: resources,
    });
    const created = await service.create(
      { projectId: "project-coffee", displayName: "Coffee" },
      ACCESS,
    );
    await service.createAuthorizationClient(
      created.applicationId,
      { displayName: "Coffee browser" },
      ACCESS,
    );
    const repository = await service.createBinding(
      created.applicationId,
      {
        kind: "code_repository",
        targetResourceId: "coffee-repository",
      },
      ACCESS,
    );
    const hosted = await service.createBinding(
      created.applicationId,
      {
        kind: "hosted_application",
        targetResourceId: "coffee-workshop",
      },
      ACCESS,
    );
    assert.equal(repository.targetResourceType, "code-repository");
    assert.equal(hosted.targetResourceType, "runtime-workshop");
    assert.equal(
      (await service.listBindings(created.applicationId, 10, ACCESS)).filter(
        (binding) => binding.status === "active",
      ).length,
      2,
    );
    const published = await service.update(
      created.applicationId,
      {
        expectedRevision: created.revision,
        hosting: { subdomain: "coffee-picture", bindingId: hosted.bindingId },
      },
      ACCESS,
    );
    assert.deepEqual(published.hosting, {
      domainType: "enrollment_subdomain",
      subdomain: "coffee-picture",
      hostname: "coffee-picture.foundry.local",
      url: "https://coffee-picture.foundry.local",
      status: "pending_approval",
      bindingId: hosted.bindingId,
      requestedAt: published.updatedAt,
      requestedBy: ACCESS.actor,
      environment: "local",
    });
    const approved = await service.approveHostingDomain(created.applicationId, {
      ...ACCESS,
      actorPermissions: ["third-party-application:approve-domain"],
    });
    assert.equal(approved.hosting?.status, "ready");
    const archive = new JSZip();
    archive.file(
      "index.html",
      '<!doctype html><title>Coffee</title><meta name="osdk-clientId" content="%VITE_FOUNDRY_CLIENT_ID%"><meta name="osdk-redirectUrl" content="%VITE_FOUNDRY_REDIRECT_URL%"><meta name="osdk-foundryUrl" content="%VITE_FOUNDRY_API_URL%"><meta name="osdk-ontologyRid" content="%VITE_FOUNDRY_ONTOLOGY_RID%">',
    );
    archive.file("assets/app.js", "document.body.dataset.ready = 'true';");
    const uploaded = await service.uploadHostingAsset(
      created.applicationId,
      {
        content: await archive.generateAsync({ type: "nodebuffer" }),
        fileName: "coffee-dist.zip",
        mediaType: "application/zip",
      },
      ACCESS,
    );
    assert.equal(uploaded.version, 1);
    assert.equal(uploaded.entryCount, 2);
    assert.equal(uploaded.status, "uploaded");
    assert.equal(
      (await service.listHostingAssets(created.applicationId, 10, ACCESS))[0]
        ?.assetId,
      uploaded.assetId,
    );
    const preview = await service.readHostingAssetFile(
      created.applicationId,
      uploaded.assetId,
      "assets/app.js",
      ACCESS,
    );
    assert.equal(preview.mediaType, "text/javascript; charset=utf-8");
    assert.match(preview.content.toString("utf8"), /dataset\.ready/);
    const deployed = await service.deployHostingAsset(
      created.applicationId,
      uploaded.assetId,
      ACCESS,
    );
    assert.equal(deployed.status, "deployed");
    const production = await service.readHostingAssetFile(
      created.applicationId,
      "production",
      "route/inside/spa",
      ACCESS,
    );
    assert.match(production.content.toString("utf8"), /Coffee/);
    const afterDeployment = await service.get(created.applicationId, ACCESS);
    assert.equal(afterDeployment?.hosting?.productionAssetId, uploaded.assetId);
    const marketplacePackage = await service.exportMarketplacePackage(
      created.applicationId,
      ACCESS,
    );
    assert.equal(
      marketplacePackage.website?.asset?.fileName,
      "coffee-dist.zip",
    );
    assert.equal(marketplacePackage.website?.asset?.sha256, uploaded.sha256);
    assert.match(
      Buffer.from(
        marketplacePackage.website?.asset?.contentBase64 ?? "",
        "base64",
      ).toString("hex"),
      /^[0-9a-f]+$/,
    );
    const installedPackage = await service.installMarketplacePackage(
      {
        projectId: "project-tea",
        installationId: "hosting-installation-1",
        package: marketplacePackage,
        subdomain: "tea-picture",
      },
      ACCESS,
    );
    assert.equal(installedPackage.domainApprovalRequired, true);
    assert.deepEqual(
      installedPackage.application.authorizationProfile.redirectUris,
      ["https://tea-picture.foundry.local/auth/callback"],
    );
    const installedAsset = (
      await service.listHostingAssets(
        installedPackage.application.applicationId,
        10,
        ACCESS,
      )
    )[0];
    assert(installedAsset);
    const installedIndex = await service.readHostingAssetFile(
      installedPackage.application.applicationId,
      installedAsset.assetId,
      "index.html",
      ACCESS,
    );
    const installedHtml = installedIndex.content.toString("utf8");
    assert.match(
      installedHtml,
      new RegExp(installedPackage.authorizationClients[0]!.clientId),
    );
    assert.match(
      installedHtml,
      /https:\/\/tea-picture\.foundry\.local\/auth\/callback/,
    );
    assert.match(installedHtml, /https:\/\/foundry\.local/);
    assert.match(installedHtml, /ri\.ontology\.main\.ontology\.project-tea/);
    assert.doesNotMatch(installedHtml, /%VITE_FOUNDRY_/);
    assert(afterDeployment);
    const unpublished = await service.update(
      created.applicationId,
      {
        expectedRevision: afterDeployment.revision,
        hosting: null,
      },
      ACCESS,
    );
    assert.equal(unpublished.hosting, undefined);
    const removed = await service.removeBinding(
      created.applicationId,
      repository.bindingId,
      ACCESS,
    );
    assert.equal(removed.status, "removed");
    await service.archive(
      created.applicationId,
      { expectedRevision: unpublished.revision },
      ACCESS,
    );
    const archivedBindings = await service.listBindings(
      created.applicationId,
      10,
      ACCESS,
    );
    assert.equal(
      archivedBindings.find((binding) => binding.bindingId === hosted.bindingId)
        ?.status,
      "removed",
    );
  });

  it("exports and idempotently installs a portable Marketplace application package", async () => {
    const service = createFixtureService(memoryBlobStore());
    const created = await service.create(
      {
        projectId: "project-coffee",
        displayName: "Coffee portal",
        applicationType: "client_and_backend",
        authorizationProfile: {
          redirectUris: ["https://coffee.example.test/callback"],
          corsOrigins: ["https://coffee.example.test"],
          sharedOrganizationIds: [
            ACCESS.organizationId,
            "organization-partner",
          ],
          sharedPrincipalIds: [ACCESS.actor, "developer-2"],
        },
      },
      ACCESS,
    );
    const selected = await service.replaceResources(
      created.applicationId,
      {
        expectedRevision: created.revision,
        resources: {
          interfaceTypeIds: ["delivery-interface"],
          platformOperations: ["objects.query", "objects.read"],
        },
      },
      ACCESS,
    );
    await service.createAuthorizationClient(
      selected.applicationId,
      {
        displayName: "Coffee worker",
        principalId: ACCESS.actor,
      },
      ACCESS,
    );

    const portable = await service.exportMarketplacePackage(
      selected.applicationId,
      ACCESS,
    );
    assert.equal(portable.application.applicationType, "client_and_backend");
    assert.deepEqual(portable.application.resourceSelection.interfaceTypeIds, [
      "delivery-interface",
    ]);
    assert.deepEqual(
      portable.application.authorizationProfile.sharedOrganizationIds,
      [],
    );
    assert.deepEqual(
      portable.application.authorizationProfile.sharedPrincipalIds,
      [],
    );
    assert.deepEqual(
      portable.application.authorizationProfile.sharedPrincipalRoles,
      {},
    );
    assert.deepEqual(
      portable.authorizationClients.map((client) => client.clientType),
      ["confidential"],
    );
    assert.equal(JSON.stringify(portable).includes("clientSecret"), false);

    const installRequest = {
      projectId: "project-tea",
      installationId: "marketplace-installation-coffee-1",
      parentFolderId: "folder-applications",
      ontologyId: "ri.ontology.main.ontology.project-tea",
      securityMarkingIds: ["INTERNAL"],
      package: portable,
    };
    const installed = await service.installMarketplacePackage(
      installRequest,
      ACCESS,
    );
    assert.equal(installed.application.projectId, "project-tea");
    assert.equal(installed.application.parentFolderId, "folder-applications");
    assert.equal(installed.application.ontologyId, "ri.ontology.main.ontology.project-tea");
    assert.deepEqual(installed.application.securityMarkingIds, ["INTERNAL"]);
    assert.equal(installed.application.applicationType, "client_and_backend");
    assert.deepEqual(installed.application.resourceSelection.interfaceTypeIds, [
      "delivery-interface",
    ]);
    assert.deepEqual(
      installed.application.authorizationProfile.sharedOrganizationIds,
      [ACCESS.organizationId],
    );
    assert.deepEqual(
      installed.application.authorizationProfile.sharedPrincipalIds,
      [ACCESS.actor],
    );
    assert.deepEqual(
      installed.application.authorizationProfile.sharedPrincipalRoles,
      { [ACCESS.actor]: "owner" },
    );
    assert.deepEqual(
      installed.authorizationClients.map((client) => client.clientType),
      ["confidential"],
    );
    assert.equal(
      installed.authorizationClients.find(
        (client) => client.clientType === "confidential",
      )?.secretConfigured,
      true,
    );
    assert.equal(installed.domainApprovalRequired, false);

    const replay = await service.installMarketplacePackage(
      installRequest,
      ACCESS,
    );
    assert.equal(
      replay.application.applicationId,
      installed.application.applicationId,
    );
    assert.equal(replay.authorizationClients.length, 1);

    const upgraded = await service.installMarketplacePackage(
      {
        ...installRequest,
        package: {
          ...portable,
          application: {
            ...portable.application,
            displayName: "Coffee portal 2",
            description: "Upgraded through Marketplace",
            resourceSelection: {
              ...portable.application.resourceSelection,
              interfaceTypeIds: [],
              objectTypeIds: ["coffee-order"],
            },
          },
        },
      },
      ACCESS,
    );
    assert.equal(upgraded.application.applicationId, installed.application.applicationId);
    assert.equal(upgraded.application.displayName, "Coffee portal 2");
    assert.equal(upgraded.application.description, "Upgraded through Marketplace");
    assert.deepEqual(upgraded.application.resourceSelection.objectTypeIds, ["coffee-order"]);
    assert.equal(upgraded.authorizationClients.length, 1);
  });

  it("persists organization and principal sharing boundaries", async () => {
    const service = createFixtureService(memoryBlobStore());
    const created = await service.create(
      { projectId: "project-coffee", displayName: "Shared coffee" },
      ACCESS,
    );
    assert.deepEqual(created.authorizationProfile.sharedOrganizationIds, [
      ACCESS.organizationId,
    ]);
    assert.deepEqual(created.authorizationProfile.sharedPrincipalIds, [
      ACCESS.actor,
    ]);
    assert.deepEqual(created.authorizationProfile.sharedPrincipalRoles, {
      [ACCESS.actor]: "owner",
    });
    const updated = await service.update(
      created.applicationId,
      {
        expectedRevision: created.revision,
        authorizationProfile: {
          sharedOrganizationIds: [
            ACCESS.organizationId,
            "organization-partner",
          ],
          sharedPrincipalIds: [ACCESS.actor, "developer-2", "developer-3"],
          sharedPrincipalRoles: {
            [ACCESS.actor]: "owner",
            "developer-2": "editor",
            "developer-3": "viewer",
          },
        },
      },
      ACCESS,
    );
    assert.deepEqual(updated.authorizationProfile.sharedOrganizationIds, [
      ACCESS.organizationId,
      "organization-partner",
    ]);
    assert.deepEqual(updated.authorizationProfile.sharedPrincipalIds, [
      ACCESS.actor,
      "developer-2",
      "developer-3",
    ]);
    assert.deepEqual(updated.authorizationProfile.sharedPrincipalRoles, {
      [ACCESS.actor]: "owner",
      "developer-2": "editor",
      "developer-3": "viewer",
    });

    const viewerContext = { ...ACCESS, actor: "developer-3" };
    assert.equal(
      (await service.get(created.applicationId, viewerContext))?.applicationId,
      created.applicationId,
    );
    assert.equal(
      (await service.list(created.projectId, 20, viewerContext)).some(
        (application) => application.applicationId === created.applicationId,
      ),
      true,
    );
    await assert.rejects(
      service.update(
        created.applicationId,
        { expectedRevision: updated.revision, description: "viewer edit" },
        viewerContext,
      ),
      (error: unknown) =>
        error instanceof DeveloperApplicationError &&
        error.details.code === "APPLICATION_EDIT_FORBIDDEN",
    );

    const unsharedContext = { ...ACCESS, actor: "developer-4" };
    assert.equal(
      await service.get(created.applicationId, unsharedContext),
      null,
    );
    assert.equal(
      (await service.list(created.projectId, 20, unsharedContext)).some(
        (application) => application.applicationId === created.applicationId,
      ),
      false,
    );

    const editorContext = { ...ACCESS, actor: "developer-2" };
    const edited = await service.update(
      created.applicationId,
      { expectedRevision: updated.revision, description: "editor edit" },
      editorContext,
    );
    assert.equal(edited.description, "editor edit");
    assert.equal(edited.updatedBy, "developer-2");
  });

  it("reactivates an exact binding without losing its history beyond the first list page", async () => {
    const store = createMemoryDeveloperApplicationPersistence();
    const service = createFixtureService(memoryBlobStore(), {
      store,
      projectResources: projectResourcePersistence(),
    });
    const created = await service.create(
      { projectId: "project-coffee", displayName: "Coffee" },
      ACCESS,
    );
    const oldCreatedAt = "2020-01-01T00:00:00.000Z";
    const bindingId = `binding-code_repository-${createHash("sha256").update(Buffer.from("coffee-repository")).digest("hex").slice(0, 16)}`;
    const removed: DeveloperApplicationBindingRecord = {
      bindingId,
      applicationId: created.applicationId,
      projectId: created.projectId,
      kind: "code_repository",
      targetResourceId: "coffee-repository",
      targetResourceType: "code-repository",
      targetResourceName: "Coffee repository",
      status: "removed",
      createdAt: oldCreatedAt,
      createdBy: "original-developer",
      updatedAt: oldCreatedAt,
      updatedBy: "original-developer",
      removedAt: oldCreatedAt,
      removedBy: "original-developer",
    };
    await store.saveBinding("default", removed, ACCESS);
    for (let index = 0; index < 501; index += 1) {
      await store.saveBinding(
        "default",
        {
          ...removed,
          bindingId: `binding-code_repository-dummy-${index}`,
          targetResourceId: `dummy-${index}`,
          status: "active",
          updatedAt: `2026-07-17T00:${String(index % 60).padStart(2, "0")}:00.000Z`,
        },
        ACCESS,
      );
    }

    const reactivated = await service.createBinding(
      created.applicationId,
      {
        kind: "code_repository",
        targetResourceId: "coffee-repository",
      },
      ACCESS,
    );

    assert.equal(reactivated.bindingId, bindingId);
    assert.equal(reactivated.createdAt, oldCreatedAt);
    assert.equal(reactivated.createdBy, "original-developer");
    assert.equal(reactivated.status, "active");
  });

  it("archives authorization clients and bindings beyond the first resource page", async () => {
    const store = createMemoryDeveloperApplicationPersistence();
    const service = createFixtureService(memoryBlobStore(), { store });
    const created = await service.create(
      { projectId: "project-coffee", displayName: "Coffee" },
      ACCESS,
    );
    const count = 501;
    for (let index = 0; index < count; index += 1) {
      const suffix = String(index).padStart(3, "0");
      const at = new Date(
        Date.parse("2026-07-22T00:00:00.000Z") + index * 1_000,
      ).toISOString();
      await store.saveAuthorizationClient(
        "default",
        {
          clientId: `client-${suffix}`,
          applicationId: created.applicationId,
          projectId: created.projectId,
          displayName: `Client ${suffix}`,
          clientType: "public",
          authorizationMode: "user_delegated",
          redirectUris: [],
          corsOrigins: [],
          status: "active",
          credentialVersion: 0,
          secretConfigured: false,
          createdAt: at,
          createdBy: ACCESS.actor,
          updatedAt: at,
          updatedBy: ACCESS.actor,
        },
        ACCESS,
      );
      await store.saveBinding(
        "default",
        {
          bindingId: `binding-${suffix}`,
          applicationId: created.applicationId,
          projectId: created.projectId,
          kind: "code_repository",
          targetResourceId: `repository-${suffix}`,
          targetResourceType: "code-repository",
          targetResourceName: `Repository ${suffix}`,
          status: "active",
          createdAt: "2026-07-22T00:00:00.000Z",
          createdBy: ACCESS.actor,
          updatedAt: "2026-07-22T00:00:00.000Z",
          updatedBy: ACCESS.actor,
        },
        ACCESS,
      );
    }

    await service.archive(
      created.applicationId,
      { expectedRevision: created.revision },
      ACCESS,
    );

    assert.equal(
      (
        await store.listAllAuthorizationClients(
          "default",
          created.applicationId,
          ACCESS,
        )
      ).filter((client) => client.status === "revoked").length,
      count,
    );
    assert.equal(
      (
        await store.listAllBindings("default", created.applicationId, ACCESS)
      ).filter((binding) => binding.status === "removed").length,
      count,
    );
  });

  it("restores every deleted client secret when the archive transaction fails", async () => {
    const backingStore = createMemoryDeveloperApplicationPersistence();
    const store: DeveloperApplicationPersistence = {
      ...backingStore,
      commitArchive: async () => {
        throw new Error("injected archive commit failure");
      },
    };
    const secretStore = memorySecretStore();
    const service = createFixtureService(memoryBlobStore(), {
      secretStore,
      store,
    });
    const created = await service.create(
      {
        projectId: "project-coffee",
        displayName: "Coffee backend",
        applicationType: "backend_service",
      },
      ACCESS,
    );
    const first = await service.createAuthorizationClient(
      created.applicationId,
      {
        displayName: "Worker one",
        principalId: ACCESS.actor,
      },
      ACCESS,
    );
    const second = await service.createAuthorizationClient(
      created.applicationId,
      {
        displayName: "Worker two",
        principalId: ACCESS.actor,
      },
      ACCESS,
    );
    const firstStored = await backingStore.getAuthorizationClient(
      "default",
      created.applicationId,
      first.client.clientId,
      ACCESS,
    );
    const secondStored = await backingStore.getAuthorizationClient(
      "default",
      created.applicationId,
      second.client.clientId,
      ACCESS,
    );
    assert(firstStored?.secretRef);
    assert(secondStored?.secretRef);

    await assert.rejects(
      service.archive(
        created.applicationId,
        { expectedRevision: created.revision },
        ACCESS,
      ),
      /injected archive commit failure/,
    );

    assert.equal(
      (
        await backingStore.getApplication(
          "default",
          created.applicationId,
          ACCESS,
        )
      )?.status,
      "draft",
    );
    assert.equal(
      (
        await backingStore.getAuthorizationClient(
          "default",
          created.applicationId,
          first.client.clientId,
          ACCESS,
        )
      )?.status,
      "active",
    );
    assert.equal(
      (
        await backingStore.getAuthorizationClient(
          "default",
          created.applicationId,
          second.client.clientId,
          ACCESS,
        )
      )?.status,
      "active",
    );
    assert.ok(await secretStore.getSecret(firstStored.secretRef));
    assert.ok(await secretStore.getSecret(secondStored.secretRef));
  });

  it("issues identity-bound application tokens that only attenuate access to manifest resources", async () => {
    const service = createFixtureService(memoryBlobStore());
    const created = await service.create(
      { projectId: "project-coffee", displayName: "Coffee" },
      ACCESS,
    );
    const selected = await service.replaceResources(
      created.applicationId,
      {
        expectedRevision: created.revision,
        resources: {
          objectTypeIds: ["delivery-log"],
          actionTypeIds: ["confirm-delivery"],
          logicFunctionIds: ["recalculate-supplier-health"],
          platformOperations: [
            "objects.query",
            "objects.read",
            "actions.validate",
            "actions.propose",
            "logic.run",
          ],
        },
      },
      ACCESS,
    );
    await service.generate(
      created.applicationId,
      {
        semver: "0.1.0",
        expectedApplicationRevision: selected.revision,
        idempotencyKey: "coffee-sdk-generation-token",
      },
      ACCESS,
    );
    await service.createAuthorizationClient(
      created.applicationId,
      {
        displayName: "Coffee public OAuth client",
      },
      ACCESS,
    );
    const context = { ...ACCESS, projectId: "project-coffee" };
    const issued = await service.issueToken(
      created.applicationId,
      { semver: "0.1.0", ttlSeconds: 60 },
      context,
    );
    assert.equal(issued.requiresPlatformIdentity, true);
    assert.match(issued.applicationToken, /^fat1\./);

    const authorized = await service.authorizeToken(
      issued.applicationToken,
      {
        operation: "objects.query",
        projectId: "project-coffee",
        resources: [{ kind: "object_type", id: "delivery-log" }],
      },
      context,
    );
    assert.equal(authorized.applicationId, created.applicationId);
    assert.equal(authorized.actor, ACCESS.actor);

    await assert.rejects(
      () =>
        service.authorizeToken(
          issued.applicationToken,
          {
            operation: "objects.query",
            projectId: "project-coffee",
            resources: [{ kind: "object_type", id: "supplier" }],
          },
          context,
        ),
      (error: unknown) =>
        error instanceof DeveloperApplicationError &&
        error.status === 403 &&
        error.details.code === "APPLICATION_RESOURCE_FORBIDDEN",
    );
    await assert.rejects(
      () =>
        service.authorizeToken(
          issued.applicationToken,
          {
            operation: "objects.query",
            projectId: "project-coffee",
          },
          { ...context, actor: "developer-2" },
        ),
      (error: unknown) =>
        error instanceof DeveloperApplicationError &&
        error.details.code === "APPLICATION_TOKEN_IDENTITY_MISMATCH",
    );

    await service.updateVersionStatus(
      created.applicationId,
      "0.1.0",
      "revoked",
      context,
    );
    await assert.rejects(
      () =>
        service.authorizeToken(
          issued.applicationToken,
          {
            operation: "objects.read",
            projectId: "project-coffee",
            resources: [{ kind: "object_type", id: "delivery-log" }],
          },
          context,
        ),
      (error: unknown) =>
        error instanceof DeveloperApplicationError &&
        error.details.code === "SDK_VERSION_REVOKED",
    );
    const usage = await service.usage(created.applicationId, 20, context);
    assert.equal(usage.authorized, 1);
    assert.equal(usage.denied, 3);
    assert.equal(
      usage.byReason.some(
        (entry) =>
          entry.id === "APPLICATION_RESOURCE_FORBIDDEN" && entry.denied === 1,
      ),
      true,
    );
    assert.equal(
      usage.byReason.some(
        (entry) => entry.id === "SDK_VERSION_REVOKED" && entry.denied === 1,
      ),
      true,
    );
  });

  it("packages Ontology interfaces and authorizes their governed implementation object types", async () => {
    const service = createFixtureService(memoryBlobStore());
    const created = await service.create(
      { projectId: "project-coffee", displayName: "Interface application" },
      ACCESS,
    );
    const selected = await service.replaceResources(
      created.applicationId,
      {
        expectedRevision: created.revision,
        resources: {
          interfaceTypeIds: ["delivery-interface"],
          platformOperations: ["objects.query", "objects.read"],
        },
      },
      ACCESS,
    );
    assert.equal(
      (await service.validate(created.applicationId, ACCESS)).ok,
      true,
    );
    const generation = await service.generate(
      created.applicationId,
      {
        semver: "0.1.0",
        expectedApplicationRevision: selected.revision,
        idempotencyKey: "coffee-interface-sdk",
      },
      ACCESS,
    );
    assert.equal(
      generation.version?.resourceManifest.interfaceTypes[0]?.id,
      "delivery-interface",
    );
    const context = { ...ACCESS, projectId: created.projectId };
    const token = await service.issueToken(
      created.applicationId,
      { semver: "0.1.0" },
      context,
    );
    const authorized = await service.authorizeToken(
      token.applicationToken,
      {
        operation: "objects.query",
        projectId: created.projectId,
        resources: [{ kind: "object_type", id: "delivery-log" }],
      },
      context,
    );
    assert.equal(authorized.applicationId, created.applicationId);
  });

  it("creates revocable long-lived tokens without persisting the plaintext credential", async () => {
    const store = createMemoryDeveloperApplicationPersistence();
    const service = createFixtureService(memoryBlobStore(), { store });
    const created = await service.create(
      { projectId: "project-coffee", displayName: "Coffee" },
      ACCESS,
    );
    const selected = await service.replaceResources(
      created.applicationId,
      {
        expectedRevision: created.revision,
        resources: {
          objectTypeIds: ["delivery-log"],
          platformOperations: ["objects.query", "objects.read"],
        },
      },
      ACCESS,
    );
    await service.generate(
      created.applicationId,
      {
        semver: "0.1.0",
        expectedApplicationRevision: selected.revision,
        idempotencyKey: "coffee-long-lived-token-sdk",
      },
      ACCESS,
    );
    const context = { ...ACCESS, projectId: created.projectId };
    const credential = await service.createLongLivedToken(
      created.applicationId,
      {
        displayName: "Local integration",
        expiresInDays: 30,
      },
      context,
    );
    assert.match(credential.applicationToken, /^falt1\./);
    assert.equal(credential.token.status, "active");
    assert.equal(
      (await service.listLongLivedTokens(created.applicationId, 10, context))
        .length,
      1,
    );
    const stored = await store.getLongLivedToken(
      "default",
      created.applicationId,
      credential.token.tokenId,
      ACCESS,
    );
    assert(stored);
    assert.notEqual(stored.tokenHash, credential.applicationToken);
    assert.equal(
      stored.tokenHash,
      createHash("sha256").update(credential.applicationToken).digest("hex"),
    );

    const authorized = await service.authorizeToken(
      credential.applicationToken,
      {
        operation: "objects.read",
        projectId: created.projectId,
        resources: [{ kind: "object_type", id: "delivery-log" }],
      },
      context,
    );
    assert.equal(authorized.tokenId, credential.token.tokenId);
    assert.equal(
      (await service.usage(created.applicationId, 20, context)).total,
      0,
    );

    const revoked = await service.revokeLongLivedToken(
      created.applicationId,
      credential.token.tokenId,
      context,
    );
    assert.equal(revoked.status, "revoked");
    await assert.rejects(
      () =>
        service.authorizeToken(
          credential.applicationToken,
          {
            operation: "objects.read",
            projectId: created.projectId,
          },
          context,
        ),
      (error: unknown) =>
        error instanceof DeveloperApplicationError &&
        error.details.code === "APPLICATION_TOKEN_REVOKED",
    );
  });

  it("persists unrestricted applications and removes their current platform operation maximum", async () => {
    const service = createFixtureService(memoryBlobStore());
    const created = await service.create(
      { projectId: "project-coffee", displayName: "Trusted operations" },
      ACCESS,
    );
    assert.equal(created.authorizationProfile.restrictionMode, "restricted");
    const selected = await service.replaceResources(
      created.applicationId,
      {
        expectedRevision: created.revision,
        resources: {
          objectTypeIds: ["delivery-log"],
          platformOperations: ["objects.query", "objects.read"],
        },
      },
      ACCESS,
    );
    const generation = await service.generate(
      created.applicationId,
      {
        semver: "0.1.0",
        expectedApplicationRevision: selected.revision,
        idempotencyKey: "trusted-operations-sdk",
      },
      ACCESS,
    );
    assert.equal(generation.status, "succeeded");
    const active = await service.get(created.applicationId, ACCESS);
    assert(active);
    const context = { ...ACCESS, projectId: created.projectId };
    const issued = await service.issueToken(
      created.applicationId,
      { semver: "0.1.0", ttlSeconds: 60 },
      context,
    );

    const unrestricted = await service.update(
      created.applicationId,
      {
        expectedRevision: active.revision,
        authorizationProfile: { restrictionMode: "unrestricted" },
      },
      ACCESS,
    );
    assert.equal(
      unrestricted.authorizationProfile.restrictionMode,
      "unrestricted",
    );
    assert.deepEqual(unrestricted.resourceSelection.platformOperations, []);
    assert.deepEqual(unrestricted.resourceSelection.objectTypeIds, [
      "delivery-log",
    ]);
    await service.authorizeToken(
      issued.applicationToken,
      {
        operation: "logic.run",
        projectId: created.projectId,
        resources: [{ kind: "object_type", id: "supplier" }],
      },
      context,
    );

    const attemptedRestriction = await service.replaceResources(
      created.applicationId,
      {
        expectedRevision: unrestricted.revision,
        resources: {
          ...unrestricted.resourceSelection,
          platformOperations: ["logic.run"],
        },
      },
      ACCESS,
    );
    assert.deepEqual(
      attemptedRestriction.resourceSelection.platformOperations,
      [],
    );
    const restrictedAgain = await service.update(
      created.applicationId,
      {
        expectedRevision: attemptedRestriction.revision,
        authorizationProfile: { restrictionMode: "restricted" },
      },
      ACCESS,
    );
    await assert.rejects(
      () =>
        service.authorizeToken(
          issued.applicationToken,
          {
            operation: "objects.query",
            projectId: created.projectId,
            resources: [{ kind: "object_type", id: "delivery-log" }],
          },
          context,
        ),
      (error: unknown) =>
        error instanceof DeveloperApplicationError &&
        error.details.code === "APPLICATION_OPERATION_FORBIDDEN",
    );
    assert.equal(
      restrictedAgain.authorizationProfile.restrictionMode,
      "restricted",
    );
  });

  it("binds confidential authorization clients to service-account API keys and invalidates tokens on rotation or revocation", async () => {
    const service = createFixtureService(memoryBlobStore());
    const created = await service.create(
      {
        projectId: "project-coffee",
        displayName: "Coffee backend",
        applicationType: "backend_service",
      },
      ACCESS,
    );
    const selected = await service.replaceResources(
      created.applicationId,
      {
        expectedRevision: created.revision,
        resources: {
          objectTypeIds: ["delivery-log"],
          platformOperations: ["objects.query", "objects.read"],
        },
      },
      ACCESS,
    );
    await service.generate(
      created.applicationId,
      {
        semver: "0.1.0",
        expectedApplicationRevision: selected.revision,
        idempotencyKey: "coffee-backend-generation",
      },
      ACCESS,
    );

    await assert.rejects(
      () =>
        service.issueToken(created.applicationId, { semver: "0.1.0" }, ACCESS),
      (error: unknown) =>
        error instanceof DeveloperApplicationError &&
        error.details.code === "AUTHORIZATION_CLIENT_REQUIRED",
    );

    const credential = await service.createAuthorizationClient(
      created.applicationId,
      {
        displayName: "Coffee worker",
        principalId: ACCESS.actor,
      },
      ACCESS,
    );
    assert.equal(credential.client.clientType, "confidential");
    assert.equal(credential.client.secretConfigured, true);
    assert.match(credential.clientSecret ?? "", /^fdcs1\./);
    assert.equal("secretRef" in credential.client, false);
    const apiKeyContext = {
      ...ACCESS,
      projectId: "project-coffee",
      principalSource: "api_key" as const,
    };

    await assert.rejects(
      () =>
        service.exchangeAuthorizationClientToken(
          created.applicationId,
          credential.client.clientId,
          {
            clientSecret: credential.clientSecret!,
            semver: "0.1.0",
          },
          { ...apiKeyContext, principalSource: "verified_session" },
        ),
      (error: unknown) =>
        error instanceof DeveloperApplicationError &&
        error.details.code === "AUTHORIZATION_CLIENT_API_KEY_REQUIRED",
    );

    const issued = await service.exchangeAuthorizationClientToken(
      created.applicationId,
      credential.client.clientId,
      {
        clientSecret: credential.clientSecret!,
        semver: "0.1.0",
        ttlSeconds: 60,
      },
      apiKeyContext,
    );
    assert.equal(issued.authorizationClientId, credential.client.clientId);
    assert.equal(issued.primaryCredentialSource, "api_key");
    await service.authorizeToken(
      issued.applicationToken,
      {
        operation: "objects.read",
        projectId: "project-coffee",
        resources: [{ kind: "object_type", id: "delivery-log" }],
      },
      apiKeyContext,
    );

    const rotated = await service.rotateAuthorizationClient(
      created.applicationId,
      credential.client.clientId,
      ACCESS,
    );
    assert.equal(
      rotated.client.credentialVersion,
      credential.client.credentialVersion + 1,
    );
    assert.notEqual(rotated.clientSecret, credential.clientSecret);
    await assert.rejects(
      () =>
        service.authorizeToken(
          issued.applicationToken,
          {
            operation: "objects.read",
            projectId: "project-coffee",
            resources: [{ kind: "object_type", id: "delivery-log" }],
          },
          apiKeyContext,
        ),
      (error: unknown) =>
        error instanceof DeveloperApplicationError &&
        error.details.code === "AUTHORIZATION_CLIENT_BINDING_STALE",
    );
    await assert.rejects(
      () =>
        service.exchangeAuthorizationClientToken(
          created.applicationId,
          credential.client.clientId,
          {
            clientSecret: credential.clientSecret!,
            semver: "0.1.0",
          },
          apiKeyContext,
        ),
      (error: unknown) =>
        error instanceof DeveloperApplicationError &&
        error.details.code === "AUTHORIZATION_CLIENT_CREDENTIAL_INVALID",
    );

    const rotatedToken = await service.exchangeAuthorizationClientToken(
      created.applicationId,
      credential.client.clientId,
      {
        clientSecret: rotated.clientSecret!,
        semver: "0.1.0",
      },
      apiKeyContext,
    );
    const revoked = await service.revokeAuthorizationClient(
      created.applicationId,
      credential.client.clientId,
      ACCESS,
    );
    assert.equal(revoked.status, "revoked");
    assert.equal(revoked.secretConfigured, false);
    await assert.rejects(
      () =>
        service.authorizeToken(
          rotatedToken.applicationToken,
          {
            operation: "objects.query",
            projectId: "project-coffee",
            resources: [{ kind: "object_type", id: "delivery-log" }],
          },
          apiKeyContext,
        ),
      (error: unknown) =>
        error instanceof DeveloperApplicationError &&
        error.details.code === "AUTHORIZATION_CLIENT_REVOKED",
    );
  });
});

async function findFailedGeneration(
  service: ReturnType<typeof createDeveloperApplicationService>,
  applicationId: string,
) {
  try {
    await service.generate(
      applicationId,
      {
        semver: "0.2.0",
        expectedApplicationRevision: 0,
        idempotencyKey: "coffee-sdk-generation-0003",
      },
      ACCESS,
    );
  } catch {
    // Idempotent replay returns the persisted failed generation before revision validation.
  }
  const replay = await service.generate(
    applicationId,
    {
      semver: "0.2.0",
      expectedApplicationRevision: 0,
      idempotencyKey: "coffee-sdk-generation-0003",
    },
    ACCESS,
  );
  return replay;
}

function createFixtureService(
  blobStore: PlatformBlobStore,
  options: {
    ontology?: () => OntologyRegistryResponse;
    projectResources?: PlatformProjectResourcePersistence;
    persistence?: PlatformPersistenceService;
    secretStore?: PlatformSecretStore;
    store?: DeveloperApplicationPersistence;
  } = {},
) {
  return createDeveloperApplicationService({
    appRoot: "unused",
    persistence: options.persistence,
    store: options.store ?? createMemoryDeveloperApplicationPersistence(),
    blobStore,
    secretStore: options.secretStore ?? memorySecretStore(),
    ontology: { registry: () => options.ontology?.() ?? ontologyRegistry() },
    actions: { registryForScope: () => actionRegistry() } as never,
    logic: { registry: async () => logicRegistry() } as never,
    projectResources: options.projectResources,
    now: monotonicClock(),
    tokenSecret: "developer-application-test-secret",
  });
}

function projectResourcePersistence(): PlatformProjectResourcePersistence {
  const resources = new Map([
    [
      "coffee-repository",
      {
        resourceId: "coffee-repository",
        projectId: "project-coffee",
        name: "Coffee repository",
        kind: "repository" as const,
        resourceType: "code-repository",
        status: "active" as const,
        icon: "code",
        createdAt: "2026-07-17T00:00:00.000Z",
        createdBy: ACCESS.actor,
        updatedAt: "2026-07-17T00:00:00.000Z",
        updatedBy: ACCESS.actor,
        tags: [],
      },
    ],
    [
      "coffee-workshop",
      {
        resourceId: "coffee-workshop",
        projectId: "project-coffee",
        name: "Coffee Workshop",
        kind: "workspace" as const,
        resourceType: "runtime-workshop",
        status: "active" as const,
        icon: "application",
        createdAt: "2026-07-17T00:00:00.000Z",
        createdBy: ACCESS.actor,
        updatedAt: "2026-07-17T00:00:00.000Z",
        updatedBy: ACCESS.actor,
        tags: [],
      },
    ],
  ]);
  return {
    getProject: async () => null,
    listProjects: async () => [],
    getResource: async (_namespace, projectId, resourceId) => {
      const resource = resources.get(resourceId);
      return resource?.projectId === projectId ? resource : null;
    },
    listResources: async (_namespace, projectId) =>
      Array.from(resources.values()).filter(
        (resource) => resource.projectId === projectId,
      ),
  };
}

function memorySecretStore(): PlatformSecretStore {
  const values = new Map<
    string,
    {
      value: string;
      metadata: Awaited<ReturnType<PlatformSecretStore["listSecrets"]>>[number];
    }
  >();
  return {
    putSecret: async (request) => {
      const at = new Date().toISOString();
      const metadata = {
        kind: "platform_secret_ref" as const,
        scope: request.scope,
        purpose: request.purpose,
        ref: request.ref,
        ...(request.label ? { label: request.label } : {}),
        ...(request.owner?.userId ? { ownerUserId: request.owner.userId } : {}),
        createdAt: values.get(request.ref)?.metadata.createdAt ?? at,
        updatedAt: at,
        status: "configured" as const,
      };
      values.set(request.ref, { value: request.value, metadata });
      return metadata;
    },
    getSecret: async (ref) =>
      values.get(typeof ref === "string" ? ref : ref.ref)?.value ?? null,
    deleteSecret: async (ref) => {
      const key = typeof ref === "string" ? ref : ref.ref;
      const existing = values.get(key);
      values.delete(key);
      return existing?.metadata ?? null;
    },
    listSecrets: async () =>
      Array.from(values.values()).map((entry) => entry.metadata),
  };
}

function ontologyRegistry(): OntologyRegistryResponse {
  return {
    ok: true,
    kind: "ontology_registry",
    generatedAt: "2026-07-17T00:00:00.000Z",
    version: "ontology-v1",
    objectTypes: [
      {
        id: "delivery-log",
        projectId: "project-coffee",
        label: "Delivery Log",
        description: "Supplier delivery record",
        category: "operations",
        primaryKey: "id",
        displayField: "id",
        dataSources: [],
        tools: [],
        properties: [
          { id: "id", label: "ID", type: "string", required: true },
          {
            id: "status",
            label: "Status",
            type: "enum",
            required: true,
            enumValues: ["LATE", "ON_TIME"],
          },
        ],
      },
    ],
    links: [],
    interfaces: [
      {
        id: "delivery-interface",
        projectId: "project-coffee",
        label: "Delivery interface",
        description: "Shared delivery contract",
        propertyIds: ["id", "status"],
        propertyRequirements: [
          { propertyId: "id", apiName: "id", type: "string", required: true },
          {
            propertyId: "status",
            apiName: "status",
            type: "string",
            required: true,
          },
        ],
        actionTypeIds: [],
        implementedBy: ["delivery-log"],
        status: "active",
      },
    ],
  } as unknown as OntologyRegistryResponse;
}

function actionRegistry(): ActionTypeRegistryResponse {
  return {
    ok: true,
    kind: "action_type_registry",
    generatedAt: "2026-07-17T00:00:00.000Z",
    version: "actions-v1",
    summary: {
      actionTypes: 1,
      executorV0Supported: 0,
      blocked: 0,
      approvalRequired: 1,
      roleProtected: 0,
      markingProtected: 0,
    },
    actionTypes: [
      {
        id: "confirm-delivery",
        projectId: "project-coffee",
        version: "1.0.0",
        title: "Confirm delivery",
        description: "Confirm receipt",
        operation: "confirm-delivery",
        objectTypes: ["delivery-log"],
        ontology: {
          primaryObjectType: "delivery-log",
          affectedObjectTypes: ["delivery-log"],
          effectObjectTypes: ["delivery-log"],
        },
        riskLevel: "medium",
        executionMode: "proposal_only",
        approvalRequired: true,
        realWriteEnvironmentFlag: "REAL_WRITES_ENABLED",
        parameters: [
          {
            id: "deliveryId",
            label: "Delivery",
            type: "object_ref",
            required: true,
            objectType: "delivery-log",
          },
        ],
        validationRules: [],
        effects: [
          {
            id: "confirm",
            kind: "update",
            target: "delivery-log",
            description: "Confirm delivery",
          },
        ],
        requiredToolboxes: [],
        guardrails: [],
      },
    ],
    configuration: {
      configured: true,
      root: "fixture",
      mode: "configured_overlay",
      files: [],
      validation: { ok: true, errors: [], warnings: [] },
    },
    governance: {
      configurable: true,
      versionedDefinitions: true,
      approvalRequiredForChanges: true,
      roleBasedAuthorization: true,
      markingBasedAuthorization: true,
      notes: [],
    },
    gaps: [],
    nextActions: [],
  };
}

function logicRegistry(): LogicRegistryResponse {
  return {
    ok: true,
    generatedAt: "2026-07-17T00:00:00.000Z",
    version: "logic-v1",
    functions: [
      {
        id: "recalculate-supplier-health",
        title: "Recalculate supplier health",
        description: "Recalculate health",
        version: "1.0.0",
        status: "stable",
        inputs: [
          {
            id: "delivery",
            label: "Delivery",
            type: "object",
            required: true,
            objectTypeId: "delivery-log",
          },
        ],
        outputs: [
          { id: "score", label: "Score", type: "number", required: true },
        ],
        blocks: [],
        toolBindings: [],
        actionBindings: [
          {
            actionTypeId: "confirm-delivery",
            mode: "proposal_only",
            reviewPolicy: "proposal_required",
          },
        ],
        ontologyBinding: {
          objectTypeIds: ["delivery-log"],
          readPolicy: "current_user",
        },
        execution: {
          defaultMode: "read_only",
          allowedModes: ["read_only"],
          reviewPolicy: "none",
          auditLevel: "summary",
        },
        evalSuiteIds: [],
        tags: [],
        projectBinding: {
          projectId: "project-coffee",
          resourceId: "logic-resource",
        },
        updatedAt: "2026-07-17T00:00:00.000Z",
      },
    ],
    evalSuites: [],
    gaps: [],
    nextActions: [],
  };
}

function memoryBlobStore(): PlatformBlobStore {
  const blobs = new Map<string, Buffer>();
  const state = { blobs, writes: 0 };
  const store: PlatformBlobStore & { __state: typeof state } = {
    __state: state,
    delete: async (blobRef) => blobs.delete(blobRef),
    list: async () => [],
    read: async (blobRef) =>
      Buffer.from(
        blobs.get(blobRef) ??
          (() => {
            throw new Error("blob not found");
          })(),
      ),
    stream: async function* (blobRef) {
      yield await store.read(blobRef);
    },
    write: async (input) => {
      const sha256 = createHash("sha256").update(input.content).digest("hex");
      const blobRef = `local://platform-blobs/test/osdk-artifacts/${sha256}`;
      blobs.set(blobRef, Buffer.from(input.content));
      state.writes += 1;
      return {
        backend: "local-fs",
        blobRef,
        metadata: {},
        sha256,
        sizeBytes: input.content.length,
      };
    },
  };
  return store;
}

function blobStoreState(blobStore: PlatformBlobStore): {
  blobs: Map<string, Buffer>;
  writes: number;
} {
  return (
    blobStore as PlatformBlobStore & {
      __state: { blobs: Map<string, Buffer>; writes: number };
    }
  ).__state;
}

function monotonicClock(): () => string {
  let tick = 0;
  return () => new Date(Date.UTC(2026, 6, 17, 0, 0, tick++)).toISOString();
}
