// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DataConnectionConnectorObjectRef } from "#shared/data-connection";
import { createI18n } from "../../../../i18n";
import type { Source, Sync } from "../../domain/dataConnectionModel";
import type { ActiveSourceDetailPanelData } from "../../domain/dataConnectionPreviewModel";
import { useSourceLivePageController } from "./useSourceLivePageController";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const discoverDataConnectionSourceObjectsMock = vi.hoisted(() => vi.fn());
const loadDataConnectionProjectResourcesMock = vi.hoisted(() => vi.fn());
const loadDataConnectionSourceCredentialsMock = vi.hoisted(() => vi.fn());
const loadDataConnectionConnectorObjectSchemaMock = vi.hoisted(() => vi.fn());
const loadDataConnectionConnectorObjectPreviewMock = vi.hoisted(() => vi.fn());
const rotateDataConnectionSourceCredentialMock = vi.hoisted(() => vi.fn());
const saveDiscoveredDataConnectionSourceMock = vi.hoisted(() => vi.fn());

vi.mock("../services/dataConnectionClient", () => ({
  DATA_CONNECTION_SOURCE_RESOURCE_TYPE: "data-connection-source",
  discoverDataConnectionSourceObjects: discoverDataConnectionSourceObjectsMock,
  loadDataConnectionProjectResources: loadDataConnectionProjectResourcesMock,
  loadDataConnectionSourceCredentials: loadDataConnectionSourceCredentialsMock,
  loadDataConnectionConnectorObjectSchema: loadDataConnectionConnectorObjectSchemaMock,
  loadDataConnectionConnectorObjectPreview: loadDataConnectionConnectorObjectPreviewMock,
  rotateDataConnectionSourceCredential: rotateDataConnectionSourceCredentialMock,
  saveDiscoveredDataConnectionSource: saveDiscoveredDataConnectionSourceMock
}));

type HookResult<T> = {
  readonly current: T;
  rerender: () => void;
  unmount: () => void;
};

const mountedHooks: Array<{ unmount: () => void }> = [];

beforeEach(() => {
  loadDataConnectionProjectResourcesMock.mockResolvedValue({
    ok: true,
    kind: "platform_project_resources",
    generatedAt: "2026-06-27T00:00:00.000Z",
    items: [], page: { limit: 100, nextCursor: null }
  });
});

afterEach(() => {
  for (const hook of mountedHooks.splice(0)) hook.unmount();
  vi.clearAllMocks();
});

function mockEmptyCredentials() {
  loadDataConnectionSourceCredentialsMock.mockResolvedValue({
    ok: true,
    kind: "data_connection_source_credentials",
    generatedAt: "2026-06-19T00:00:00.000Z",
    credentials: [],
    summary: {
      total: 0,
      required: 0,
      configured: 0,
      missing: 0,
      rotationDue: 0,
      expired: 0
    }
  });
}

describe("useSourceLivePageController", () => {
  it("does not discover or preview objects while a Windchill source is blocked", async () => {
    const i18n = createI18n("en-US");
    const source = {
      ...windchillSourceWithStaleCodebeamerRef(),
      status: "blocked",
      health: {
        configured: true,
        summary: "Windchill connection refused.",
        diagnostics: ["Windchill connection refused."]
      }
    } satisfies Source;
    mockEmptyCredentials();

    const hook = renderHook(() => useSourceLivePageController({
      i18n,
      preview: null,
      projectId: "demo-manufacturing-ops",
      source,
      sourceDetail: emptySourceDetail(),
      sourceDetailTab: "exploreSource"
    }));

    await waitFor(() => hook.current.resourceDiscoveryLoading === false);
    expect(hook.current.sourceExploreBlocker).toBe("Windchill connection refused.");
    expect(discoverDataConnectionSourceObjectsMock).not.toHaveBeenCalled();
    expect(loadDataConnectionConnectorObjectSchemaMock).not.toHaveBeenCalled();
    expect(loadDataConnectionConnectorObjectPreviewMock).not.toHaveBeenCalled();
  });

  it("keeps verified Windchill domains discoverable while source coverage is partial", async () => {
    const i18n = createI18n("en-US");
    const source = {
      ...windchillSourceWithStaleCodebeamerRef(),
      status: "partial",
      health: {
        configured: true,
        summary: "Six domains verified with partial entity coverage.",
        diagnostics: []
      }
    } satisfies Source;
    mockEmptyCredentials();
    discoverDataConnectionSourceObjectsMock.mockResolvedValue({
      ok: true,
      sources: [windchillObjectRef("domain:DataAdmin", "DataAdmin", "windchill_wrs_domain", "sync-windchill-data-admin")]
    });
    loadDataConnectionConnectorObjectSchemaMock.mockResolvedValue({ ok: true, fields: [] });
    loadDataConnectionConnectorObjectPreviewMock.mockResolvedValue({ ok: true, fields: [], rows: [], rowCount: 0 });

    const hook = renderHook(() => useSourceLivePageController({
      i18n,
      preview: null,
      projectId: "demo-manufacturing-ops",
      source,
      sourceDetail: emptySourceDetail(),
      sourceDetailTab: "exploreSource"
    }));

    await waitFor(() => discoverDataConnectionSourceObjectsMock.mock.calls.length === 1);
    expect(hook.current.sourceExploreBlocker).toBeNull();
    expect(discoverDataConnectionSourceObjectsMock).toHaveBeenCalledWith({
      projectId: "demo-manufacturing-ops",
      sourceId: source.id,
      sourceTypeId: "windchill-wrs",
      limit: 50
    });
  });

  it("shows saved Codebeamer sources with the full connector-discovered sync scope", async () => {
    const i18n = createI18n("en-US");
    const source = codebeamerSource();
    const sourceDetail = emptySourceDetail();
    mockEmptyCredentials();
    discoverDataConnectionSourceObjectsMock.mockResolvedValue({
      ok: true,
      sources: [
        codebeamerObjectRef("tracker:3253", "System Requirements"),
        codebeamerObjectRef("tracker:4322", "Raw Requirements")
      ]
    });
    loadDataConnectionConnectorObjectSchemaMock.mockResolvedValue({
      ok: true,
      fields: [{ name: "Item ID", type: "CHAR", origin: "Codebeamer", linked: 1 }]
    });
    loadDataConnectionConnectorObjectPreviewMock.mockResolvedValue({
      ok: true,
      fields: [{ name: "Item ID", type: "CHAR", origin: "Codebeamer", linked: 1 }],
      rows: [["3253-1"]],
      rowCount: 1
    });

    const hook = renderHook(() => useSourceLivePageController({
      i18n,
      preview: null,
      projectId: "demo-manufacturing-ops",
      source,
      sourceDetail,
      sourceDetailTab: "exploreSource"
    }));

    await waitFor(() => hook.current.visibleResources.length === 2);

    expect(discoverDataConnectionSourceObjectsMock).toHaveBeenCalledWith({
      projectId: "demo-manufacturing-ops",
      sourceId: "data-connection-codebeamer-rest-tracker:3253",
      sourceTypeId: "codebeamer-rest",
      limit: 50
    });
    expect(hook.current.visibleResources.map((resource) => resource.objectRef)).toEqual(["tracker:3253", "tracker:4322"]);
    expect(loadDataConnectionConnectorObjectSchemaMock).toHaveBeenCalledWith({
      objectRef: "tracker:3253",
      projectId: "demo-manufacturing-ops",
      sourceId: "data-connection-codebeamer-rest-tracker:3253",
      sourceTypeId: "codebeamer-rest"
    });
    await waitFor(() => hook.current.resourcePreview?.rowCount === 1);
    expect(hook.current.resourcePreview?.fields).toMatchObject([{ name: "Item ID", type: "CHAR" }]);
    expect(hook.current.resourcePreview?.rows).toEqual([["3253-1"]]);
  });

  it("discovers and previews open-source CAD drawings", async () => {
    const i18n = createI18n("en-US");
    const source = cadSource();
    mockEmptyCredentials();
    discoverDataConnectionSourceObjectsMock.mockResolvedValue({
      ok: true,
      sources: [cadObjectRef("drawing:sample:table:drawings", "sample.dxf")]
    });
    loadDataConnectionConnectorObjectSchemaMock.mockResolvedValue({
      ok: true,
      fields: [{ name: "drawing_name", type: "string", origin: "CAD", linked: 1 }]
    });
    loadDataConnectionConnectorObjectPreviewMock.mockResolvedValue({
      ok: true,
      fields: [{ name: "drawing_name", type: "string", origin: "CAD", linked: 1 }],
      rows: [["sample.dxf"]],
      rowCount: 1
    });

    const hook = renderHook(() => useSourceLivePageController({
      i18n,
      preview: null,
      projectId: "project-item-b671ef9a",
      source,
      sourceDetail: emptySourceDetail(),
      sourceDetailTab: "exploreSource"
    }));

    await waitFor(() => hook.current.visibleResources.length === 1);

    expect(discoverDataConnectionSourceObjectsMock).toHaveBeenCalledWith({
      projectId: "project-item-b671ef9a",
      sourceId: source.id,
      sourceTypeId: "cad-drawing-open-source",
      limit: 50
    });
    expect(hook.current.visibleResources.map((resource) => resource.objectRef)).toEqual([
      "drawing:sample:table:drawings"
    ]);
    expect(loadDataConnectionConnectorObjectSchemaMock).toHaveBeenCalledWith({
      objectRef: "drawing:sample:table:drawings",
      projectId: "project-item-b671ef9a",
      sourceId: source.id,
      sourceTypeId: "cad-drawing-open-source"
    });
    await waitFor(() => hook.current.resourcePreview?.rowCount === 1);
    expect(hook.current.resourcePreview?.rows).toEqual([["sample.dxf"]]);
  });

  it("does not request an object preview when its authoritative schema fails", async () => {
    const i18n = createI18n("en-US");
    const source = codebeamerSource();
    mockEmptyCredentials();
    discoverDataConnectionSourceObjectsMock.mockResolvedValue({
      ok: true,
      sources: [codebeamerObjectRef("tracker:3253", "System Requirements")]
    });
    loadDataConnectionConnectorObjectSchemaMock.mockRejectedValue(new Error("schema unavailable"));

    const hook = renderHook(() => useSourceLivePageController({
      i18n,
      preview: null,
      projectId: "demo-manufacturing-ops",
      source,
      sourceDetail: emptySourceDetail(),
      sourceDetailTab: "exploreSource"
    }));

    await waitFor(() => hook.current.resourcePreviewFailed);
    expect(hook.current.resourcePreview).toBeNull();
    expect(loadDataConnectionConnectorObjectPreviewMock).not.toHaveBeenCalled();
  });

  it("exposes discovery failure instead of projecting saved object refs as live resources", async () => {
    const i18n = createI18n("en-US");
    const source = codebeamerSource();
    mockEmptyCredentials();
    discoverDataConnectionSourceObjectsMock.mockRejectedValue(new Error("discovery unavailable"));

    const hook = renderHook(() => useSourceLivePageController({
      i18n,
      preview: null,
      projectId: "demo-manufacturing-ops",
      source,
      sourceDetail: emptySourceDetail(),
      sourceDetailTab: "exploreSource"
    }));

    await waitFor(() => hook.current.resourceDiscoveryFailed);
    expect(hook.current.resourceDiscoveryLoading).toBe(false);
    expect(hook.current.visibleResources).toEqual([]);
    expect(loadDataConnectionConnectorObjectSchemaMock).not.toHaveBeenCalled();
    expect(loadDataConnectionConnectorObjectPreviewMock).not.toHaveBeenCalled();
  });

  it("loads and rotates source credentials without retaining the submitted secret value", async () => {
    const i18n = createI18n("en-US");
    const source = codebeamerSource();
    const sourceDetail = emptySourceDetail();
    discoverDataConnectionSourceObjectsMock.mockResolvedValue({ ok: true, sources: [] });
    loadDataConnectionSourceCredentialsMock.mockResolvedValue({
      ok: false,
      kind: "data_connection_source_credentials",
      generatedAt: "2026-06-19T00:00:00.000Z",
      credentials: [{
        credentialId: "data-connection:project:demo-manufacturing-ops:source:data-connection-codebeamer-rest-tracker:3253:credential",
        sourceId: source.id,
        sourceName: source.name,
        projectId: "demo-manufacturing-ops",
        authMode: "basic",
        required: true,
        status: "missing",
        secretRef: {
          kind: "platform_secret_ref",
          scope: "platform",
          purpose: "data_connection_credential",
          ref: "data-connection:project:demo-manufacturing-ops:source:data-connection-codebeamer-rest-tracker:3253:credential",
          status: "missing"
        },
        diagnostics: ["Store a source-scoped credential in the platform secret boundary before live execution."],
        generatedAt: "2026-06-19T00:00:00.000Z"
      }],
      summary: {
        total: 1,
        required: 1,
        configured: 0,
        missing: 1,
        rotationDue: 0,
        expired: 0
      }
    });
    rotateDataConnectionSourceCredentialMock.mockResolvedValue({
      ok: true,
      kind: "data_connection_source_credential_rotate",
      generatedAt: "2026-06-19T00:01:00.000Z",
      credential: {
        credentialId: "data-connection:project:demo-manufacturing-ops:source:data-connection-codebeamer-rest-tracker:3253:credential",
        sourceId: source.id,
        sourceName: source.name,
        projectId: "demo-manufacturing-ops",
        authMode: "basic",
        required: true,
        status: "configured",
        secretRef: {
          kind: "platform_secret_ref",
          scope: "platform",
          purpose: "data_connection_credential",
          ref: "data-connection:project:demo-manufacturing-ops:source:data-connection-codebeamer-rest-tracker:3253:credential",
          status: "configured",
          updatedAt: "2026-06-19T00:01:00.000Z"
        },
        diagnostics: ["Credential metadata is configured in the platform secret boundary."],
        generatedAt: "2026-06-19T00:01:00.000Z"
      }
    });

    const hook = renderHook(() => useSourceLivePageController({
      i18n,
      preview: null,
      projectId: "demo-manufacturing-ops",
      source,
      sourceDetail,
      sourceDetailTab: "overview"
    }));

    await waitFor(() => hook.current.sourceCredential?.status === "missing");
    act(() => {
      hook.current.setSourceCredentialValue("live-secret");
    });
    await act(async () => {
      hook.current.rotateSourceCredential();
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    });

    expect(rotateDataConnectionSourceCredentialMock).toHaveBeenCalledWith({
      projectId: "demo-manufacturing-ops",
      sourceId: source.id,
      value: "live-secret",
      label: "System Requirements credential",
      rotationIntervalDays: undefined
    });
    expect(hook.current.sourceCredential?.status).toBe("configured");
    expect(hook.current.sourceCredentialValue).toBe("");
  });

  it("runs a real connector sync with selected object refs when creating selected syncs", async () => {
    const i18n = createI18n("en-US");
    const source = codebeamerSource();
    const sourceDetail = {
      ...emptySourceDetail(),
      syncs: [{
        id: "sync-codebeamer-tracker-items",
        name: "Codebeamer tracker item preview",
        description: "Preview Codebeamer tracker items.",
        sourceId: source.id,
        sourceName: source.name,
        status: "ready" as const,
        mode: "batch" as const,
        target: "Tracker item snapshots",
        schedule: "manual" as const,
        blockers: [],
        tools: [],
        toolNames: [],
        objectRefs: ["tracker:3253"]
      }]
    };
    mockEmptyCredentials();
    discoverDataConnectionSourceObjectsMock.mockResolvedValue({
      ok: true,
      sources: [
        codebeamerObjectRef("tracker:3253", "System Requirements"),
        codebeamerObjectRef("tracker:4322", "Raw Requirements")
      ]
    });
    loadDataConnectionConnectorObjectSchemaMock.mockResolvedValue({
      ok: true,
      fields: [{ name: "Item ID", type: "CHAR", origin: "Codebeamer", linked: 1 }]
    });
    loadDataConnectionConnectorObjectPreviewMock.mockResolvedValue({
      ok: true,
      fields: [{ name: "Item ID", type: "CHAR", origin: "Codebeamer", linked: 1 }],
      rows: [["3253-1"]],
      rowCount: 1
    });
    saveDiscoveredDataConnectionSourceMock.mockResolvedValue({ ok: true });
    const onRunSync = vi.fn(async () => true);

    const hook = renderHook(() => useSourceLivePageController({
      i18n,
      preview: null,
      projectId: "demo-manufacturing-ops",
      source,
      sourceDetail,
      sourceDetailTab: "exploreSource",
      onRunSync
    }));

    await waitFor(() => hook.current.visibleResources.length === 2);
    act(() => {
      hook.current.toggleResource(hook.current.visibleResources[0]!);
      hook.current.toggleResource(hook.current.visibleResources[1]!);
    });
    await act(async () => {
      hook.current.runSelectedResourceSyncs();
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    });

    expect(saveDiscoveredDataConnectionSourceMock).toHaveBeenCalledTimes(1);
    expect(saveDiscoveredDataConnectionSourceMock).toHaveBeenCalledWith({
      projectId: "demo-manufacturing-ops",
      source: codebeamerObjectRef("tracker:4322", "Raw Requirements"),
      sourceId: "data-connection-codebeamer-rest-tracker:3253",
      sourceTypeId: "codebeamer-rest"
    });
    expect(onRunSync).toHaveBeenCalledWith(sourceDetail.syncs[0], {
      objectRefs: ["tracker:3253", "tracker:4322"]
    });
    expect(hook.current.selectedSyncContracts).toEqual([{
      id: "sync-codebeamer-tracker-items",
      name: "Codebeamer tracker item preview",
      target: "Tracker item snapshots"
    }]);
    expect(hook.current.selectedSyncRunSummary).toEqual({ blocked: 0, completed: 1 });
  });

  it("retains saved object state when the governed sync phase is blocked", async () => {
    const i18n = createI18n("en-US");
    let source = codebeamerSource();
    const sourceDetail = {
      ...emptySourceDetail(),
      syncs: [projectedSync(source, "sync-codebeamer-tracker-items", "Tracker items")]
    };
    mockEmptyCredentials();
    discoverDataConnectionSourceObjectsMock.mockResolvedValue({
      ok: true,
      sources: [codebeamerObjectRef("tracker:4322", "Raw Requirements")]
    });
    loadDataConnectionConnectorObjectSchemaMock.mockResolvedValue({ ok: true, fields: [] });
    loadDataConnectionConnectorObjectPreviewMock.mockResolvedValue({ ok: true, fields: [], rows: [], rowCount: 0 });
    saveDiscoveredDataConnectionSourceMock.mockResolvedValue({ ok: true });
    const onRunSync = vi.fn(async () => false);
    const hook = renderHook(() => useSourceLivePageController({
      i18n,
      preview: null,
      projectId: "demo-manufacturing-ops",
      source,
      sourceDetail,
      sourceDetailTab: "exploreSource",
      onRunSync
    }));

    await waitFor(() => hook.current.visibleResources.length === 1);
    act(() => hook.current.toggleResource(hook.current.visibleResources[0]!));
    await act(async () => {
      hook.current.runSelectedResourceSyncs();
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    });

    expect(hook.current.savedResourceIds.has("tracker:4322")).toBe(true);
    expect(hook.current.selectedSyncRunSummary).toEqual({ blocked: 1, completed: 0 });
    expect(hook.current.selectedSyncRunFailed).toBe(false);

    source = { ...source, objectRefs: [...(source.objectRefs ?? []), "tracker:9999"] };
    hook.rerender();
    await waitFor(() => hook.current.savedResourceIds.has("tracker:9999"));
    expect(hook.current.selectedSyncRunSummary).toEqual({ blocked: 1, completed: 0 });
    expect(hook.current.syncPaneResources.map((resource) => resource.objectRef)).toEqual(["tracker:4322"]);
  });

  it("routes an authoritative discovered Windchill contract through governed execution when detail projection is absent", async () => {
    const i18n = createI18n("en-US");
    const source = windchillSourceWithStaleCodebeamerRef();
    mockEmptyCredentials();
    discoverDataConnectionSourceObjectsMock.mockResolvedValue({
      ok: true,
      sources: [
        windchillObjectRef("domain:ProdMgmt", "ProdMgmt domain", "windchill_wrs_domain", "sync-windchill-parts-bom"),
        windchillObjectRef("entityset:ProdMgmt/Parts", "Parts", "windchill_wrs_entity_set", "sync-windchill-parts-bom")
      ]
    });
    loadDataConnectionConnectorObjectSchemaMock.mockResolvedValue({
      ok: true,
      fields: [{ name: "Number", type: "CHAR", origin: "Windchill", linked: 1 }]
    });
    loadDataConnectionConnectorObjectPreviewMock.mockResolvedValue({
      ok: true,
      fields: [{ name: "Number", type: "CHAR", origin: "Windchill", linked: 1 }],
      rows: [["0000000001"]],
      rowCount: 1
    });
    saveDiscoveredDataConnectionSourceMock.mockResolvedValue({ ok: true });
    const onRunSync = vi.fn(async () => true);

    const hook = renderHook(() => useSourceLivePageController({
      i18n,
      preview: null,
      projectId: "demo-manufacturing-ops",
      source,
      sourceDetail: emptySourceDetail(),
      sourceDetailTab: "exploreSource",
      onRunSync
    }));

    await waitFor(() => hook.current.visibleResources.length === 2);
    const parts = hook.current.visibleResources.find((resource) => resource.objectRef === "entityset:ProdMgmt/Parts");
    expect(parts).toBeTruthy();
    act(() => {
      hook.current.toggleResource(parts!);
    });
    expect(hook.current.selectedSyncContracts).toEqual([{
      id: "sync-windchill-parts-bom",
      name: "sync-windchill-parts-bom",
      target: ""
    }]);
    await act(async () => {
      hook.current.runSelectedResourceSyncs();
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    });

    expect(onRunSync).toHaveBeenCalledWith(expect.objectContaining({
      connectorSyncId: "sync-windchill-parts-bom",
      sourceId: source.id
    }), {
      objectRefs: ["entityset:ProdMgmt/Parts"]
    });
    expect(saveDiscoveredDataConnectionSourceMock).toHaveBeenCalledTimes(1);
    expect(hook.current.selectedSyncRunSummary).toEqual({ blocked: 0, completed: 1 });
  });

  it("uses the discovered object sync contract instead of the unrelated saved root sync", async () => {
    const i18n = createI18n("en-US");
    const source = windchillSourceWithStaleCodebeamerRef();
    const sourceDetail = {
      ...emptySourceDetail(),
      syncs: [{
        id: "sync-windchill-wrs-coverage",
        name: "Windchill WRS coverage preview",
        description: "Preview Windchill WRS metadata.",
        sourceId: source.id,
        sourceName: source.name,
        status: "ready" as const,
        mode: "batch" as const,
        target: "Windchill WRS metadata and relationship coverage",
        schedule: "manual" as const,
        blockers: [],
        tools: [],
        toolNames: [],
        objectRefs: ["source-windchill-wrs-core"]
      }]
    };
    mockEmptyCredentials();
    discoverDataConnectionSourceObjectsMock.mockResolvedValue({
      ok: true,
      sources: [
        windchillObjectRef("domain:ProdMgmt", "ProdMgmt domain", "windchill_wrs_domain", "sync-windchill-parts-bom"),
        windchillObjectRef("entityset:ProdMgmt/Parts", "Parts", "windchill_wrs_entity_set", "sync-windchill-parts-bom")
      ]
    });
    loadDataConnectionConnectorObjectSchemaMock.mockResolvedValue({
      ok: true,
      fields: [{ name: "Number", type: "CHAR", origin: "Windchill", linked: 1 }]
    });
    loadDataConnectionConnectorObjectPreviewMock.mockResolvedValue({
      ok: true,
      fields: [{ name: "Number", type: "CHAR", origin: "Windchill", linked: 1 }],
      rows: [["0000000001"]],
      rowCount: 1
    });
    saveDiscoveredDataConnectionSourceMock.mockResolvedValue({ ok: true });
    const onRunSync = vi.fn(async () => true);

    const hook = renderHook(() => useSourceLivePageController({
      i18n,
      preview: null,
      projectId: "demo-manufacturing-ops",
      source,
      sourceDetail,
      sourceDetailTab: "exploreSource",
      onRunSync
    }));

    await waitFor(() => hook.current.visibleResources.length === 2);
    const parts = hook.current.visibleResources.find((resource) => resource.objectRef === "entityset:ProdMgmt/Parts");
    expect(parts).toBeTruthy();
    act(() => {
      hook.current.toggleResource(parts!);
    });
    await act(async () => {
      hook.current.runSelectedResourceSyncs();
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    });

    expect(onRunSync).toHaveBeenCalledWith(expect.objectContaining({
      connectorSyncId: "sync-windchill-parts-bom",
      sourceId: source.id
    }), {
      objectRefs: ["entityset:ProdMgmt/Parts"]
    });
    expect(saveDiscoveredDataConnectionSourceMock).toHaveBeenCalledTimes(1);
  });

  it("runs the distinct sync contracts declared for administration and principal objects", async () => {
    const i18n = createI18n("en-US");
    const source = windchillSourceWithStaleCodebeamerRef();
    mockEmptyCredentials();
    discoverDataConnectionSourceObjectsMock.mockResolvedValue({
      ok: true,
      sources: [
        windchillObjectRef("entityset:DataAdmin/Containers", "Containers", "windchill_wrs_entity_set", "sync-windchill-data-admin-metadata"),
        windchillObjectRef("entityset:PrincipalMgmt/Users", "Users", "windchill_wrs_entity_set", "sync-windchill-principal-directory")
      ]
    });
    loadDataConnectionConnectorObjectSchemaMock.mockResolvedValue({
      ok: true,
      fields: [{ name: "Name", type: "TEXT", origin: "Windchill", linked: 1 }]
    });
    loadDataConnectionConnectorObjectPreviewMock.mockResolvedValue({
      ok: true,
      fields: [{ name: "Name", type: "TEXT", origin: "Windchill", linked: 1 }],
      rows: [["Administrator"]],
      rowCount: 1
    });
    saveDiscoveredDataConnectionSourceMock.mockResolvedValue({ ok: true });
    const sourceDetail = {
      ...emptySourceDetail(),
      syncs: [
        projectedSync(source, "sync-windchill-data-admin-metadata", "Data administration metadata"),
        projectedSync(source, "sync-windchill-principal-directory", "Principal directory")
      ]
    };
    const onRunSync = vi.fn(async () => true);

    const hook = renderHook(() => useSourceLivePageController({
      i18n,
      preview: null,
      projectId: "demo-manufacturing-ops",
      source,
      sourceDetail,
      sourceDetailTab: "exploreSource",
      onRunSync
    }));

    await waitFor(() => hook.current.visibleResources.length === 2);
    for (const resource of hook.current.visibleResources) {
      act(() => {
        hook.current.toggleResource(resource);
      });
    }
    await act(async () => {
      hook.current.runSelectedResourceSyncs();
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    });

    expect(onRunSync).toHaveBeenNthCalledWith(1, sourceDetail.syncs[0], {
      objectRefs: ["entityset:DataAdmin/Containers"]
    });
    expect(onRunSync).toHaveBeenNthCalledWith(2, sourceDetail.syncs[1], {
      objectRefs: ["entityset:PrincipalMgmt/Users"]
    });
  });

  it("marks Windchill explorer rows saved from project Data Connection resources", async () => {
    const i18n = createI18n("en-US");
    const source = windchillSourceWithStaleCodebeamerRef();
    mockEmptyCredentials();
    discoverDataConnectionSourceObjectsMock.mockResolvedValue({
      ok: true,
      sources: [
        windchillObjectRef("entityset:PrincipalMgmt/Users", "Users", "windchill_wrs_entity_set", "sync-windchill-principal-directory"),
        windchillObjectRef("entityset:ProdMgmt/Parts", "Parts", "windchill_wrs_entity_set", "sync-windchill-parts-bom")
      ]
    });
    loadDataConnectionProjectResourcesMock.mockResolvedValue({
      ok: true,
      kind: "platform_project_resources",
      generatedAt: "2026-06-27T00:00:00.000Z",
      items: [{
        resourceId: "data-connection-demo-windchill-users",
        metadata: {
          dataConnection: {
            kind: "data_connection.discovered_source",
            sourceTypeId: "windchill-wrs",
            sourceId: "source-windchill-wrs-core",
            objectRef: "entityset:PrincipalMgmt/Users",
            syncIds: ["sync-windchill-principal-directory"],
            savedAt: "2026-06-27T00:00:00.000Z"
          }
        }
      }], page: { limit: 100, nextCursor: null }
    });
    loadDataConnectionConnectorObjectSchemaMock.mockResolvedValue({
      ok: true,
      fields: [{ name: "Name", type: "TEXT", origin: "Windchill", linked: 1 }]
    });
    loadDataConnectionConnectorObjectPreviewMock.mockResolvedValue({
      ok: true,
      fields: [{ name: "Name", type: "TEXT", origin: "Windchill", linked: 1 }],
      rows: [["Administrator"]],
      rowCount: 1
    });

    const hook = renderHook(() => useSourceLivePageController({
      i18n,
      preview: null,
      projectId: "demo-manufacturing-ops",
      source,
      sourceDetail: emptySourceDetail(),
      sourceDetailTab: "exploreSource"
    }));

    await waitFor(() => hook.current.savedResourceIds.has("entityset:PrincipalMgmt/Users"));

    expect(loadDataConnectionProjectResourcesMock).toHaveBeenCalledWith(
      "demo-manufacturing-ops",
      {
        resourceTypes: ["data-connection-source"],
        signal: expect.any(AbortSignal)
      }
    );
    expect(hook.current.visibleResources.map((resource) => resource.objectRef)).toEqual([
      "entityset:PrincipalMgmt/Users",
      "entityset:ProdMgmt/Parts"
    ]);
    expect(hook.current.savedResourceIds.has("entityset:ProdMgmt/Parts")).toBe(false);
  });

  it("does not let stale Codebeamer refs hide Windchill discovery results", async () => {
    const i18n = createI18n("en-US");
    const source = windchillSourceWithStaleCodebeamerRef();
    mockEmptyCredentials();
    discoverDataConnectionSourceObjectsMock.mockResolvedValue({
      ok: true,
      sources: [
        windchillObjectRef("domain:ProdMgmt", "ProdMgmt domain", "windchill_wrs_domain", "sync-windchill-parts-bom"),
        windchillObjectRef("entityset:ProdMgmt/Parts", "Parts", "windchill_wrs_entity_set", "sync-windchill-parts-bom")
      ]
    });
    loadDataConnectionConnectorObjectSchemaMock.mockResolvedValue({
      ok: true,
      fields: [{ name: "Number", type: "CHAR", origin: "Windchill", linked: 1 }]
    });
    loadDataConnectionConnectorObjectPreviewMock.mockResolvedValue({
      ok: true,
      fields: [{ name: "Number", type: "CHAR", origin: "Windchill", linked: 1 }],
      rows: [["0000000001"]],
      rowCount: 1
    });

    const hook = renderHook(() => useSourceLivePageController({
      i18n,
      preview: null,
      projectId: "demo-manufacturing-ops",
      source,
      sourceDetail: emptySourceDetail(),
      sourceDetailTab: "exploreSource"
    }));

    await waitFor(() => hook.current.visibleResources.length === 2);

    expect(discoverDataConnectionSourceObjectsMock).toHaveBeenCalledWith({
      projectId: "demo-manufacturing-ops",
      sourceId: "source-windchill-wrs-core",
      sourceTypeId: "windchill-wrs",
      limit: 50
    });
    expect(hook.current.visibleResources.map((resource) => resource.objectRef)).toEqual(["domain:ProdMgmt", "entityset:ProdMgmt/Parts"]);
    expect(hook.current.savedResourceIds.has("tracker:1176")).toBe(false);
    expect(loadDataConnectionConnectorObjectSchemaMock).toHaveBeenCalledWith({
      objectRef: "domain:ProdMgmt",
      projectId: "demo-manufacturing-ops",
      sourceId: "source-windchill-wrs-core",
      sourceTypeId: "windchill-wrs"
    });
  });

  it("detects saved Windchill sources even when the persisted kind is generic", async () => {
    const i18n = createI18n("en-US");
    const source: Source = {
      ...windchillSourceWithStaleCodebeamerRef(),
      id: "data-connection-ia2-bfe8-8b690afd62b6-windchill-wrs-source-windchill-wrs-core",
      kind: "data_connection.discovered_source",
      objectRefs: ["source-windchill-wrs-core"]
    };
    mockEmptyCredentials();
    discoverDataConnectionSourceObjectsMock.mockResolvedValue({
      ok: true,
      sources: [
        windchillObjectRef("domain:ProdMgmt", "ProdMgmt domain", "windchill_wrs_domain", "sync-windchill-parts-bom"),
        windchillObjectRef("entityset:ProdMgmt/Parts", "Parts", "windchill_wrs_entity_set", "sync-windchill-parts-bom")
      ]
    });
    loadDataConnectionConnectorObjectSchemaMock.mockResolvedValue({
      ok: true,
      fields: [{ name: "Number", type: "CHAR", origin: "Windchill", linked: 1 }]
    });
    loadDataConnectionConnectorObjectPreviewMock.mockResolvedValue({
      ok: true,
      fields: [{ name: "Number", type: "CHAR", origin: "Windchill", linked: 1 }],
      rows: [["0000000001"]],
      rowCount: 1
    });

    const hook = renderHook(() => useSourceLivePageController({
      i18n,
      preview: null,
      projectId: "ia2-bfe8-8b690afd62b6",
      source,
      sourceDetail: emptySourceDetail(),
      sourceDetailTab: "exploreSource"
    }));

    await waitFor(() => hook.current.visibleResources.length === 2);

    expect(discoverDataConnectionSourceObjectsMock).toHaveBeenCalledWith({
      projectId: "ia2-bfe8-8b690afd62b6",
      sourceId: "data-connection-ia2-bfe8-8b690afd62b6-windchill-wrs-source-windchill-wrs-core",
      sourceTypeId: "windchill-wrs",
      limit: 50
    });
    expect(hook.current.visibleResources.map((resource) => resource.objectRef)).toEqual([
      "domain:ProdMgmt",
      "entityset:ProdMgmt/Parts"
    ]);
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
    rerender() {
      act(() => {
        root.render(<TestComponent />);
      });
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

async function waitFor(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    });
    if (predicate()) return;
  }
  throw new Error("Timed out waiting for hook state.");
}

function codebeamerSource(): Source {
  return {
    id: "data-connection-codebeamer-rest-tracker:3253",
    name: "System Requirements",
    kind: "codebeamer-rest",
    status: "ready",
    runtime: "external_http",
    system: "PTC Codebeamer",
    description: "Saved Codebeamer tracker",
    owner: "platform",
    authMode: "basic",
    ontologyDataSources: [],
    capabilities: [],
    syncIds: ["data-connection-codebeamer-rest-tracker:3253:sync-codebeamer-tracker-items"],
    agentIds: [],
    webhookIds: [],
    objectRefs: ["tracker:3253"],
    health: {
      configured: true,
      lastCheckedAt: "2026-06-13T00:00:00.000Z",
      diagnostics: []
    }
  };
}

function cadSource(): Source {
  return {
    id: "data-connection-project-item-b671ef9a-source-cad",
    name: "工程造价项目案例 CAD 图纸源",
    kind: "cad-drawing-open-source",
    status: "ready",
    runtime: "external_http",
    system: "Open-source CAD drawings",
    description: "Saved CAD drawing source",
    owner: "platform",
    authMode: "local_runtime",
    ontologyDataSources: [],
    capabilities: [],
    syncIds: ["sync-cad-takeoff-extraction"],
    agentIds: [],
    webhookIds: [],
    objectRefs: [],
    health: {
      configured: true,
      lastCheckedAt: "2026-08-12T00:00:00.000Z",
      diagnostics: []
    }
  };
}

function cadObjectRef(objectRef: string, name: string): DataConnectionConnectorObjectRef {
  return {
    objectRef,
    syncId: "sync-cad-takeoff-extraction",
    name,
    type: "cad_drawing",
    path: `/${name}`,
    childCount: 8,
    metadata: { format: "dxf" }
  };
}

function codebeamerObjectRef(objectRef: string, name: string): DataConnectionConnectorObjectRef {
  return {
    objectRef,
    syncId: "sync-codebeamer-tracker-items",
    name,
    type: "tracker",
    path: `project:2 / ${name}`,
    childCount: 1,
    metadata: { trackerId: objectRef.replace(/^tracker:/, "") }
  };
}

function windchillSourceWithStaleCodebeamerRef(): Source {
  return {
    id: "source-windchill-wrs-core",
    name: "PTC Windchill WRS/OData",
    kind: "windchill-wrs",
    status: "ready",
    runtime: "external_http",
    system: "PTC Windchill",
    description: "Saved Windchill source",
    owner: "platform",
    authMode: "basic",
    ontologyDataSources: [],
    capabilities: [],
    syncIds: ["sync-windchill-wrs-coverage"],
    agentIds: [],
    webhookIds: [],
    objectRefs: ["tracker:1176"],
    health: {
      configured: true,
      lastCheckedAt: "2026-06-13T00:00:00.000Z",
      diagnostics: []
    }
  };
}

function windchillObjectRef(objectRef: string, name: string, type: string, syncId: string): DataConnectionConnectorObjectRef {
  return {
    objectRef,
    syncId,
    name,
    type,
    path: `/Windchill/servlet/odata/${objectRef.replace(/^(domain|entityset):/, "")}`,
    childCount: type === "windchill_wrs_domain" ? 1 : undefined,
    metadata: {}
  };
}

function projectedSync(source: Source, connectorSyncId: string, name: string): Sync {
  return {
    id: `projected:${connectorSyncId}`,
    connectorSyncId,
    sourceId: source.id,
    name,
    description: name,
    status: "ready",
    mode: "batch",
    target: name,
    schedule: "manual",
    blockers: [],
    tools: []
  };
}

function emptySourceDetail(): ActiveSourceDetailPanelData {
  return {
    source: null,
    syncs: [],
    agents: [],
    webhooks: [],
    rows: [],
    capabilities: [],
    ontologyDataSources: [],
    projectBindings: [],
    diagnostics: [],
    relationCount: 0
  };
}
