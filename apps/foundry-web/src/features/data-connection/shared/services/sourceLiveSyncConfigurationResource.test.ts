import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiGet, apiPatch, apiPost } from "../../../../shared/api";
import type { PlatformProjectResourceRecord } from "../../../../shared/types";
import {
  readSourceLiveSyncConfiguration,
  sourceLiveSyncConfigurationFromProjectResource,
  sourceLiveSyncConfigurationResourceId,
  sourceLiveSyncConfigurationSnapshot,
  writeSourceLiveSyncConfiguration
} from "./sourceLiveSyncConfigurationResource";

vi.mock("../../../../shared/api", async () => {
  const actual = await vi.importActual<typeof import("../../../../shared/api")>("../../../../shared/api");
  return {
    ...actual,
    apiGet: vi.fn(),
    apiPatch: vi.fn(),
    apiPost: vi.fn()
  };
});

describe("sourceLiveSyncConfigurationResource", () => {
  beforeEach(() => {
    vi.mocked(apiGet).mockReset();
    vi.mocked(apiPatch).mockReset();
    vi.mocked(apiPost).mockReset();
  });

  it("recovers a saved append sync configuration from a project resource envelope", () => {
    const configuration = sourceLiveSyncConfigurationSnapshot({
      objectRefs: ["tracker:3253", "tracker:3253", " "],
      plan: {
        ok: true,
        kind: "data_connection_connector_response",
        generatedAt: "2026-06-26T05:00:00.000Z",
        connectorId: "platform.codebeamer",
        sourceTypeId: "codebeamer-rest",
        operation: "planSync",
        diagnostics: [],
        plans: []
      },
      savedAt: "2026-06-26T05:00:00.000Z",
      sourceId: "source-codebeamer-rest",
      sourceName: "PTC Codebeamer",
      syncId: "sync-codebeamer-tracker-items",
      syncName: "Codebeamer tracker item preview",
      target: "Tracker item snapshots",
      transactionType: "append"
    });
    const resource = resourceRecord({
      configuration,
      projectId: "official-demo-project"
    });

    expect(sourceLiveSyncConfigurationResourceId({
      projectId: "official-demo-project",
      sourceId: "source-codebeamer-rest",
      syncId: "sync-codebeamer-tracker-items"
    })).toBe("data-connection-sync-config:official-demo-project:source-codebeamer-rest:sync-codebeamer-tracker-items");
    expect(sourceLiveSyncConfigurationFromProjectResource(resource, {
      sourceId: "source-codebeamer-rest",
      syncId: "sync-codebeamer-tracker-items"
    })).toMatchObject({
      objectRefs: ["tracker:3253"],
      sourceId: "source-codebeamer-rest",
      syncId: "sync-codebeamer-tracker-items",
      transactionType: "append"
    });
  });

  it("reads sync configuration resources by deterministic resource id instead of listing the project", async () => {
    const configuration = configurationSnapshot();
    const resource = resourceRecord({
      configuration,
      projectId: "official-demo-project"
    });
    vi.mocked(apiGet).mockResolvedValueOnce({
      generatedAt: "2026-06-26T05:00:00.000Z",
      kind: "platform_project_resource",
      ok: true,
      resource
    });

    await expect(readSourceLiveSyncConfiguration({
      projectId: "official-demo-project",
      sourceId: "source-codebeamer-rest",
      syncId: "sync-codebeamer-tracker-items"
    })).resolves.toMatchObject({
      sourceId: "source-codebeamer-rest",
      syncId: "sync-codebeamer-tracker-items"
    });

    expect(apiGet).toHaveBeenCalledWith("/api/projects/official-demo-project/resources/data-connection-sync-config%3Aofficial-demo-project%3Asource-codebeamer-rest%3Async-codebeamer-tracker-items");
    expect(vi.mocked(apiGet).mock.calls[0]?.[0]).not.toContain("?limit=");
  });

  it("treats missing sync configuration resources as absent", async () => {
    vi.mocked(apiGet).mockRejectedValueOnce(new ApiError("resource not found", 404, { error: "resource not found" }));

    await expect(readSourceLiveSyncConfiguration({
      projectId: "official-demo-project",
      sourceId: "source-codebeamer-rest",
      syncId: "sync-codebeamer-tracker-items"
    })).resolves.toBeNull();
  });

  it("upserts sync configuration resources through the deterministic resource id", async () => {
    const configuration = configurationSnapshot();
    const resource = resourceRecord({
      configuration,
      projectId: "official-demo-project"
    });
    vi.mocked(apiPatch).mockResolvedValueOnce({
      generatedAt: "2026-06-26T05:00:00.000Z",
      kind: "platform_project_resource",
      ok: true,
      resource
    });

    await expect(writeSourceLiveSyncConfiguration({
      configuration,
      projectId: "official-demo-project"
    })).resolves.toBe(resource);

    expect(apiPatch).toHaveBeenCalledWith(
      "/api/projects/official-demo-project/resources/data-connection-sync-config%3Aofficial-demo-project%3Asource-codebeamer-rest%3Async-codebeamer-tracker-items",
      expect.objectContaining({ resourceId: "data-connection-sync-config:official-demo-project:source-codebeamer-rest:sync-codebeamer-tracker-items" })
    );
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("creates sync configuration resources when the deterministic resource id is missing", async () => {
    const configuration = configurationSnapshot();
    const resource = resourceRecord({
      configuration,
      projectId: "official-demo-project"
    });
    vi.mocked(apiPatch).mockRejectedValueOnce(new ApiError("resource not found", 404, { error: "resource not found" }));
    vi.mocked(apiPost).mockResolvedValueOnce({
      generatedAt: "2026-06-26T05:00:00.000Z",
      kind: "platform_project_resource",
      ok: true,
      resource
    });

    await expect(writeSourceLiveSyncConfiguration({
      configuration,
      projectId: "official-demo-project"
    })).resolves.toBe(resource);

    expect(apiPost).toHaveBeenCalledWith(
      "/api/projects/official-demo-project/resources",
      expect.objectContaining({ resourceId: "data-connection-sync-config:official-demo-project:source-codebeamer-rest:sync-codebeamer-tracker-items" })
    );
  });
});

function configurationSnapshot(): ReturnType<typeof sourceLiveSyncConfigurationSnapshot> {
  return sourceLiveSyncConfigurationSnapshot({
    objectRefs: ["tracker:3253", "tracker:3253", " "],
    plan: {
      ok: true,
      kind: "data_connection_connector_response",
      generatedAt: "2026-06-26T05:00:00.000Z",
      connectorId: "platform.codebeamer",
      sourceTypeId: "codebeamer-rest",
      operation: "planSync",
      diagnostics: [],
      plans: []
    },
    savedAt: "2026-06-26T05:00:00.000Z",
    sourceId: "source-codebeamer-rest",
    sourceName: "PTC Codebeamer",
    syncId: "sync-codebeamer-tracker-items",
    syncName: "Codebeamer tracker item preview",
    target: "Tracker item snapshots",
    transactionType: "append"
  });
}

function resourceRecord({
  configuration,
  projectId
}: {
  configuration: ReturnType<typeof sourceLiveSyncConfigurationSnapshot>;
  projectId: string;
}): PlatformProjectResourceRecord {
  return {
    projectId,
    resourceId: sourceLiveSyncConfigurationResourceId({
      projectId,
      sourceId: configuration.sourceId,
      syncId: configuration.syncId
    }),
    name: configuration.syncName,
    kind: "file",
    resourceType: "data-connection-sync-configuration",
    icon: "exchange",
    status: "active",
    tags: ["data-connection", "sync-configuration"],
    createdAt: configuration.savedAt,
    createdBy: "test-user",
    updatedAt: configuration.savedAt,
    updatedBy: "test-user",
    metadata: {
      configuration,
      kind: "data_connection_sync_configuration",
      sourceId: configuration.sourceId,
      syncId: configuration.syncId,
      version: 1
    }
  };
}
