// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { WorkshopRuntimeObject } from "../workshopTypes";
import { WorkshopMapWidget } from "./WorkshopMapWidget";

const { restoreMapOverlays } = vi.hoisted(() => ({
  restoreMapOverlays: vi.fn(async () => undefined)
}));
const { runWorkshopSearchAround } = vi.hoisted(() => ({
  runWorkshopSearchAround: vi.fn(async () => undefined)
}));

vi.mock("@blueprintjs/core", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  return {
    Button: ({
      active: _active,
      alignText: _alignText,
      children,
      fill: _fill,
      icon: _icon,
      intent: _intent,
      loading: _loading,
      minimal: _minimal,
      rightIcon: _rightIcon,
      small: _small,
      text,
      ...props
    }: Record<string, unknown>) => React.createElement(
      "button",
      props,
      children as React.ReactNode ?? text as React.ReactNode
    ),
    Checkbox: ({
      checked,
      className,
      labelElement,
      onChange
    }: {
      checked?: boolean;
      className?: string;
      labelElement?: React.ReactNode;
      onChange?: React.ChangeEventHandler<HTMLInputElement>;
    }) => React.createElement(
      "label",
      { className },
      React.createElement("input", { checked, onChange, type: "checkbox" }),
      labelElement
    ),
    Icon: ({ icon }: { icon: string }) => React.createElement("span", null, icon),
    HTMLSelect: ({ minimal: _minimal, options, ...props }: {
      minimal?: boolean;
      options: Array<{ label: string; value: number | string }>;
    } & React.SelectHTMLAttributes<HTMLSelectElement>) => React.createElement(
      "select",
      props,
      options.map((option) => React.createElement(
        "option",
        { key: option.value, value: option.value },
        option.label
      ))
    ),
    Popover: ({ children, content, isOpen }: {
      children: React.ReactNode;
      content: React.ReactNode;
      isOpen?: boolean;
    }) => React.createElement("div", null, children, isOpen ? content : null),
    Tag: ({
      children,
      intent: _intent,
      minimal: _minimal,
      ...props
    }: Record<string, unknown>) => React.createElement("span", props, children as React.ReactNode)
  };
});

vi.mock("../runtime/useWorkshopLocalMapObjectTiles", () => {
  const runtime = {
    canonicalObjectTypes: [{
      id: "Vessel",
      label: { default: "Vessel" },
      properties: [],
      spatial: {
        pointBindings: [],
        trackBindings: [{
          bindingId: "reported-track",
          latitudeTimeSeriesPropertyId: "trackLatitude",
          longitudeTimeSeriesPropertyId: "trackLongitude"
        }]
      }
    }],
    layers: [],
    styleLayers: [],
    explicitTileUnavailable: false,
    rendersTiles: false
  };
  return {
    useWorkshopLocalMapObjectTiles: () => runtime,
    workshopObjectRenderedLocalLayers: (layers: unknown) => layers
  };
});

vi.mock("../../map/runtime/hooks/useMapFunctionStyleRuntime", () => ({
  useMapFunctionStyleRuntime: () => ({
    candidates: [],
    valuesByLayerId: {},
    errorsByLayerId: {},
    pendingRequestCount: 0,
    resolveNumericDomain: vi.fn(async () => null)
  })
}));

vi.mock("../../map/runtime/hooks/useMapOverlays", () => {
  const controller = {
    available: [],
    error: null,
    loading: false,
    overlays: [],
    add: vi.fn(),
    remove: vi.fn(),
    restore: restoreMapOverlays,
    setOpacity: vi.fn(),
    toggle: vi.fn()
  };
  return { useMapOverlays: () => controller };
});

vi.mock("../runtime/useWorkshopMapSearchAround", () => ({
  useWorkshopMapSearchAround: ({ enabled }: { enabled: boolean }) => ({
    catalog: null,
    catalogLoading: false,
    error: null,
    functionCandidates: [],
    functionsLoading: false,
    loading: false,
    relationships: enabled ? [{}] : [],
    results: [],
    runFunction: vi.fn(async () => undefined),
    runRelationship: runWorkshopSearchAround
  })
}));

vi.mock("../../map/components/dialogs/MapDialogs", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  return {
    MapSearchAroundDialog: ({ isOpen, onRun, relatedLinks }: {
      isOpen: boolean;
      onRun: (relationship: unknown) => void;
      relatedLinks: unknown[];
    }) => isOpen ? React.createElement(
      "div",
      { onClick: (event: React.MouseEvent) => event.stopPropagation() },
      React.createElement(
        "button",
        { onClick: () => onRun(relatedLinks[0]) },
        "Run governed Search Around"
      )
    ) : null
  };
});

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of mounted.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  vi.unstubAllGlobals();
  restoreMapOverlays.mockClear();
  runWorkshopSearchAround.mockClear();
});

describe("Workshop map layer legend", () => {
  it("honors the configured initial collapse state and full panel size", () => {
    const point: WorkshopRuntimeObject = {
      id: "vessel-one",
      objectTypeId: "Vessel",
      title: "Vessel one",
      properties: { longitude: "103.8", latitude: "1.2" },
      createdAt: "2026-07-20T00:00:00.000Z"
    };
    const container = document.createElement("div");
    const root = createRoot(container);
    document.body.append(container);
    mounted.push({ container, root });

    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <WorkshopMapWidget
          onObjectSelect={() => undefined}
          runtimeObjects={[point]}
          widget={{
            id: "map",
            kind: "map",
            sectionId: "main",
            mapLongitudePropertyId: "longitude",
            mapLatitudePropertyId: "latitude",
            mapLegendCollapsed: true,
            mapLegendPanelSize: "full"
          }}
        />
      </I18nProvider>
    ));

    const legend = container.querySelector(".workshop-map-legend");
    expect(legend?.classList.contains("is-full")).toBe(true);
    expect(legend?.classList.contains("is-collapsed")).toBe(true);
    expect(legend?.querySelector("section")).toBeNull();
    const expand = container.querySelector<HTMLButtonElement>('button[aria-label="Expand legend"]');
    act(() => expand?.click());
    expect(legend?.classList.contains("is-collapsed")).toBe(false);
    expect(legend?.querySelector("section")).not.toBeNull();
  });

  it("toggles individual geometry displays without hiding the object layer", () => {
    const point: WorkshopRuntimeObject = {
      id: "vessel-one",
      objectTypeId: "Vessel",
      title: "Vessel one",
      properties: { longitude: "103.8", latitude: "1.2" },
      createdAt: "2026-07-20T00:00:00.000Z"
    };
    const container = document.createElement("div");
    const root = createRoot(container);
    document.body.append(container);
    mounted.push({ container, root });

    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <WorkshopMapWidget
          localLayers={[{
            id: "vessels",
            name: "Vessels",
            objectTypeId: "Vessel",
            inputObjectSetVariableId: "vessels",
            visible: true,
            locked: false,
            legendVisible: true,
            opacity: 0.5,
            color: "#137cbd",
            records: [point],
            selectedObjectIds: new Set(),
            displays: [{
              id: "position",
              kind: "point",
              longitudePropertyId: "longitude",
              latitudePropertyId: "latitude",
              legendVisible: true
            }],
            tileMembership: "unavailable"
          }]}
          onObjectSelect={() => undefined}
          runtimeObjects={[point]}
          widget={{ id: "map", kind: "map", sectionId: "main" }}
        />
      </I18nProvider>
    ));

    expect(container.querySelector(".workshop-map-preview")?.getAttribute(
      "data-visible-spatial-object-count"
    )).toBe("1");
    const geometry = container.querySelector<HTMLInputElement>(
      ".workshop-map-legend-display input[type='checkbox']"
    );
    expect(geometry?.checked).toBe(true);
    act(() => geometry?.click());
    expect(container.querySelector(".workshop-map-preview")?.getAttribute(
      "data-visible-spatial-object-count"
    )).toBe("0");
    const showAll = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "Show all"
    );
    act(() => showAll?.click());
    expect(container.querySelector(".workshop-map-preview")?.getAttribute(
      "data-visible-spatial-object-count"
    )).toBe("1");
  });

  it("describes value-driven color and size in the local legend", () => {
    const point: WorkshopRuntimeObject = {
      id: "vessel-one",
      objectTypeId: "Vessel",
      title: "Vessel one",
      properties: { longitude: "103.8", latitude: "1.2", speed: "20" },
      createdAt: "2026-07-20T00:00:00.000Z"
    };
    const container = document.createElement("div");
    const root = createRoot(container);
    document.body.append(container);
    mounted.push({ container, root });

    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <WorkshopMapWidget
          localLayers={[{
            id: "vessels",
            name: "Vessels",
            objectTypeId: "Vessel",
            inputObjectSetVariableId: "vessels",
            visible: true,
            locked: false,
            legendVisible: true,
            colorStyle: {
              mode: "continuous",
              propertyId: "speed",
              startColor: "#000000",
              endColor: "#ffffff"
            },
            color: "#137cbd",
            records: [point],
            selectedObjectIds: new Set(),
            displays: [{
              id: "position",
              kind: "point",
              longitudePropertyId: "longitude",
              latitudePropertyId: "latitude",
              sizeStyle: {
                mode: "property",
                valueSource: {
                  type: "function",
                  functionId: "risk-style",
                  version: "2.1.0",
                  objectInputId: "objects",
                  outputId: "riskByObject",
                  identityPath: "objectId"
                },
                mapping: "scaled"
              }
            }],
            tileMembership: "unavailable"
          }]}
          onObjectSelect={() => undefined}
          runtimeObjects={[point]}
          widget={{ id: "map", kind: "map", sectionId: "main" }}
        />
      </I18nProvider>
    ));

    expect(container.textContent).toContain("Marker colored by speed");
    expect(container.textContent).toContain("Marker sized by risk-style · 2.1.0");
    expect(container.querySelector<HTMLElement>(".workshop-map-legend-layer i")?.style.background)
      .toContain("linear-gradient");
  });

  it("honors the layers-panel switch and exposes a runtime basemap picker", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    document.body.append(container);
    mounted.push({ container, root });

    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <WorkshopMapWidget
          onObjectSelect={() => undefined}
          runtimeObjects={[]}
          widget={{
            id: "map",
            kind: "map",
            sectionId: "main",
            mapShowLayersPanel: false,
            mapShowBaseLayerPicker: true
          }}
        />
      </I18nProvider>
    ));

    expect(container.querySelector(".workshop-map-legend")).toBeNull();
    const picker = container.querySelector<HTMLSelectElement>(
      '.workshop-map-basemap-picker select[aria-label="Basemap mode"]'
    );
    expect(picker).not.toBeNull();
    expect(Array.from(picker?.options ?? []).map((option) => option.value)).toEqual([
      "osm_default",
      "custom_vector",
      "none"
    ]);
  });

  it("restores configured project Map Layer resources", async () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    document.body.append(container);
    mounted.push({ container, root });

    await act(async () => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <WorkshopMapWidget
          onObjectSelect={() => undefined}
          runtimeObjects={[]}
          sourceLineageProjectId="project"
          widget={{
            id: "map",
            kind: "map",
            sectionId: "main",
            mapOverlayLayers: [{
              resourceId: "traffic",
              visible: false,
              opacity: 0.45
            }]
          }}
        />
      </I18nProvider>
    ));

    expect(restoreMapOverlays).toHaveBeenCalledWith([{
      projectId: "project",
      resourceId: "traffic",
      visible: false,
      opacity: 0.45
    }], expect.any(AbortSignal));
  });

  it("embeds Timeline and clips track rendering at the selected time", () => {
    const first = "2026-01-01T00:00:00.000Z";
    const second = "2026-01-01T00:01:00.000Z";
    const tracked: WorkshopRuntimeObject = {
      id: "vessel-one",
      objectTypeId: "Vessel",
      title: "Vessel one",
      properties: {},
      timeSeries: { properties: {
        trackLatitude: [
          { timestamp: first, value: 1.2 },
          { timestamp: second, value: 1.3 }
        ],
        trackLongitude: [
          { timestamp: first, value: 103.8 },
          { timestamp: second, value: 103.9 }
        ]
      } },
      createdAt: first
    };
    const localLayers = [{
      id: "vessels",
      name: "Vessels",
      objectTypeId: "Vessel",
      inputObjectSetVariableId: "objects",
      visible: true,
      locked: false,
      legendVisible: true,
      color: "#2d72d2",
      records: [tracked],
      selectedObjectIds: new Set<string>(),
      displays: [{
        id: "line",
        kind: "track-line" as const,
        geometrySource: { type: "track" as const, bindingId: "reported-track" }
      }, {
        id: "breadcrumbs",
        kind: "track-breadcrumb" as const,
        geometrySource: { type: "track" as const, bindingId: "reported-track" }
      }],
      tileMembership: "unavailable" as const
    }];
    const container = document.createElement("div");
    const root = createRoot(container);
    document.body.append(container);
    mounted.push({ container, root });

    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <WorkshopMapWidget
          localLayers={localLayers}
          onObjectSelect={() => undefined}
          runtimeObjects={[tracked]}
          timeline={{ enabled: true, selectedTime: Date.parse(first) }}
          viewportFollowObjects={[tracked]}
          widget={{ id: "map", kind: "map", sectionId: "main" }}
        />
      </I18nProvider>
    ));

    expect(container.querySelector(".map-application__timeline")).not.toBeNull();
    expect(container.querySelectorAll(".map-application__timeline-track button.is-diamond")).toHaveLength(2);
    expect(container.querySelector(".workshop-map-preview")?.getAttribute(
      "data-visible-spatial-object-count"
    )).toBe("1");
    expect(container.querySelector(".workshop-map-preview")?.getAttribute(
      "data-viewport-follow-count"
    )).toBe("1");
  });

  it("exposes application labels and resets object/link visibility controls", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    document.body.append(container);
    mounted.push({ container, root });

    const records: WorkshopRuntimeObject[] = [{
      id: "vessel-one",
      objectTypeId: "Vessel",
      title: "Vessel one",
      properties: { longitude: "103.8", latitude: "1.2" },
      links: { vessel_port_call: ["call-one"] },
      createdAt: "2026-07-20T00:00:00.000Z"
    }, {
      id: "call-one",
      objectTypeId: "PortCall",
      title: "Call one",
      properties: { longitude: "103.9", latitude: "1.3" },
      createdAt: "2026-07-20T00:00:00.000Z"
    }];
    const onParentClick = vi.fn();
    const onSourceOpen = vi.fn();
    const onObjectsSelect = vi.fn();

    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <div onClick={onParentClick}>
          <WorkshopMapWidget
          linkDefinitions={[{ id: "vessel_port_call", fromObjectTypeId: "Vessel", toObjectTypeId: "PortCall" }]}
          objectTypeLabels={{ Vessel: "Vessels", PortCall: "Port calls" }}
          runtimeObjects={records}
          selectableObjectTypeId="Vessel"
          sourceLineageProjectId="project-maritime"
          sources={[{
            objectSetId: "set-vessels",
            label: "Vessels",
            operationalRole: "focus",
            objectTypeId: "Vessel",
            required: true,
            status: "available",
            history: {
              requestedAt: "2026-07-20T00:00:00.000Z",
              coverage: "available",
              snapshotId: "snapshot-vessels",
              snapshotIndexedAt: "2026-07-19T23:59:00.000Z",
              membershipVersion: "membership-v1",
              loadedMembers: 1,
              totalMembers: 1,
              present: 1,
              absent: 0,
              unknown: 0,
              page: { limit: 25, nextCursor: null }
            }
          }, {
            objectSetId: "set-evidence",
            label: "Evidence",
            required: false,
            status: "unavailable",
            diagnostic: "Historical frame is unavailable."
          }]}
          temporal={{
            mode: "historical",
            requestedAt: "2026-07-20T00:00:00.000Z",
            coverage: "partial",
            sources: 3,
            availableSources: 2,
            unavailableSources: 1,
            partialSources: 1,
            loadedMembers: 4,
            totalMembers: 5,
            present: 2,
            absent: 2,
            unknown: 1,
            truncatedSources: 1
          }}
          visibleLinkTypeIds={["vessel_port_call"]}
          widget={{
            id: "map",
            kind: "map",
            sectionId: "main",
            mapAdvancedSelectionEnabled: true,
            mapSearchAroundEnabled: true,
            mapShowSelectionPanel: true,
            mapTransitionToFullMapEnabled: true
          }}
          onObjectSelect={() => undefined}
          onObjectsSelect={onObjectsSelect}
          onSourceOpen={onSourceOpen}
          />
        </div>
      </I18nProvider>
    ));

    expect(container.textContent).toContain("Map layers");
    expect(container.textContent).toContain("Vessels");
    expect(container.textContent).toContain("Port calls");
    expect(container.textContent).toContain("vessel_port_call");
    expect(container.textContent).toContain("Open in full Map");
    const selectAll = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "Select all"
    );
    act(() => selectAll?.click());
    expect(onObjectsSelect).toHaveBeenCalledWith([
      expect.objectContaining({ id: "vessel-one", objectTypeId: "Vessel" })
    ]);
    expect(container.textContent).toContain("1 selected items");
    const searchAround = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "Search Around"
    );
    expect(searchAround?.disabled).toBe(false);
    act(() => searchAround?.click());
    const runSearchAround = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "Run governed Search Around"
    );
    act(() => runSearchAround?.click());
    expect(runWorkshopSearchAround).toHaveBeenCalledTimes(1);
    expect(container.querySelector(".workshop-map-observability")?.textContent).toContain("Sources 2/3");
    expect(container.querySelector(".workshop-map-observability")?.textContent).toContain("Present/absent/unknown 2/2/1");
    expect(container.querySelector(".workshop-map-observability")?.textContent).toContain("Spatial 2/2");
    const detailsButton = container.querySelector<HTMLButtonElement>('button[aria-label="Source details"]');
    act(() => detailsButton?.click());
    expect(onParentClick).not.toHaveBeenCalled();
    expect(detailsButton?.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelector(".workshop-map-source-details")?.textContent).toContain("snapshot-vessels");
    expect(container.querySelector(".workshop-map-source-details")?.textContent).toContain("membership-v1");
    expect(container.querySelector(".workshop-map-source-details")?.textContent).toContain("Historical frame is unavailable.");
    const openSource = container.querySelector<HTMLButtonElement>('button[aria-label="Open source in Workshop"]');
    act(() => openSource?.click());
    expect(onSourceOpen).toHaveBeenCalledWith(expect.objectContaining({ objectSetId: "set-vessels" }));
    expect(onParentClick).not.toHaveBeenCalled();
    const checkboxes = Array.from(container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
    expect(checkboxes).toHaveLength(3);
    expect(checkboxes.every((checkbox) => checkbox.checked)).toBe(true);

    act(() => checkboxes[0]?.click());
    expect(onParentClick).not.toHaveBeenCalled();
    expect(checkboxes[0]?.checked).toBe(false);
    expect(container.querySelector(".workshop-map-observability")?.textContent).toContain("Hidden 1");
    expect(container.querySelector(".workshop-map-observability")?.textContent).toContain("Relationships 0/1");
    const showAll = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Show all");
    act(() => showAll?.click());
    expect(Array.from(container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')).every((checkbox) => checkbox.checked)).toBe(true);
  });

  it("loads and renders project-scoped governed lineage for a runtime source", async () => {
    const source = {
      objectSetId: "set-vessels",
      label: "Vessels",
      required: true,
      status: "available" as const
    };
    const rootNode = {
      id: "saved_object_set:set-vessels",
      kind: "saved_object_set",
      sourceId: "set-vessels",
      label: "Vessels",
      source: "objects.saved-object-sets"
    };
    const objectTypeNode = {
      id: "ontology_object_type:Vessel",
      kind: "ontology_object_type",
      sourceId: "Vessel",
      label: "Vessel",
      icon: "cube",
      route: "/foundry/?section=ontology&projectId=project-maritime&objectTypeId=Vessel",
      source: "ontology.registry"
    };
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, nodes: [rootNode] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        ok: true,
        root: rootNode,
        lineage: [
          { node: rootNode, depth: 0, direction: "self", viaEdgeIds: [] },
          { node: objectTypeNode, depth: 1, direction: "upstream", viaEdgeIds: ["edge-bind"] }
        ],
        nodes: [rootNode, objectTypeNode],
        edges: [{ id: "edge-bind", from: rootNode.id, to: objectTypeNode.id, kind: "binds", source: "objects.saved-object-sets" }],
        provenance: { scope: "live" }
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        ok: true,
        root: rootNode,
        lineage: [{ node: rootNode, depth: 0, direction: "self", viaEdgeIds: [] }],
        nodes: [rootNode],
        edges: [],
        provenance: { scope: "live" }
      }), { status: 200 }))
    );
    const container = document.createElement("div");
    const root = createRoot(container);
    document.body.append(container);
    mounted.push({ container, root });

    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <WorkshopMapWidget
          runtimeObjects={[]}
          sources={[source]}
          sourceLineageProjectId="project-maritime"
          temporal={{
            mode: "historical",
            requestedAt: "2026-07-20T00:00:00.000Z",
            coverage: "available",
            sources: 1,
            availableSources: 1,
            unavailableSources: 0,
            partialSources: 0,
            loadedMembers: 0,
            totalMembers: 0,
            present: 0,
            absent: 0,
            unknown: 0,
            truncatedSources: 0
          }}
          widget={{ id: "map", kind: "map", sectionId: "main" }}
          onObjectSelect={() => undefined}
        />
      </I18nProvider>
    ));
    act(() => container.querySelector<HTMLButtonElement>('button[aria-label="Source details"]')?.click());
    await act(async () => {
      container.querySelector<HTMLButtonElement>('button[aria-label="Governance lineage"]')?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(container.querySelector(".workshop-map-source-lineage")?.textContent).toContain("Vessel");
    expect(container.querySelector(".workshop-map-source-lineage")?.textContent).toContain("ontology_object_type");
    expect(container.querySelector(".workshop-map-source-lineage")?.textContent).toContain("live");
    const openNode = container.querySelector<HTMLButtonElement>('button[aria-label="Open Vessel in its platform application"]');
    expect(openNode).not.toBeNull();
    act(() => openNode?.click());
    expect(window.location.search).toContain("section=ontology");
    expect(window.location.search).toContain("objectTypeId=Vessel");
  });
});
