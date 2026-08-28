import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DeveloperApplicationRecord } from "#shared/developer-applications";
import type { PlatformProjectRecord } from "#shared/projects";
import { apiGet, apiPost } from "../../shared/api";
import { archiveDeveloperApplication, createDeveloperApplicationCodeRepository, createDeveloperApplicationLongLivedToken, exportDeveloperApplicationMarketplacePackage, issueDeveloperApplicationToken, loadDeveloperConsoleCatalog } from "./developerConsoleClient";

vi.mock("../../shared/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../shared/api")>()),
  apiGet: vi.fn(),
  apiPost: vi.fn()
}));

const mockedApiGet = vi.mocked(apiGet);
const mockedApiPost = vi.mocked(apiPost);

describe("Developer Console catalog client", () => {
  beforeEach(() => {
    mockedApiGet.mockReset();
    mockedApiPost.mockReset();
  });

  it("walks every project page and bounds per-project application concurrency", async () => {
    const firstProjects = Array.from({ length: 10 }, (_, index) => project(`project-${index}`));
    const lastProject = project("project-last");
    let activeApplicationRequests = 0;
    let maximumApplicationRequests = 0;

    mockedApiGet.mockImplementation(async (path) => {
      if (path === "/api/projects?limit=100&status=active") {
        return {
          items: firstProjects,
          page: { limit: 100, nextCursor: "project-cursor" },
          total: 11
        } as never;
      }
      if (path === "/api/projects?limit=100&status=active&cursor=project-cursor") {
        return {
          items: [lastProject],
          page: { limit: 100, nextCursor: null },
          total: 11
        } as never;
      }
      activeApplicationRequests += 1;
      maximumApplicationRequests = Math.max(maximumApplicationRequests, activeApplicationRequests);
      await new Promise((resolve) => setTimeout(resolve, 0));
      activeApplicationRequests -= 1;
      const projectId = new URL(path, "http://foundry.local").searchParams.get("projectId")!;
      return {
        applications: [application(`application-${projectId}`, projectId)],
        total: 1
      } as never;
    });

    const catalog = await loadDeveloperConsoleCatalog();

    expect(catalog.projects).toHaveLength(11);
    expect(catalog.applications).toHaveLength(11);
    expect(catalog.unavailableProjectIds).toEqual([]);
    expect(maximumApplicationRequests).toBe(8);
  });

  it("does not present a capped project application page as a complete catalog", async () => {
    mockedApiGet.mockImplementation(async (path) => {
      if (typeof path === "string" && path.startsWith("/api/projects?")) {
        return {
          items: [project("project-one")],
          page: { limit: 100, nextCursor: null },
          total: 1
        } as never;
      }
      return {
        applications: Array.from({ length: 500 }, (_, index) => application(`application-${index}`, "project-one")),
        total: 500
      } as never;
    });

    await expect(loadDeveloperConsoleCatalog()).resolves.toMatchObject({
      applications: expect.arrayContaining([
        expect.objectContaining({ applicationId: "application-0" })
      ]),
      unavailableProjectIds: ["project-one"]
    });
  });

  it("creates an application repository and persists its Developer Console binding", async () => {
    const app = application("application-one", "project-one");
    mockedApiPost
      .mockResolvedValueOnce({
        ok: true,
        repo: { repoId: "repo-one", resourceId: "resource-repo-one", name: "Application repository" }
      } as never)
      .mockResolvedValueOnce({
        ok: true,
        kind: "developer_application_binding",
        binding: { bindingId: "binding-one", targetResourceId: "resource-repo-one" }
      } as never);

    await expect(createDeveloperApplicationCodeRepository(app, {
      name: "Application repository",
      templateId: "application-typescript",
      projectContext: {
        projectId: "project-one",
        name: "Project One",
        portfolio: "Runtime Workspace",
        location: "/Runtime Workspace/Project One",
        pathSegments: ["Runtime Workspace", "Project One"]
      }
    })).resolves.toMatchObject({
      repository: { repoId: "repo-one" },
      binding: { bindingId: "binding-one" }
    });

    expect(mockedApiPost).toHaveBeenNthCalledWith(1, "/api/code/repos", expect.objectContaining({
      kind: "application",
      templateId: "application-typescript"
    }));
    expect(mockedApiPost).toHaveBeenNthCalledWith(
      2,
      "/api/developer-applications/application-one/bindings?projectId=project-one",
      { kind: "code_repository", targetResourceId: "resource-repo-one" }
    );
  });

  it("issues a manifest-scoped application token through the application route", async () => {
    mockedApiPost.mockResolvedValueOnce({ token: { applicationToken: "token-value", semver: "1.0.0" } } as never);
    const app = application("application-one", "project-one");
    await expect(issueDeveloperApplicationToken(app, { ttlSeconds: 900 })).resolves.toMatchObject({ applicationToken: "token-value" });
    expect(mockedApiPost).toHaveBeenCalledWith(
      "/api/developer-applications/application-one/tokens?projectId=project-one",
      { ttlSeconds: 900 }
    );
  });

  it("creates a revocable long-lived token through the dedicated route", async () => {
    mockedApiPost.mockResolvedValueOnce({ credential: { applicationToken: "falt1.credential", token: { tokenId: "token-one" } } } as never);
    const app = application("application-one", "project-one");
    await expect(createDeveloperApplicationLongLivedToken(app, { displayName: "CLI", expiresInDays: 90 }))
      .resolves.toMatchObject({ applicationToken: "falt1.credential" });
    expect(mockedApiPost).toHaveBeenCalledWith(
      "/api/developer-applications/application-one/long-lived-tokens?projectId=project-one",
      { displayName: "CLI", expiresInDays: 90 }
    );
  });

  it("exports the portable Marketplace package from the scoped application route", async () => {
    mockedApiGet.mockResolvedValueOnce({ schemaVersion: 1, sourceApplicationId: "application-one" } as never);
    const app = application("application-one", "project-one");
    await expect(exportDeveloperApplicationMarketplacePackage(app)).resolves.toMatchObject({ schemaVersion: 1 });
    expect(mockedApiGet).toHaveBeenCalledWith(
      "/api/developer-applications/application-one/marketplace-package?projectId=project-one"
    );
  });

  it("archives an application through the revision-protected lifecycle route", async () => {
    mockedApiPost.mockResolvedValueOnce({ application: { status: "archived" } } as never);
    const app = application("application-one", "project-one");
    await expect(archiveDeveloperApplication(app)).resolves.toMatchObject({ status: "archived" });
    expect(mockedApiPost).toHaveBeenCalledWith(
      "/api/developer-applications/application-one/archive?projectId=project-one",
      { expectedRevision: 1 }
    );
  });
});

function project(projectId: string): PlatformProjectRecord {
  return {
    projectId,
    name: projectId,
    description: "",
    portfolio: "",
    createdBy: "tester",
    updatedBy: "tester",
    status: "active",
    role: "owner",
    icon: "folder-close",
    tags: [],
    members: [],
    createdAt: "2026-08-13T00:00:00.000Z",
    updatedAt: "2026-08-13T00:00:00.000Z"
  };
}

function application(applicationId: string, projectId: string): DeveloperApplicationRecord {
  return {
    applicationId,
    projectId,
    slug: applicationId,
    displayName: applicationId,
    description: "",
    applicationType: "client",
    status: "active",
    createdBy: "tester",
    updatedBy: "tester",
    createdAt: "2026-08-13T00:00:00.000Z",
    updatedAt: "2026-08-13T00:00:00.000Z",
    revision: 1,
    resourceSelection: {
      scope: "project",
      objectTypeIds: [],
      interfaceTypeIds: [],
      linkTypeIds: [],
      actionTypeIds: [],
      logicFunctionIds: [],
      platformOperations: []
    },
    authorizationProfile: { mode: "user_delegated", restrictionMode: "restricted", redirectUris: [], corsOrigins: [] }
  };
}
