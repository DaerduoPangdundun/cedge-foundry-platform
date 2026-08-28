// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DataConnectionRegistryResponse, Selection } from "../../../../shared/types";
import { createI18n } from "../../../../i18n";
import {
  dataConnectionSourceDetailUrlFromHref,
  dataConnectionSourceHomeUrlFromHref,
  dataConnectionSourceCatalogUrlFromHref,
  sourceCatalogFromLocationHref,
  sourceDetailTabFromRoute,
  sourceRouteFromLocationHref,
  sourceSyncIdFromLocationHref,
  useDataConnectionWorkbenchController
} from "./useDataConnectionWorkbenchController";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type HookResult<T> = {
  readonly current: T;
  unmount: () => void;
};

const mountedHooks: Array<{ unmount: () => void }> = [];

afterEach(() => {
  for (const hook of mountedHooks.splice(0)) hook.unmount();
  vi.restoreAllMocks();
});

describe("sourceDetailTabFromRoute", () => {
  it("accepts sync editing deep links and falls back to source exploration", () => {
    expect(sourceDetailTabFromRoute("editSyncs")).toBe("editSyncs");
    expect(sourceDetailTabFromRoute("overview")).toBe("overview");
    expect(sourceDetailTabFromRoute("unknown")).toBe("exploreSource");
    expect(sourceDetailTabFromRoute(null)).toBe("exploreSource");
  });

  it("reads focused sync ids from data connection deep links", () => {
    expect(sourceSyncIdFromLocationHref(
      "http://127.0.0.1:5174/foundry/?section=dataConnection&sourceId=source-windchill-wrs-core&sourceTab=editSyncs&syncId=sync-windchill-documents-content"
    )).toBe("sync-windchill-documents-content");
    expect(sourceSyncIdFromLocationHref("http://127.0.0.1:5174/foundry/?section=dataConnection&syncId=%20")).toBeNull();
    expect(sourceSyncIdFromLocationHref("not a url")).toBeNull();
  });

  it("preserves source and sync targets from pipeline deep links", () => {
    expect(sourceRouteFromLocationHref(
      "http://127.0.0.1:5174/foundry/?section=dataConnection&sourceId=source-windchill-wrs-core&sourceTab=editSyncs&syncId=sync-windchill-documents-content"
    )).toEqual({
      sourceId: "source-windchill-wrs-core",
      sourceTab: "editSyncs",
      syncId: "sync-windchill-documents-content"
    });
    expect(sourceRouteFromLocationHref(
      "http://127.0.0.1:5174/foundry/?section=dataConnection&sourceId=source-windchill-wrs-core&sourceTab=unknown&syncId=%20"
    )).toEqual({
      sourceId: "source-windchill-wrs-core",
      sourceTab: "exploreSource",
      syncId: null
    });
    expect(sourceRouteFromLocationHref("not a url")).toBeNull();
  });

  it("removes source detail query parameters when returning to the sources home", () => {
    expect(dataConnectionSourceHomeUrlFromHref(
      "http://127.0.0.1:5174/foundry/?section=dataConnection&sourceId=source-windchill-wrs-core&sourceTab=editSyncs&syncId=sync-windchill-documents-content&projectId=project-one"
    )).toBe("/foundry/?section=dataConnection&projectId=project-one");
    expect(dataConnectionSourceHomeUrlFromHref("not a url")).toBeNull();
  });

  it("builds and reads a durable source catalog route", () => {
    expect(dataConnectionSourceCatalogUrlFromHref(
      "http://127.0.0.1:5174/foundry/?section=dataConnection&sourceId=source-a&sourceTab=logs&projectId=project-one"
    )).toBe("/foundry/?section=dataConnection&projectId=project-one&sourceCatalog=true");
    expect(sourceCatalogFromLocationHref("http://127.0.0.1:5174/foundry/?section=dataConnection&sourceCatalog=true")).toBe(true);
    expect(sourceCatalogFromLocationHref("not a url")).toBe(false);
  });

  it("builds source detail URLs without stale sync focus", () => {
    expect(dataConnectionSourceDetailUrlFromHref(
      "http://127.0.0.1:5174/foundry/?section=dataConnection&syncId=old-sync",
      "source-windchill-wrs-core",
      "editSyncs",
      null,
      "project-one"
    )).toBe("/foundry/?section=dataConnection&projectId=project-one&sourceId=source-windchill-wrs-core&sourceTab=editSyncs");
    expect(dataConnectionSourceDetailUrlFromHref(
      "http://127.0.0.1:5174/foundry/?section=dataConnection",
      "source-windchill-wrs-core",
      "editSyncs",
      "sync-windchill-documents-content",
      "project-one"
    )).toBe("/foundry/?section=dataConnection&projectId=project-one&sourceId=source-windchill-wrs-core&sourceTab=editSyncs&syncId=sync-windchill-documents-content");
    expect(dataConnectionSourceDetailUrlFromHref(
      "not a url",
      "source-windchill-wrs-core"
    )).toBeNull();
  });

  it("emits a sync selection when a source deep link carries a matching sync id", () => {
    window.history.replaceState(null, "", "/foundry/?section=dataConnection&sourceId=source-windchill-wrs-core&sourceTab=editSyncs&syncId=sync-windchill-documents-content");
    const onSelect = vi.fn();

    const hook = renderHook(() => useDataConnectionWorkbenchController({
      currentProjectId: "official-demo-project",
      dataConnection: registry,
      i18n: createI18n("en-US"),
      onSourceOpened: vi.fn(),
      onSelect,
      query: ""
    }));

    expect(hook.current.isLiveSourceSurface).toBe(true);
    expect(hook.current.liveSource?.id).toBe("source-windchill-wrs-core");
    expect(hook.current.sourceDetailTab).toBe("editSyncs");
    expect(hook.current.active).toEqual({ kind: "sync", id: "sync-windchill-documents-content" });
    expect(lastSelection(onSelect)).toMatchObject({
      type: "dataConnectionSync",
      id: "sync-windchill-documents-content",
      displayId: "Windchill documents and content readiness"
    });
  });

  it("keeps the source selection when a route sync does not belong to the opened source", () => {
    window.history.replaceState(null, "", "/foundry/?section=dataConnection&sourceId=source-windchill-wrs-core&sourceTab=editSyncs&syncId=sync-other-source");
    const onSelect = vi.fn();

    const hook = renderHook(() => useDataConnectionWorkbenchController({
      currentProjectId: "official-demo-project",
      dataConnection: registry,
      i18n: createI18n("en-US"),
      onSourceOpened: vi.fn(),
      onSelect,
      query: ""
    }));

    expect(hook.current.active).toEqual({ kind: "source", id: "source-windchill-wrs-core" });
    expect(lastSelection(onSelect)).toMatchObject({
      type: "dataConnectionSource",
      id: "source-windchill-wrs-core"
    });
  });

  it("holds a source deep link in a loading surface while the registry is pending", () => {
    window.history.replaceState(null, "", "/foundry/?section=dataConnection&sourceId=source-windchill-wrs-core&sourceTab=virtualTables&projectId=official-demo-project");
    const onSelect = vi.fn();

    const hook = renderHook(() => useDataConnectionWorkbenchController({
      currentProjectId: "official-demo-project",
      dataConnection: pendingRegistry,
      i18n: createI18n("en-US"),
      onSourceOpened: vi.fn(),
      onSelect,
      query: ""
    }));

    expect(hook.current.isRouteSourcePending).toBe(true);
    expect(hook.current.isSourceHomeSurface).toBe(false);
    expect(hook.current.isLiveSourceSurface).toBe(false);
    expect(hook.current.routeSource).toMatchObject({
      sourceId: "source-windchill-wrs-core",
      sourceTab: "virtualTables"
    });
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("fails closed when a source route does not exist in the loaded registry", () => {
    window.history.replaceState(null, "", "/foundry/?section=dataConnection&sourceId=missing-source&sourceTab=editSyncs&projectId=official-demo-project");
    const onSelect = vi.fn();

    const hook = renderHook(() => useDataConnectionWorkbenchController({
      currentProjectId: "official-demo-project",
      dataConnection: registry,
      i18n: createI18n("en-US"),
      onSourceOpened: vi.fn(),
      onSelect,
      query: ""
    }));

    expect(hook.current.isRouteSourceNotFound).toBe(true);
    expect(hook.current.isRouteSourcePending).toBe(false);
    expect(hook.current.isSourceHomeSurface).toBe(false);
    expect(hook.current.isLiveSourceSurface).toBe(false);
    expect(window.location.search).toContain("sourceId=missing-source");
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("clears source detail route params after backing out of a live source", () => {
    window.history.replaceState(null, "", "/foundry/?section=dataConnection&sourceId=source-windchill-wrs-core&sourceTab=editSyncs&syncId=sync-windchill-documents-content&projectId=official-demo-project");
    const onSelect = vi.fn();

    const hook = renderHook(() => useDataConnectionWorkbenchController({
      currentProjectId: "official-demo-project",
      dataConnection: registry,
      i18n: createI18n("en-US"),
      onSourceOpened: vi.fn(),
      onSelect,
      query: ""
    }));

    expect(hook.current.isLiveSourceSurface).toBe(true);

    act(() => {
      hook.current.backToSourcesHome();
    });

    expect(hook.current.isSourceHomeSurface).toBe(true);
    expect(window.location.search).toBe("?section=dataConnection&projectId=official-demo-project");
    expect(window.location.search).not.toContain("sourceId=");
    expect(lastSelection(onSelect)).toBeNull();
  });

  it("clears the in-memory source route when opening the source catalog", () => {
    window.history.replaceState(null, "", "/foundry/?section=dataConnection&sourceId=source-windchill-wrs-core&sourceTab=editSyncs&projectId=official-demo-project");
    const onSelect = vi.fn();
    const hook = renderHook(() => useDataConnectionWorkbenchController({
      currentProjectId: "official-demo-project",
      dataConnection: registry,
      i18n: createI18n("en-US"),
      onSourceOpened: vi.fn(),
      onSelect,
      query: ""
    }));

    act(() => hook.current.openSourceCatalog());

    expect(hook.current.routeSource).toBeNull();
    expect(hook.current.isSourceCatalogSurface).toBe(true);
    expect(window.location.search).toBe("?section=dataConnection&projectId=official-demo-project&sourceCatalog=true");
  });

  it("restores the source catalog directly from its route", () => {
    window.history.replaceState(null, "", "/foundry/?section=dataConnection&projectId=official-demo-project&sourceCatalog=true");
    const hook = renderHook(() => useDataConnectionWorkbenchController({
      currentProjectId: "official-demo-project",
      dataConnection: registry,
      i18n: createI18n("en-US"),
      onSourceOpened: vi.fn(),
      onSelect: vi.fn(),
      query: ""
    }));

    expect(hook.current.isSourceCatalogSurface).toBe(true);
    expect(hook.current.isSourceHomeSurface).toBe(false);
  });

  it("does not auto-open the only source when no source route is present", () => {
    window.history.replaceState(null, "", "/foundry/?section=dataConnection&projectId=official-demo-project");
    const onSelect = vi.fn();
    const singleSourceRegistry = {
      ...registry,
      summary: {
        ...registry.summary,
        sources: 1,
        syncs: 1
      },
      sources: [registry.sources[0]!],
      syncs: [registry.syncs[0]!]
    } satisfies DataConnectionRegistryResponse;

    const hook = renderHook(() => useDataConnectionWorkbenchController({
      currentProjectId: "official-demo-project",
      dataConnection: singleSourceRegistry,
      i18n: createI18n("en-US"),
      onSourceOpened: vi.fn(),
      onSelect,
      query: ""
    }));

    expect(hook.current.isSourceHomeSurface).toBe(true);
    expect(hook.current.isLiveSourceSurface).toBe(false);
    expect(hook.current.liveSource).toBeNull();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("writes a source detail route when opening a source from the home page", () => {
    window.history.replaceState(null, "", "/foundry/?section=dataConnection");
    const onSelect = vi.fn();

    const hook = renderHook(() => useDataConnectionWorkbenchController({
      currentProjectId: "official-demo-project",
      dataConnection: registry,
      i18n: createI18n("en-US"),
      onSourceOpened: vi.fn(),
      onSelect,
      query: ""
    }));

    act(() => {
      hook.current.openLiveSource(registry.sources[0]!, "editSyncs");
    });

    expect(hook.current.isLiveSourceSurface).toBe(true);
    expect(window.location.search).toBe("?section=dataConnection&projectId=official-demo-project&sourceId=source-windchill-wrs-core&sourceTab=editSyncs");
  });

  it("updates the source detail route when changing live source tabs", () => {
    window.history.replaceState(null, "", "/foundry/?section=dataConnection&sourceId=source-windchill-wrs-core&sourceTab=editSyncs&syncId=sync-windchill-documents-content&projectId=official-demo-project");
    const onSelect = vi.fn();

    const hook = renderHook(() => useDataConnectionWorkbenchController({
      currentProjectId: "official-demo-project",
      dataConnection: registry,
      i18n: createI18n("en-US"),
      onSourceOpened: vi.fn(),
      onSelect,
      query: ""
    }));

    act(() => {
      hook.current.setSourceDetailTab("virtualTables");
    });

    expect(hook.current.sourceDetailTab).toBe("virtualTables");
    expect(window.location.search).toBe("?section=dataConnection&sourceId=source-windchill-wrs-core&sourceTab=virtualTables&projectId=official-demo-project");
    expect(window.location.search).not.toContain("syncId=");
  });
});

function renderHook<T>(useHook: () => T): HookResult<T> {
  const container = document.createElement("div");
  document.body.append(container);
  const root: Root = createRoot(container);
  let current: T | undefined;

  function TestComponent() {
    current = useHook();
    return null;
  }

  act(() => {
    root.render(<TestComponent />);
  });

  const hook = {
    get current() {
      if (current === undefined) throw new Error("Hook result was read before render.");
      return current;
    },
    unmount() {
      act(() => {
        root.unmount();
      });
      container.remove();
    }
  };
  mountedHooks.push(hook);
  return hook;
}

function lastSelection(onSelect: ReturnType<typeof vi.fn>): Selection {
  return onSelect.mock.calls[onSelect.mock.calls.length - 1]?.[0] ?? null;
}

const pendingRegistry = {
  ok: true,
  kind: "data_connection_registry",
  generatedAt: "1970-01-01T00:00:00.000Z",
  version: "pending",
  summary: {
    sources: 0,
    syncs: 0,
    agents: 0,
    webhooks: 0,
    ready: 0,
    partial: 0,
    blocked: 0,
    planned: 0
  },
  sources: [],
  sourceInstances: [],
  sourceTypes: [],
  syncs: [],
  agents: [],
  webhooks: [],
  configuration: {
    configured: false,
    root: "",
    mode: "configuration_required",
    files: [],
    validation: {
      ok: true,
      errors: [],
      warnings: []
    }
  },
  governance: {
    credentialStorage: "",
    writebackPolicy: "",
    audit: []
  },
  gaps: [],
  nextActions: []
} satisfies DataConnectionRegistryResponse;

const registry = {
  ok: true,
  kind: "data_connection_registry",
  generatedAt: "2026-06-29T00:00:00.000Z",
  version: "test",
  summary: {
    sources: 2,
    syncs: 2,
    agents: 0,
    webhooks: 0,
    ready: 2,
    partial: 0,
    blocked: 0,
    planned: 0
  },
  sources: [
    {
      id: "source-windchill-wrs-core",
      name: "Windchill WRS/OData",
      kind: "windchill_wrs",
      status: "ready",
      runtime: "external_http",
      system: "PTC Windchill",
      description: "Windchill source",
      owner: "platform",
      authMode: "basic",
      ontologyDataSources: [],
      capabilities: [],
      syncIds: ["sync-windchill-documents-content"],
      agentIds: [],
      webhookIds: [],
      health: {
        configured: true,
        diagnostics: []
      }
    },
    {
      id: "source-other",
      name: "Other source",
      kind: "postgresql",
      status: "ready",
      runtime: "postgres_client",
      system: "PostgreSQL",
      description: "Other source",
      owner: "platform",
      authMode: "local_runtime",
      ontologyDataSources: [],
      capabilities: [],
      syncIds: ["sync-other-source"],
      agentIds: [],
      webhookIds: [],
      health: {
        configured: true,
        diagnostics: []
      }
    }
  ],
  sourceInstances: [],
  sourceTypes: [],
  syncs: [
    {
      id: "sync-windchill-documents-content",
      sourceId: "source-windchill-wrs-core",
      name: "Windchill documents and content readiness",
      mode: "batch",
      status: "ready",
      target: "WTDocument metadata",
      description: "Document content readiness",
      schedule: "daily",
      rows: 42,
      tools: ["sync.run"],
      blockers: []
    },
    {
      id: "sync-other-source",
      sourceId: "source-other",
      name: "Other sync",
      mode: "batch",
      status: "ready",
      target: "Other dataset",
      description: "Other sync",
      schedule: "daily",
      rows: 7,
      tools: ["sync.run"],
      blockers: []
    }
  ],
  agents: [],
  webhooks: [],
  configuration: {
    configured: true,
    root: "config/data-connection",
    mode: "configured_overlay",
    files: [],
    validation: {
      ok: true,
      errors: [],
      warnings: []
    }
  },
  governance: {
    credentialStorage: "runtime",
    writebackPolicy: "reviewed",
    audit: []
  },
  gaps: [],
  nextActions: []
} satisfies DataConnectionRegistryResponse;
