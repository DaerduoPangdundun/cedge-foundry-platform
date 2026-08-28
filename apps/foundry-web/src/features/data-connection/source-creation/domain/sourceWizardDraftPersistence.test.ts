import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiDelete, apiGet, apiPatch, apiPost } from "../../../../shared/api";
import type { PlatformProjectResourceRecord } from "../../../../shared/types";
import type { SourceProjectPickerItem } from "./sourceCreationModel";
import {
  createSourceWizardDraftSnapshot,
  sourceWizardDraftSelectedProject,
} from "./sourceWizardDraftPersistence";
import {
  clearSourceWizardProjectDraft,
  newerSourceWizardDraft,
  readSourceWizardProjectDraft,
  sourceWizardDraftFromProjectResource,
  sourceWizardProjectDraftResource,
  sourceWizardProjectDraftResourceId,
  writeSourceWizardProjectDraft
} from "./sourceWizardProjectDraftResource";

vi.mock("../../../../shared/api", async () => {
  const actual = await vi.importActual<typeof import("../../../../shared/api")>("../../../../shared/api");
  return {
    ...actual,
    apiDelete: vi.fn(),
    apiGet: vi.fn(),
    apiPatch: vi.fn(),
    apiPost: vi.fn()
  };
});

describe("sourceWizardDraftPersistence", () => {
  beforeEach(() => {
    vi.mocked(apiDelete).mockReset();
    vi.mocked(apiGet).mockReset();
    vi.mocked(apiPatch).mockReset();
    vi.mocked(apiPost).mockReset();
  });

  it("stores recoverable wizard state without credential-like field values", () => {
    const draft = createSourceWizardDraftSnapshot({
      connectionFieldValues: {
        "Codebeamer base URL": "http://127.0.0.1:8080/cb",
        "REST API root": "/api/v3",
        "Tracker scope": "tracker:3253",
        "API token": "do-not-store",
        "Private key": "do-not-store"
      },
      credentialMode: "usernamePassword",
      projectId: "official-demo-project",
      projectMode: "existing",
      selectedProjectId: "raw-folder",
      sourceName: "PTC Codebeamer requirements",
      sourceNameEdited: true,
      sourceTypeId: "codebeamer-rest",
      step: "connectionDetails",
      now: new Date("2026-06-26T05:00:00.000Z")
    });

    expect(draft.connectionFieldValues).toEqual({
      "Codebeamer base URL": "http://127.0.0.1:8080/cb",
      "REST API root": "/api/v3",
      "Tracker scope": "tracker:3253"
    });
  });

  it("recovers the source wizard draft from the project resource envelope", () => {
    const draft = createSourceWizardDraftSnapshot({
      ...minimalDraftRequest(),
      sourceName: "PTC Codebeamer requirements",
      sourceTypeId: "codebeamer-rest",
      now: new Date("2026-06-26T06:00:00.000Z")
    });
    const resource = projectDraftResource({
      draft,
      projectId: "official-demo-project",
      sourceTypeId: "codebeamer-rest"
    });

    expect(sourceWizardProjectDraftResource([resource], {
      projectId: "official-demo-project",
      sourceTypeId: "codebeamer-rest"
    })?.resourceId).toBe("data-connection-source-draft:official-demo-project:codebeamer-rest");
    expect(sourceWizardDraftFromProjectResource(resource, "codebeamer-rest")).toMatchObject({
      sourceName: "PTC Codebeamer requirements",
      sourceTypeId: "codebeamer-rest"
    });
    expect(sourceWizardDraftFromProjectResource(resource, "postgresql")).toBeNull();
  });

  it("reads project draft resources by deterministic resource id instead of listing the project", async () => {
    const draft = createSourceWizardDraftSnapshot({
      ...minimalDraftRequest(),
      sourceName: "PTC Codebeamer requirements",
      now: new Date("2026-06-26T06:00:00.000Z")
    });
    const resource = projectDraftResource({
      draft,
      projectId: "official-demo-project",
      sourceTypeId: "codebeamer-rest"
    });
    vi.mocked(apiGet).mockResolvedValueOnce({ generatedAt: "2026-06-26T06:00:00.000Z", kind: "platform_project_resource", ok: true, resource });

    await expect(readSourceWizardProjectDraft({
      projectId: "official-demo-project",
      sourceTypeId: "codebeamer-rest"
    })).resolves.toMatchObject({ sourceName: "PTC Codebeamer requirements" });

    expect(apiGet).toHaveBeenCalledWith("/api/projects/official-demo-project/resources/data-connection-source-draft%3Aofficial-demo-project%3Acodebeamer-rest");
    expect(vi.mocked(apiGet).mock.calls[0]?.[0]).not.toContain("?limit=");
  });

  it("treats missing project draft resources as absent", async () => {
    vi.mocked(apiGet).mockRejectedValueOnce(new ApiError("resource not found", 404, { error: "resource not found" }));

    await expect(readSourceWizardProjectDraft({
      projectId: "official-demo-project",
      sourceTypeId: "codebeamer-rest"
    })).resolves.toBeNull();
  });

  it("upserts project draft resources through the deterministic resource id", async () => {
    const draft = createSourceWizardDraftSnapshot({
      ...minimalDraftRequest(),
      sourceName: "Patched draft"
    });
    const patchedResource = projectDraftResource({
      draft,
      projectId: "official-demo-project",
      sourceTypeId: "codebeamer-rest"
    });
    vi.mocked(apiPatch).mockResolvedValueOnce({ generatedAt: "2026-06-26T06:00:00.000Z", kind: "platform_project_resource", ok: true, resource: patchedResource });

    await expect(writeSourceWizardProjectDraft({
      draft,
      projectId: "official-demo-project",
      sourceName: "Patched draft",
      sourceTypeId: "codebeamer-rest"
    })).resolves.toBe(patchedResource);

    expect(apiPatch).toHaveBeenCalledWith(
      "/api/projects/official-demo-project/resources/data-connection-source-draft%3Aofficial-demo-project%3Acodebeamer-rest",
      expect.objectContaining({ resourceId: "data-connection-source-draft:official-demo-project:codebeamer-rest" })
    );
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("creates the project draft resource when the deterministic resource id is missing", async () => {
    const draft = createSourceWizardDraftSnapshot(minimalDraftRequest());
    const createdResource = projectDraftResource({
      draft,
      projectId: "official-demo-project",
      sourceTypeId: "codebeamer-rest"
    });
    vi.mocked(apiPatch).mockRejectedValueOnce(new ApiError("resource not found", 404, { error: "resource not found" }));
    vi.mocked(apiPost).mockResolvedValueOnce({ generatedAt: "2026-06-26T06:00:00.000Z", kind: "platform_project_resource", ok: true, resource: createdResource });

    await expect(writeSourceWizardProjectDraft({
      draft,
      projectId: "official-demo-project",
      sourceName: "Draft",
      sourceTypeId: "codebeamer-rest"
    })).resolves.toBe(createdResource);

    expect(apiPost).toHaveBeenCalledWith(
      "/api/projects/official-demo-project/resources",
      expect.objectContaining({ resourceId: "data-connection-source-draft:official-demo-project:codebeamer-rest" })
    );
  });

  it("clears project draft resources by deterministic resource id", async () => {
    vi.mocked(apiDelete).mockResolvedValueOnce({ generatedAt: "2026-06-26T06:00:00.000Z", kind: "platform_project_resource", ok: true, resource: null as never });

    await clearSourceWizardProjectDraft({
      projectId: "official-demo-project",
      sourceTypeId: "codebeamer-rest"
    });

    expect(apiDelete).toHaveBeenCalledWith(
      "/api/projects/official-demo-project/resources/data-connection-source-draft%3Aofficial-demo-project%3Acodebeamer-rest",
      {}
    );
  });

  it("ignores missing project draft resources during cleanup", async () => {
    vi.mocked(apiDelete).mockRejectedValueOnce(new ApiError("resource not found", 404, { error: "resource not found" }));

    await expect(clearSourceWizardProjectDraft({
      projectId: "official-demo-project",
      sourceTypeId: "codebeamer-rest"
    })).resolves.toBeUndefined();
  });

  it("chooses the newer draft when local and project drafts both exist", () => {
    const older = createSourceWizardDraftSnapshot({
      ...minimalDraftRequest(),
      sourceName: "Local draft",
      now: new Date("2026-06-26T05:00:00.000Z")
    });
    const newer = createSourceWizardDraftSnapshot({
      ...minimalDraftRequest(),
      sourceName: "Project draft",
      now: new Date("2026-06-26T06:00:00.000Z")
    });

    expect(newerSourceWizardDraft(older, newer)?.sourceName).toBe("Project draft");
    expect(newerSourceWizardDraft(newer, older)?.sourceName).toBe("Project draft");

    const sameTimestampProjectDraft = createSourceWizardDraftSnapshot({
      ...minimalDraftRequest(),
      sourceName: "Project draft same timestamp",
      now: new Date(older.savedAt)
    });
    expect(newerSourceWizardDraft(older, sameTimestampProjectDraft)?.sourceName).toBe("Project draft same timestamp");
  });

  it("falls back when the saved project location is no longer visible", () => {
    const fallback = project("raw-folder");
    const draft = createSourceWizardDraftSnapshot({
      connectionFieldValues: {},
      credentialMode: "runtime",
      projectId: "official-demo-project",
      projectMode: "existing",
      selectedProjectId: "missing-folder",
      sourceName: "Draft",
      sourceNameEdited: true,
      sourceTypeId: "postgresql",
      step: "nameLocation"
    });

    expect(sourceWizardDraftSelectedProject(draft, [fallback])).toBeNull();
  });
});


function project(id: string): SourceProjectPickerItem {
  return {
    id,
    name: "raw",
    path: "/Official Demo/raw",
    type: "folder",
    icon: "folder-close",
    owner: "platform",
    categories: ["projects"]
  };
}

function minimalDraftRequest(): Parameters<typeof createSourceWizardDraftSnapshot>[0] {
  return {
    connectionFieldValues: {},
    credentialMode: "runtime",
    projectId: "official-demo-project",
    projectMode: "existing",
    selectedProjectId: "raw-folder",
    sourceName: "Draft",
    sourceNameEdited: true,
    sourceTypeId: "codebeamer-rest",
    step: "nameLocation"
  };
}

function projectDraftResource({
  draft,
  projectId,
  sourceTypeId
}: {
  draft: ReturnType<typeof createSourceWizardDraftSnapshot>;
  projectId: string;
  sourceTypeId: string;
}): PlatformProjectResourceRecord {
  return {
    resourceId: sourceWizardProjectDraftResourceId({ projectId, sourceTypeId }),
    projectId,
    name: draft.sourceName,
    kind: "file",
    resourceType: "data-connection-source-wizard-draft",
    status: "draft",
    icon: "floppy-disk",
    createdAt: draft.savedAt,
    createdBy: "tester",
    updatedAt: draft.savedAt,
    updatedBy: "tester",
    tags: ["data-connection", "source-wizard-draft"],
    metadata: {
      draft,
      kind: "data_connection_source_wizard_draft",
      sourceTypeId,
      version: 5
    }
  };
}
