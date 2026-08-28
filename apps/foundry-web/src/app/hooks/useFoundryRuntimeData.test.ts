import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../shared/api";
import { emptyFoundryData } from "../AppModel";
import {
  foundryRuntimeDataDependencyErrorMessage,
  foundryRuntimeDataDependencyLoaded,
  foundryRuntimeDataDependencyRequestKey,
  foundryRuntimeDataRequestScopeKey,
  foundryRuntimeDataForRuntimeRefresh,
  foundryRuntimeDataDependenciesForSection,
  withFoundryRuntimeLoadRetry,
  mergeFoundryRuntimeDataPatch,
  platformRuntimeWithCapabilities,
  withFoundryRuntimeLoadTimeout
} from "./useFoundryRuntimeData";
import {
  shouldShowWorkspaceRegistryLoading,
  workspaceRuntimeStatus
} from "./useWorkspaceRuntimeView";

describe("withFoundryRuntimeLoadTimeout", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns registry data when the request resolves before the timeout", async () => {
    vi.useFakeTimers();

    const result = withFoundryRuntimeLoadTimeout(() => Promise.resolve({ ok: true }), 100);
    await vi.runAllTimersAsync();

    await expect(result).resolves.toEqual({ ok: true });
  });

  it("rejects a hanging registry request instead of resolving it as absent data", async () => {
    vi.useFakeTimers();

    let requestSignal: AbortSignal | undefined;
    const result = withFoundryRuntimeLoadTimeout((signal) => {
      requestSignal = signal;
      return new Promise<never>(() => undefined);
    }, 100);
    const rejection = expect(result).rejects.toThrow("timed out after 100 ms");
    await vi.advanceTimersByTimeAsync(100);

    await rejection;
    expect(requestSignal?.aborted).toBe(true);
  });

  it("aborts the transport when its parent request scope is cancelled", async () => {
    const parent = new AbortController();
    let requestSignal: AbortSignal | undefined;
    const result = withFoundryRuntimeLoadTimeout((signal) => {
      requestSignal = signal;
      return new Promise<never>(() => undefined);
    }, 1_000, parent.signal);
    await Promise.resolve();

    parent.abort();

    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    expect(requestSignal?.aborted).toBe(true);
  });

  it("merges staged registry patches without replacing previously loaded runtime data", () => {
    const current = {
      ...emptyFoundryData(),
      runtime: { ok: true, id: "runtime" } as never,
      health: { ok: true } as never
    };

    expect(mergeFoundryRuntimeDataPatch(current, {
      ontology: { ok: true, objectTypes: [] } as never
    })).toMatchObject({
      runtime: { id: "runtime" },
      health: { ok: true },
      ontology: { ok: true, objectTypes: [] }
    });
  });

  it("keeps same-project registries visible while a runtime refresh revalidates them", () => {
    const dataConnection = { ok: true, sources: [] };
    const ontology = { ok: true, objectTypes: [], dataSources: [] };
    const ontologyCatalog = { ok: true, canonicalObjectTypes: [], sourceMappings: [] };
    const health = { ok: true };
    const runtime = {
      ok: true,
      id: "runtime",
      capabilityDescriptors: [
        { id: "core.system", service: "system" },
        { id: "core.ontology", service: "ontology" },
        { id: "core.data-connections", service: "dataConnection" }
      ]
    };

    const next = foundryRuntimeDataForRuntimeRefresh({
      ...emptyFoundryData(),
      dataConnection: dataConnection as never,
      health: health as never,
      ontology: ontology as never,
      ontologyCatalog: ontologyCatalog as never
    }, runtime as never, true);

    expect(next.runtime).toBe(runtime);
    expect(next.dataConnection).toBe(dataConnection);
    expect(next.ontology).toBe(ontology);
    expect(next.ontologyCatalog).toBe(ontologyCatalog);
    expect(next.health).toBe(health);
  });

  it("drops project-scoped registries when the project scope changes", () => {
    const dataConnection = { ok: true, sources: [] };
    const ontology = { ok: true, objectTypes: [], dataSources: [] };
    const ontologyCatalog = { ok: true, canonicalObjectTypes: [], sourceMappings: [] };
    const health = { ok: true };
    const runtime = {
      ok: true,
      id: "runtime",
      capabilityDescriptors: [
        { id: "core.system", service: "system" },
        { id: "core.ontology", service: "ontology" },
        { id: "core.data-connections", service: "dataConnection" }
      ]
    };

    const next = foundryRuntimeDataForRuntimeRefresh({
      ...emptyFoundryData(),
      dataConnection: dataConnection as never,
      health: health as never,
      ontology: ontology as never,
      ontologyCatalog: ontologyCatalog as never
    }, runtime as never, false);

    expect(next.runtime).toBe(runtime);
    expect(next.health).toBe(health);
    expect(next.dataConnection).toBeNull();
    expect(next.ontology).toBeNull();
    expect(next.ontologyCatalog).toBeNull();
  });

  it("overlays scoped runtime capabilities without delaying the base runtime publish", () => {
    const runtime = {
      ok: true,
      id: "runtime",
      capabilityDescriptors: [{ id: "core.system", status: "ready" }],
      businessCapabilities: []
    };

    expect(platformRuntimeWithCapabilities(runtime as never, {
      ok: true,
      generatedAt: "2026-07-02T00:00:00.000Z",
      capabilities: [{ id: "core.projects", status: "ready" }],
      businessCapabilities: [{ id: "project-workspace", status: "ready" }]
    } as never)).toMatchObject({
      id: "runtime",
      capabilityDescriptors: [{ id: "core.projects" }],
      businessCapabilities: [{ id: "project-workspace" }]
    });
  });

  it("keeps overview startup focused on the home data lane", () => {
    expect(foundryRuntimeDataDependenciesForSection("overview")).toEqual([
      "runtimeCapabilities",
      "health",
      "ontology",
      "actions",
      "foundryConfig"
    ]);
  });

  it("does not hydrate unrelated project registries while entering Files", () => {
    expect(foundryRuntimeDataDependenciesForSection("files")).toEqual(["runtimeCapabilities", "health"]);
  });

  it("promotes visible workspace dependencies without making them global startup blockers", () => {
    expect(foundryRuntimeDataDependenciesForSection("overview")).not.toContain("dataConnection");
    expect(foundryRuntimeDataDependenciesForSection("dataConnection")).toContain("dataConnection");
    expect(foundryRuntimeDataDependenciesForSection("pipeline")).toContain("dataConnection");
    expect(foundryRuntimeDataDependenciesForSection("sqlStudio")).toContain("dataConnection");
    expect(foundryRuntimeDataDependenciesForSection("map")).toContain("applicationRegistry");
  });

  it("keeps Control Panel account views independent from AIP settings", () => {
    expect(foundryRuntimeDataDependenciesForSection("controlPanel")).toEqual(["runtimeCapabilities", "health"]);
  });

  it("keeps Data Connection renderable during the initial runtime metadata refresh", () => {
    expect(shouldShowWorkspaceRegistryLoading({
      fullPage: false,
      healthLoaded: false,
      refreshing: true,
      runtimeLoaded: false,
      section: "dataConnection"
    })).toBe(false);

    expect(shouldShowWorkspaceRegistryLoading({
      fullPage: false,
      healthLoaded: false,
      refreshing: true,
      runtimeLoaded: false,
      section: "overview"
    })).toBe(true);
  });

  it("treats unavailable runtime services as already satisfied for section readiness", () => {
    const data = {
      ...emptyFoundryData(),
      runtime: {
        ok: true,
        id: "minimal",
        capabilityDescriptors: []
      } as never
    };

    expect(foundryRuntimeDataDependencyLoaded(data, "ontology")).toBe(true);
    expect(foundryRuntimeDataDependencyLoaded(data, "actions")).toBe(true);
    expect(foundryRuntimeDataDependencyLoaded(data, "health")).toBe(true);
  });

  it("treats project-scoped workspace data as satisfied until a project is selected", () => {
    const data = {
      ...emptyFoundryData(),
      runtime: {
        ok: true,
        id: "scoped",
        capabilityDescriptors: [
          { id: "core.ontology", service: "ontology" },
          { id: "core.actions", service: "actions" },
          { id: "core.foundry-config", service: "foundryConfig" },
          { id: "core.data-connections", service: "dataConnection" },
          { id: "core.applications", service: "applications" }
        ]
      } as never,
      health: { ok: true } as never,
      ontology: { ok: true, objectTypes: [], dataSources: [] } as never,
      ontologyCatalog: { ok: true, canonicalObjectTypes: [], sourceMappings: [] } as never,
      actions: { ok: true, actionTypes: [] } as never
    };

    expect(foundryRuntimeDataDependencyLoaded(data, "foundryConfig", false)).toBe(true);
    expect(foundryRuntimeDataDependencyLoaded(data, "foundryConfig", true)).toBe(false);
    expect(foundryRuntimeDataDependencyLoaded(data, "dataConnection", false)).toBe(true);
    expect(foundryRuntimeDataDependencyLoaded(data, "dataConnection", true)).toBe(false);
    expect(foundryRuntimeDataDependencyLoaded(data, "applicationRegistry", false)).toBe(true);
    expect(foundryRuntimeDataDependencyLoaded(data, "applicationRegistry", true)).toBe(false);
    expect(workspaceRuntimeStatus({
      data,
      error: null,
      refreshing: false,
      section: "overview"
    })).toBe("ready");
    expect(workspaceRuntimeStatus({
      data,
      error: null,
      projectContextId: "project-one",
      refreshing: false,
      section: "overview"
    })).toBe("partial");
  });

  it("reports overview ready without waiting for unrelated deferred registries", () => {
    const runtime = {
      capabilityDescriptors: [
        { id: "core.system", service: "system" },
        { id: "core.ontology", service: "ontology" },
        { id: "core.actions", service: "actions" },
        { id: "core.foundry-config", service: "foundryConfig" },
        { id: "core.data-connections", service: "dataConnection" },
        { id: "core.aip-control" },
        { id: "core.asset-graph" }
      ],
      sections: [],
      applications: [],
      homeActions: [],
      scenarioAssets: [],
      assetPacks: [],
      toolModules: []
    };
    const data = {
      ...emptyFoundryData(),
      runtime: runtime as never,
      health: { ok: true } as never,
      ontology: { ok: true, objectTypes: [], dataSources: [] } as never,
      ontologyCatalog: { ok: true, canonicalObjectTypes: [], sourceMappings: [] } as never,
      actions: { ok: true, actionTypes: [] } as never,
      foundryConfig: { ok: true, generatedAt: "2026-07-03T00:00:00.000Z" } as never
    };

    expect(workspaceRuntimeStatus({
      data,
      error: null,
      projectContextId: "project-one",
      refreshing: false,
      section: "overview"
    })).toBe("ready");
    expect(workspaceRuntimeStatus({
      data,
      error: null,
      projectContextId: "project-one",
      refreshing: false,
      section: "pipeline"
    })).toBe("partial");
  });

  it("keeps dependency request keys isolated by load request and project", () => {
    expect(foundryRuntimeDataDependencyRequestKey("ontology", 1, "project-one"))
      .not.toBe(foundryRuntimeDataDependencyRequestKey("ontology", 2, "project-one"));
    expect(foundryRuntimeDataDependencyRequestKey("ontology", 1, "project-one"))
      .not.toBe(foundryRuntimeDataDependencyRequestKey("ontology", 1, "project-two"));
    expect(foundryRuntimeDataDependencyRequestKey("ontology", 1, "project-one", "main"))
      .not.toBe(foundryRuntimeDataDependencyRequestKey("ontology", 1, "project-one", "draft"));
    expect(foundryRuntimeDataRequestScopeKey(1, "project-one", "draft"))
      .toBe("1:project-one:draft");
  });

  it("surfaces signed-out Data Connection loads as authentication problems", () => {
    expect(foundryRuntimeDataDependencyErrorMessage(
      "dataConnection",
      new ApiError("authentication required", 401, { error: "authentication required" })
    )).toBe("Data Connection registry requires a signed-in session. Sign in again to load this project data.");
  });

  it("surfaces forbidden Data Connection loads as project access problems", () => {
    expect(foundryRuntimeDataDependencyErrorMessage(
      "dataConnection",
      new ApiError("data connection project access is forbidden", 403, { error: "data connection project access is forbidden" })
    )).toBe("Data Connection registry is blocked by project access for this account: data connection project access is forbidden");
  });
});

describe("withFoundryRuntimeLoadRetry", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("recovers from one transient network failure", async () => {
    const load = vi.fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue({ ok: true });

    await expect(withFoundryRuntimeLoadRetry(load, 2, 0)).resolves.toEqual({ ok: true });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("does not retry fail-closed authentication or authorization failures", async () => {
    const load = vi.fn().mockRejectedValue(new ApiError("forbidden", 403, { error: "forbidden" }));

    await expect(withFoundryRuntimeLoadRetry(load, 2, 0)).rejects.toThrow("forbidden");
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("cancels a pending retry delay with its request scope", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const load = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const result = withFoundryRuntimeLoadRetry(load, 3, 10_000, controller.signal);
    await Promise.resolve();
    controller.abort();

    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    expect(load).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
