// @vitest-environment happy-dom

import { act } from "react";
import type { HTMLAttributes, ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { PlatformProjectResourceRecord, SectionId, Selection } from "../../../shared/types";
import { DatasetPreview } from "./DatasetPreviewApp";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  function Button(props: HTMLAttributes<HTMLButtonElement> & {
    icon?: string;
    minimal?: boolean;
    outlined?: boolean;
    rightIcon?: string;
    small?: boolean;
  }) {
    const { icon: _icon, minimal: _minimal, outlined: _outlined, rightIcon: _rightIcon, small: _small, children, ...buttonProps } = props;
    return <button {...buttonProps}>{children}</button>;
  }
  function Icon({ icon }: { icon: string }) {
    return <span>{icon}</span>;
  }
  function Callout({ children }: { children: ReactNode }) {
    return <section>{children}</section>;
  }
  function NonIdealState({ description, title }: { description?: ReactNode; title?: ReactNode }) {
    return <section><strong>{title}</strong><span>{description}</span></section>;
  }
  function Spinner() {
    return <span>spinner</span>;
  }
  function Tag({ children }: { children: ReactNode }) {
    return <span>{children}</span>;
  }
  return { Button, Callout, Icon, NonIdealState, Spinner, Tag };
});

const mountedRoots: Array<{ root: Root; container: HTMLDivElement }> = [];

afterEach(() => {
  window.history.replaceState(null, "", "/foundry/");
  vi.unstubAllGlobals();
  for (const { root, container } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("DatasetPreview", () => {
  it("keeps live health counters beside the dataset tabs and opens health", () => {
    const container = renderDatasetPreview(vi.fn());
    const tabs = container.querySelector(".dataset-preview-tabs");
    const status = container.querySelector(".dataset-preview-tab-status");
    const attention = container.querySelector<HTMLButtonElement>(".dataset-preview-status-pill.is-warning");

    expect(tabs?.contains(status)).toBe(true);
    expect(status?.querySelectorAll("button")).toHaveLength(2);
    expect(Array.from(status?.querySelectorAll("button") ?? []).map((button) => button.textContent?.match(/\d+/)?.[0])).toEqual(["2", "1"]);
    expect(container.textContent).not.toContain("master");
    expect(container.textContent).not.toContain("Notional data - Ontologized");
    expect(container.querySelector("[aria-label='Tag name']")).toBeNull();
    expect(container.querySelector("[aria-label='Key']")).toBeNull();
    expect(container.textContent).not.toContain("Enter a description...");
    expect(container.textContent).not.toContain("No monitors are configured for this resource.");

    act(() => attention?.dispatchEvent(new MouseEvent("click", { bubbles: true })));

    expect(container.querySelector(".dataset-preview-tab-list button.active")?.textContent).toBe("Health");
  });

  it("keeps decorative type icons out of column header names", () => {
    const container = renderDatasetPreview(vi.fn());
    const headers = Array.from(container.querySelectorAll<HTMLButtonElement>(".dataset-preview-column-header"));

    expect(headers.map((header) => header.getAttribute("aria-label"))).toEqual([
      "asset_id, string",
      "pressure_psi, integer"
    ]);
    expect(headers.map((header) => header.querySelector(".dataset-preview-column-type-icon")?.getAttribute("aria-hidden")))
      .toEqual(["true", "true"]);
  });

  it("hydrates a SQL table route target into a Dataset Preview selection", async () => {
    window.history.pushState({}, "", "/foundry/?section=datasetPreview&sqlTable=windchill_wrs_core_entityset_prodmgmt_parts");
    const onSelect = vi.fn();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe("/api/v1/sql-studio?projectId=project-a");
      return new Response(JSON.stringify({
        ok: true,
        kind: "sql_studio_workspace",
        generatedAt: "now",
        project: {
          id: "project-a",
          name: "Demo Project",
          path: "/Demo Project",
          owner: "platform"
        },
        folders: [{
          id: "raw_data",
          name: "raw_data",
          path: "/Demo Project/raw_data",
          tables: [{
            id: "windchill_wrs_core_entityset_prodmgmt_parts",
            name: "Windchill Parts",
            path: "/Demo Project/raw_data/windchill_wrs_core_entityset_prodmgmt_parts",
            folder: "raw_data",
            rid: "ri.foundry.main.dataset.windchill_wrs_core_entityset_prodmgmt_parts",
            columns: [
              { id: "Name", label: "Name", type: "string" },
              { id: "ModifiedAt", label: "ModifiedAt", type: "timestamp" }
            ],
            rows: [
              { Name: "WCAI Robotics Platform", ModifiedAt: "2026-06-15T04:23:28+08:00" }
            ],
            updatedAt: "2026-07-06T08:58:00.000Z",
            rowCount: 25,
            sizeLabel: "25 mirrored rows",
            updatedVia: "Data Connection mirror"
          }]
        }],
        worksheets: [],
        history: [],
        builds: [],
        lineage: { nodes: [], edges: [] }
      }), {
        headers: { "Content-Type": "application/json" },
        status: 200
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderDatasetPreview(onSelect, { selection: null });

    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith({
      type: "sqlStudioDataset",
      id: "windchill_wrs_core_entityset_prodmgmt_parts",
      payload: expect.objectContaining({
        name: "Windchill Parts",
        section: "datasetPreview",
        previewTable: {
          columns: [
            { id: "Name", label: "Name", type: "string" },
            { id: "ModifiedAt", label: "ModifiedAt", type: "timestamp" }
          ],
          rows: [
            { Name: "WCAI Robotics Platform", ModifiedAt: "2026-06-15T04:23:28+08:00" }
          ],
          totalRows: 25
        }
      })
    });
  });

  it("marks uploaded datasets as Agent Studio knowledge sources", async () => {
    const onSelect = vi.fn();
    const resource = datasetResource();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe("/api/v1/projects/project-a/resources/dataset-1");
      expect(init?.method).toBe("PATCH");
      const body = JSON.parse(String(init?.body));
      expect(body.metadata).toMatchObject({
        agentStudioKnowledgeSource: true,
        documentationTitle: "Equipment Dataset",
        documentationDescription: "Dataset documentation for Agent Studio."
      });
      expect(body.metadata.documentationBody).toContain("Columns: asset_id (string), pressure_psi (integer)");
      return new Response(JSON.stringify({
        ok: true,
        kind: "platform_project_resource",
        generatedAt: "now",
        resource: {
          ...resource,
          metadata: body.metadata
        }
      }), {
        headers: { "Content-Type": "application/json" },
        status: 200
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const container = renderDatasetPreview(onSelect);
    const allActions = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "All actions");
    expect(allActions).toBeTruthy();

    act(() => allActions?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    const addAction = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Add to Agent Studio"));
    expect(addAction).toBeTruthy();

    await act(async () => {
      addAction?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({
      payload: expect.objectContaining({
        metadata: expect.objectContaining({
          agentStudioKnowledgeSource: true
        })
      })
    }));
    expect(container.textContent).toContain("Dataset is available as an Agent Studio knowledge source.");
  });

  it("passes the current preview table when opening analysis from Dataset Preview", () => {
    const onNavigate = vi.fn();
    const onSelect = vi.fn();
    const container = renderDatasetPreview(onSelect, { onNavigate });

    const analyzeButton = container.querySelector<HTMLButtonElement>(".dataset-preview-action-analyze");
    expect(analyzeButton).toBeTruthy();

    act(() => analyzeButton?.dispatchEvent(new MouseEvent("click", { bubbles: true })));

    expect(onSelect).toHaveBeenCalledWith({
      type: "contourAnalysisDataset",
      id: "dataset-1",
      payload: expect.objectContaining({
        resource: expect.objectContaining({
          resourceId: "dataset-1"
        }),
        previewTable: {
          columns: [
            { id: "asset_id", label: "asset_id", type: "string" },
            { id: "pressure_psi", label: "pressure_psi", type: "integer" }
          ],
          rows: [
            { asset_id: "P-100", pressure_psi: "72" }
          ],
          totalRows: 1
        },
        source: "dataset-preview"
      })
    });
    expect(onNavigate).toHaveBeenCalledWith("analysis");
  });

  it("opens the embedded SQL console without leaving Dataset Preview", () => {
    const onNavigate = vi.fn();
    const onSelect = vi.fn();
    const container = renderDatasetPreview(onSelect, { onNavigate });

    const sqlButton = container.querySelector<HTMLButtonElement>(".dataset-preview-action-sql");
    expect(sqlButton).toBeTruthy();

    act(() => sqlButton?.dispatchEvent(new MouseEvent("click", { bubbles: true })));

    expect(onNavigate).not.toHaveBeenCalled();
    const sqlDock = container.querySelector<HTMLElement>(".dataset-preview-sql-dock");
    expect(sqlDock?.textContent).toContain("SQL console");
    expect(container.querySelector(".dataset-preview-sql-query")?.textContent).toContain("FROM `dataset-1`");

    const openStudioButton = Array.from(sqlDock?.querySelectorAll("button") ?? [])
      .find((button) => button.textContent?.includes("Open in SQL Studio"));
    expect(openStudioButton).toBeTruthy();

    act(() => openStudioButton?.dispatchEvent(new MouseEvent("click", { bubbles: true })));

    expect(onNavigate).toHaveBeenCalledWith("sqlStudio");
  });

  it("starts a Pipeline Builder handoff from the Create menu with the current dataset", () => {
    const onNavigate = vi.fn();
    const onSelect = vi.fn();
    const fullRid = "ri.foundry.main.dataset.windchill_wrs_core_entityset_prodmgmt_parts";
    const container = renderDatasetPreview(onSelect, {
      onNavigate,
      selection: {
        type: "dataset",
        id: "windchill_wrs_core_entityset_prodmgmt_parts",
        payload: {
          ...datasetResource(),
          resourceId: "windchill_wrs_core_entityset_prodmgmt_parts",
          name: "Windchill Parts",
          metadata: {
            dataConnectionSourceId: "source-windchill-wrs-core",
            dataConnectionTargetObjectTypeId: "entityset:ProdMgmt/Parts",
            datasetRid: fullRid,
            locationDisplay: "//Demo Project/raw_data/windchill_wrs_core_entityset_prodmgmt_parts",
            typeDisplay: "Dataset"
          },
          previewTable: {
            columns: [
              { id: "Name", label: "Name", type: "string" },
              { id: "Number", label: "Number", type: "string" }
            ],
            rows: [
              { Name: "WCAI Robotics Platform", Number: "WCAI-LIVE-20260614182835" }
            ],
            totalRows: 25
          }
        }
      } as Selection
    });

    const buildButton = container.querySelector<HTMLButtonElement>(".dataset-preview-action-build");
    expect(buildButton).toBeTruthy();
    expect(buildButton?.textContent).toContain("Create");
    expect(buildButton?.title).toBe("Create downstream resources from this dataset.");

    act(() => buildButton?.dispatchEvent(new MouseEvent("click", { bubbles: true })));

    const createPipelineButton = Array.from(container.querySelectorAll<HTMLButtonElement>(".dataset-preview-build-popover button"))
      .find((button) => button.textContent?.includes("Create new pipeline"));
    expect(createPipelineButton).toBeTruthy();
    expect(createPipelineButton?.disabled).toBe(false);

    act(() => createPipelineButton?.dispatchEvent(new MouseEvent("click", { bubbles: true })));

    expect(onSelect).toHaveBeenCalledWith({
      type: "pipelineDatasetHandoff",
      id: "dataset:project-a:windchill_wrs_core_entityset_prodmgmt_parts:Windchill Parts",
      displayId: "Windchill Parts",
      payload: expect.objectContaining({
        dataConnectionSourceId: "source-windchill-wrs-core",
        dataConnectionTargetObjectTypeId: "entityset:ProdMgmt/Parts",
        datasetName: "Windchill Parts",
        datasetRid: fullRid,
        location: "//Demo Project/raw_data/windchill_wrs_core_entityset_prodmgmt_parts",
        source: "dataset-preview",
        sourceResourceId: "windchill_wrs_core_entityset_prodmgmt_parts",
        sourceTitle: "Windchill Parts",
        table: {
          columns: [
            { id: "Name", label: "Name", type: "string" },
            { id: "Number", label: "Number", type: "string" }
          ],
          rows: [
            { Name: "WCAI Robotics Platform", Number: "WCAI-LIVE-20260614182835" }
          ],
          totalRows: 25
        }
      })
    });
    expect(onNavigate).toHaveBeenCalledWith("pipeline");
  });

  it("starts an object type handoff from the Create menu and preserves the create route", () => {
    window.history.pushState({}, "", "/foundry/?section=datasetPreview&sqlTable=windchill_wrs_core_entityset_prodmgmt_parts");
    const onNavigate = vi.fn();
    const onSelect = vi.fn();
    const container = renderDatasetPreview(onSelect, {
      onNavigate,
      selection: windchillPartsSelection()
    });

    const buildButton = container.querySelector<HTMLButtonElement>(".dataset-preview-action-build");
    expect(buildButton).toBeTruthy();

    act(() => buildButton?.dispatchEvent(new MouseEvent("click", { bubbles: true })));

    const createObjectButton = Array.from(container.querySelectorAll<HTMLButtonElement>(".dataset-preview-build-popover button"))
      .find((button) => button.textContent?.includes("Create object type"));
    expect(createObjectButton).toBeTruthy();

    act(() => createObjectButton?.dispatchEvent(new MouseEvent("click", { bubbles: true })));

    expect(new URL(window.location.href).searchParams.get("create")).toBe("objectType");
    expect(onNavigate).not.toHaveBeenCalled();
    expect(onSelect).toHaveBeenCalledWith({
      type: "datasetObjectCreateRequest",
      id: "windchill_wrs_core_entityset_prodmgmt_parts",
      payload: expect.objectContaining({
        datasource: expect.objectContaining({
          id: "dataset:project-a:windchill_wrs_core_entityset_prodmgmt_parts",
          name: "Windchill Parts"
        }),
        primaryKey: "Name",
        projectId: "project-a",
        resourceId: "windchill_wrs_core_entityset_prodmgmt_parts",
        title: "Windchill Parts"
      })
    });
  });

  it("restores an object type handoff from the Dataset Preview create route", () => {
    window.history.pushState({}, "", "/foundry/?section=datasetPreview&sqlTable=windchill_wrs_core_entityset_prodmgmt_parts&create=objectType");
    const onSelect = vi.fn();

    renderDatasetPreview(onSelect, {
      selection: windchillPartsSelection()
    });

    expect(onSelect).toHaveBeenCalledWith({
      type: "datasetObjectCreateRequest",
      id: "windchill_wrs_core_entityset_prodmgmt_parts",
      payload: expect.objectContaining({
        datasource: expect.objectContaining({
          id: "dataset:project-a:windchill_wrs_core_entityset_prodmgmt_parts",
          name: "Windchill Parts"
        }),
        columns: [
          { id: "Name", label: "Name", type: "string" },
          { id: "Number", label: "Number", type: "string" }
        ],
        projectId: "project-a",
        resourceId: "windchill_wrs_core_entityset_prodmgmt_parts",
        title: "Windchill Parts"
      })
    });
  });

  it("uses the full dataset RID from SQL Studio metadata in the preview surface", () => {
    const onNavigate = vi.fn();
    const onSelect = vi.fn();
    const fullRid = "ri.foundry.main.dataset.windchill_wrs_core_entityset_prodmgmt_parts";
    const container = renderDatasetPreview(onSelect, {
      onNavigate,
      selection: {
        type: "dataset",
        id: "windchill_wrs_core_entityset_prodmgmt_parts",
        payload: {
          ...datasetResource(),
          resourceId: "windchill_wrs_core_entityset_prodmgmt_parts",
          name: "Windchill Parts",
          metadata: {
            datasetRid: fullRid,
            typeDisplay: "Dataset"
          },
          previewTable: {
            columns: [
              { id: "Name", label: "Name", type: "string" }
            ],
            rows: [
              { Name: "WCAI Robotics Platform" }
            ],
            totalRows: 1
          }
        }
      } as Selection
    });

    expect(container.textContent).toContain(fullRid);

    const sqlButton = container.querySelector<HTMLButtonElement>(".dataset-preview-action-sql");
    expect(sqlButton).toBeTruthy();

    act(() => sqlButton?.dispatchEvent(new MouseEvent("click", { bubbles: true })));

    expect(container.querySelector(".dataset-preview-sql-query")?.textContent).toContain(`FROM \`${fullRid}\``);
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("shows Data Connection mirror provenance on the Details tab", () => {
    const container = renderDatasetPreview(vi.fn(), {
      selection: {
        type: "dataset",
        id: "windchill_wrs_core_entityset_prodmgmt_parts",
        payload: {
          ...datasetResource(),
          resourceId: "windchill_wrs_core_entityset_prodmgmt_parts",
          name: "Windchill Parts",
          metadata: {
            dataConnectionMirrorRows: 25,
            dataConnectionMirrorId: "source-mirror:project-demo-3149a44b:source-windchill-wrs-core:sync-windchill-parts-bom",
            dataConnectionLastRunId: "run-windchill-parts",
            dataConnectionCheckpointCursor: "2026-07-05T16:53:51.695Z",
            dataConnectionSourceId: "source-windchill-wrs-core",
            dataConnectionTargetObjectTypeId: "entityset:ProdMgmt/Parts",
            datasetRid: "ri.foundry.main.dataset.windchill_wrs_core_entityset_prodmgmt_parts",
            updatedViaDisplay: "Data Connection mirror"
          },
          previewTable: {
            columns: [
              { id: "Name", label: "Name", type: "string" }
            ],
            rows: [
              { Name: "WCAI Robotics Platform" }
            ],
            totalRows: 25
          }
        }
      } as Selection
    });

    const detailsButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Details");
    expect(detailsButton).toBeTruthy();

    act(() => detailsButton?.dispatchEvent(new MouseEvent("click", { bubbles: true })));

    expect(container.textContent).toContain("Data Connection sync");
    expect(container.textContent).toContain("source-windchill-wrs-core");
    expect(container.textContent).toContain("entityset:ProdMgmt/Parts");
    expect(container.textContent).toContain("run-windchill-parts");
    expect(container.textContent).toContain("2026-07-05T16:53:51.695Z");
    expect(container.textContent).toContain("source-mirror:project-demo-3149a44b");
    expect(container.textContent).toContain("Data Connection mirror");
    expect(container.textContent).toContain("25 mirrored rows");
  });

  it("shows governed SQL table metadata on the Details tab", () => {
    const resource = datasetResource();
    const container = renderDatasetPreview(vi.fn(), {
      selection: {
        type: "sqlStudioDataset",
        id: resource.resourceId,
        payload: {
          ...resource,
          resourceType: "dataset",
          metadata: {
            source: "sql-studio",
            sqlStudioWriteOrderDisplay: "DISTRIBUTED BY PARTITION · LOCALLY ORDERED BY status DESC",
            sqlStudioIdentifierFieldsDisplay: "id"
          },
          previewTable: {
            columns: [{ id: "id", label: "id", type: "string" }],
            rows: [{ id: "port-call-1" }],
            totalRows: 1
          }
        }
      } as Selection
    });

    const detailsButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Details");
    act(() => detailsButton?.dispatchEvent(new MouseEvent("click", { bubbles: true })));

    expect(container.textContent).toContain("Write order");
    expect(container.textContent).toContain("DISTRIBUTED BY PARTITION · LOCALLY ORDERED BY status DESC");
    expect(container.textContent).toContain("Identifier fields");
    expect(container.textContent).toContain("id");
  });

  it("loads persisted Data Connection runs on the History tab without synthesizing resource events", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe("/api/v1/data-connection/runs?limit=50&sourceId=source-windchill-wrs-core&syncId=sync-windchill-parts-bom&projectId=project-a");
      return new Response(JSON.stringify({
    ok: true,
    kind: "data_connection_sync_runs",
    generatedAt: "2026-07-12T02:46:09.000Z",
    root: "postgres://data-connection/runs",
    items: [{
            runId: "run-windchill-parts",
            projectId: "project-a",
            syncId: "sync-windchill-parts-bom",
            syncName: "Windchill parts and BOM",
            sourceId: "source-windchill-wrs-core",
            sourceName: "Windchill WRS/OData",
            status: "completed",
            mode: "incremental",
            target: "ontology/windchill",
            dryRun: false,
            rows: 25,
            startedAt: "2026-07-12T02:46:00.000Z",
            finishedAt: "2026-07-12T02:46:08.000Z",
            detail: "25 Windchill rows written to the governed mirror.",
            blockers: [],
            toolNames: []
        }],
    page: { limit: 50, nextCursor: null }
}), { headers: { "Content-Type": "application/json" }, status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const container = renderDatasetPreview(vi.fn(), {
      selection: {
        type: "dataset",
        id: "windchill_wrs_core_entityset_prodmgmt_parts",
        payload: {
          ...datasetResource(),
          resourceId: "windchill_wrs_core_entityset_prodmgmt_parts",
          name: "Windchill Parts",
          metadata: {
            dataConnectionMirrorRows: 25,
            dataConnectionCheckpointCursor: "2026-07-05T16:53:51.695Z",
            dataConnectionSourceId: "source-windchill-wrs-core",
            dataConnectionSyncId: "sync-windchill-parts-bom",
            dataConnectionTargetObjectTypeId: "entityset:ProdMgmt/Parts",
            datasetRid: "ri.foundry.main.dataset.windchill_wrs_core_entityset_prodmgmt_parts",
            updatedViaDisplay: "Data Connection mirror"
          },
          previewTable: {
            columns: [
              { id: "Name", label: "Name", type: "string" },
              { id: "_last_run_id", label: "_last_run_id", type: "string" },
              { id: "_updated_at", label: "_updated_at", type: "date" }
            ],
            rows: [
              {
                Name: "WCAI Robotics Platform",
                _last_run_id: "run-windchill-parts",
                _updated_at: "2026-07-05T09:17:00.000Z"
              }
            ],
            totalRows: 25
          }
        }
      } as Selection
    });

    const historyButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "History");
    expect(historyButton).toBeTruthy();

    await act(async () => {
      historyButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("Persisted sync runs associated with this dataset.");
    expect(container.textContent).toContain("Windchill parts and BOM");
    expect(container.textContent).toContain("25 mirrored rows");
    expect(container.textContent).toContain("Run transaction: run-windchill-parts");
    expect(container.textContent).not.toContain("Resource updated");
    expect(container.textContent).not.toContain("Files imported");
    expect(container.textContent).not.toContain("Resource created");
  });

  it("loads project SQL datasets and renders a real comparison summary", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe("/api/v1/sql-studio?projectId=project-a");
      return new Response(JSON.stringify({
        ok: true,
        kind: "sql_studio_workspace",
        generatedAt: "now",
        project: { id: "project-a", name: "Demo Project", path: "/Demo Project", owner: "platform" },
        folders: [{
          id: "raw_data",
          name: "raw_data",
          path: "/Demo Project/raw_data",
          tables: [{
            id: "windchill-parts-copy",
            name: "Windchill Parts copy",
            path: "/Demo Project/raw_data/windchill-parts-copy",
            folder: "raw_data",
            rid: "ri.foundry.main.dataset.windchill-parts-copy",
            columns: [
              { id: "_source_primary_key", label: "_source_primary_key", type: "string" },
              { id: "Name", label: "Name", type: "string" },
              { id: "State", label: "State", type: "string" },
              { id: "Version", label: "Version", type: "string" }
            ],
            rows: [{ _source_primary_key: "part:1", Name: "Part B", State: "Released", Version: "A" }],
            updatedAt: "2026-07-10T00:00:00.000Z",
            rowCount: 120,
            sizeLabel: "120 rows"
          }]
        }],
        worksheets: [],
        history: [],
        builds: [],
        lineage: { nodes: [], edges: [] }
      }), { headers: { "Content-Type": "application/json" }, status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const container = renderDatasetPreview(vi.fn(), {
      selection: {
        type: "dataset",
        id: "windchill-parts",
        payload: {
          ...datasetResource(),
          resourceId: "windchill-parts",
          name: "Windchill Parts",
          metadata: { datasetRid: "ri.foundry.main.dataset.windchill-parts" },
          previewTable: {
            columns: [
              { id: "_source_primary_key", label: "_source_primary_key", type: "string" },
              { id: "Name", label: "Name", type: "string" },
              { id: "State", label: "State", type: "string" }
            ],
            identityColumnId: "_source_primary_key",
            rows: [{ _source_primary_key: "part:1", Name: "Part A", State: "Released" }],
            totalRows: 25
          }
        }
      } as Selection
    });

    const compareButton = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "Compare");
    act(() => compareButton?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    });

    const comparisonSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Comparison dataset"]');
    expect(comparisonSelect).toBeTruthy();
    act(() => {
      if (comparisonSelect) comparisonSelect.value = "windchill-parts-copy";
      comparisonSelect?.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("Target row count120");
    expect(container.textContent).toContain("+95 rows from current");
    expect(container.textContent).toContain("1 added | 0 removed | 0 type changes");
    expect(container.textContent).toContain("1 rows compared across 3 shared columns");
    expect(container.textContent).toContain("Row differences");
    expect(container.textContent).toContain("Showing 1 of 1 changed rows");
    expect(container.textContent).toContain("Changed");
    expect(container.textContent).toContain("part:1");
    expect(container.textContent).toContain("Part A");
    expect(container.textContent).toContain("Part B");
  });

  it("labels the graph action as data lineage, clears SQL route focus, and opens Workflow Lineage", () => {
    window.history.pushState({}, "", "/foundry/?section=datasetPreview&sqlTable=windchill_wrs_core_entityset_prodmgmt_parts");
    const onNavigate = vi.fn();
    const onSelect = vi.fn();
    const container = renderDatasetPreview(onSelect, { onNavigate });

    const lineageButton = container.querySelector<HTMLButtonElement>(".dataset-preview-action-lineage");
    expect(lineageButton).toBeTruthy();
    expect(lineageButton?.textContent).toContain("Explore data lineage");

    act(() => lineageButton?.dispatchEvent(new MouseEvent("click", { bubbles: true })));

    expect(onSelect).toHaveBeenCalledWith({
      type: "codeLineageDataset",
      id: "dataset-1",
      payload: expect.objectContaining({
        resource: expect.objectContaining({
          resourceId: "dataset-1"
        }),
        previewTable: {
          columns: [
            { id: "asset_id", label: "asset_id", type: "string" },
            { id: "pressure_psi", label: "pressure_psi", type: "integer" }
          ],
          rows: [
            { asset_id: "P-100", pressure_psi: "72" }
          ],
          totalRows: 1
        },
        source: "dataset-preview"
      })
    });
    expect(onNavigate).toHaveBeenCalledWith("workflowLineage");
    expect(window.location.search).toBe("?section=datasetPreview");
  });

  it("fails closed for unsupported Virtual Table actions while keeping lineage available", () => {
    const container = renderDatasetPreview(vi.fn(), { selection: virtualTableSelection() });
    const allActions = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent === "All actions");
    expect(allActions).toBeTruthy();

    act(() => allActions?.dispatchEvent(new MouseEvent("click", { bubbles: true })));

    const actionButton = (label: string) => Array.from(container.querySelectorAll<HTMLButtonElement>(".dataset-preview-action-list button"))
      .find((button) => button.textContent?.includes(label));
    expect(actionButton("Open in SQL Studio")?.disabled).toBe(true);
    expect(actionButton("Analyze in Contour")?.disabled).toBe(true);
    expect(actionButton("Create new pipeline")?.disabled).toBe(true);
    expect(actionButton("Create object type")?.disabled).toBe(true);
    expect(actionButton("Download as CSV")?.disabled).toBe(true);
    expect(actionButton("Explore data lineage")?.disabled).toBe(false);
  });
});

function renderDatasetPreview(
  onSelect: (selection: Selection) => void,
  options: { onNavigate?: (section: SectionId) => void; selection?: Selection } = {}
): HTMLDivElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push({ root, container });
  act(() => {
    root.render(
      <I18nProvider value={createI18n("en-US")}>
        <DatasetPreview
          projectContext={{ id: "project-a", name: "Demo Project", type: "project" } as never}
          selection={options.selection === undefined ? {
            type: "dataset",
            id: "dataset-1",
            payload: {
              ...datasetResource(),
              previewTable: {
                columns: [
                  { id: "asset_id", label: "asset_id", type: "string" },
                  { id: "pressure_psi", label: "pressure_psi", type: "integer" }
                ],
                rows: [
                  { asset_id: "P-100", pressure_psi: "72" }
                ],
                totalRows: 1
              }
            }
          } as Selection : options.selection}
          onNavigate={options.onNavigate ?? (() => undefined)}
          onSelect={onSelect}
        />
      </I18nProvider>
    );
  });
  return container;
}

function windchillPartsSelection(): Selection {
  return {
    type: "dataset",
    id: "windchill_wrs_core_entityset_prodmgmt_parts",
    payload: {
      ...datasetResource(),
      resourceId: "windchill_wrs_core_entityset_prodmgmt_parts",
      name: "Windchill Parts",
      metadata: {
        dataConnectionSourceId: "source-windchill-wrs-core",
        dataConnectionTargetObjectTypeId: "entityset:ProdMgmt/Parts",
        datasetRid: "ri.foundry.main.dataset.windchill_wrs_core_entityset_prodmgmt_parts",
        locationDisplay: "//Demo Project/raw_data/windchill_wrs_core_entityset_prodmgmt_parts",
        typeDisplay: "Dataset"
      },
      previewTable: {
        columns: [
          { id: "Name", label: "Name", type: "string" },
          { id: "Number", label: "Number", type: "string" }
        ],
        rows: [
          { Name: "WCAI Robotics Platform", Number: "WCAI-LIVE-20260614182835" }
        ],
        totalRows: 25
      }
    }
  } as Selection;
}

function virtualTableSelection(): Selection {
  return {
    type: "dataset",
    id: "external-orders",
    payload: {
      resourceId: "external-orders",
      projectId: "project-a",
      name: "External orders",
      kind: "link",
      resourceType: "virtual-table",
      status: "active",
      icon: "panel-table",
      createdAt: "2026-06-17T00:00:00.000Z",
      createdBy: "admin",
      updatedAt: "2026-06-17T01:00:00.000Z",
      updatedBy: "admin",
      tags: ["virtual-table", "external"],
      section: "datasetPreview",
      metadata: {
        schema: [{ key: "order_id", label: "Order ID", type: "string" }],
        rowCount: 42,
        externalLocation: "s3://exports/governed/virtual/orders/part-00000.parquet",
        transactionType: "SNAPSHOT"
      }
    }
  } as Selection;
}

function datasetResource(): PlatformProjectResourceRecord {
  return {
    resourceId: "dataset-1",
    projectId: "project-a",
    name: "Equipment Dataset.csv",
    kind: "file",
    resourceType: "upload-files",
    status: "active",
    icon: "panel-table",
    createdAt: "2026-06-17T00:00:00.000Z",
    createdBy: "admin",
    updatedAt: "2026-06-17T01:00:00.000Z",
    updatedBy: "admin",
    tags: ["dataset"],
    section: "datasets",
    metadata: {}
  };
}
