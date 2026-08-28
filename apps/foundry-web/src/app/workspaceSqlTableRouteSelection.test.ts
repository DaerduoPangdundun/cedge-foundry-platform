import { describe, expect, it } from "vitest";
import type { SqlStudioTable } from "#shared/sql-studio";
import { workspaceSqlTableRouteSelection } from "./workspaceSqlTableRouteSelection";

describe("workspaceSqlTableRouteSelection", () => {
  it("creates an analysis selection from a routed SQL table", () => {
    const selection = workspaceSqlTableRouteSelection({
      now: () => "2026-07-08T08:00:00.000Z",
      projectId: "project-demo-3149a44b",
      section: "analysis",
      table: windchillPartsTable
    });

    expect(selection).toMatchObject({
      type: "contourAnalysisDataset",
      id: "windchill_wrs_core_entityset_prodmgmt_parts",
      payload: {
        requestedAt: "2026-07-08T08:00:00.000Z",
        source: "sql-table-route",
        resource: {
          resourceId: "windchill_wrs_core_entityset_prodmgmt_parts",
          name: "Windchill Parts",
          projectId: "project-demo-3149a44b",
          metadata: {
            datasetRid: "ri.foundry.main.dataset.windchill_wrs_core_entityset_prodmgmt_parts",
            dataConnectionSourceId: "source-windchill-wrs-core",
            dataConnectionTargetObjectTypeId: "entityset:ProdMgmt/Parts",
            updatedViaDisplay: "Data Connection mirror"
          }
        },
        previewTable: {
          totalRows: 25,
          rows: [{ Name: "WCAI Robotics Platform", Number: "WCAI-LIVE-20260614182835" }]
        }
      }
    });
  });

  it("creates a pipeline handoff selection from a routed SQL table", () => {
    const selection = workspaceSqlTableRouteSelection({
      now: () => "2026-07-08T08:00:00.000Z",
      projectId: "project-demo-3149a44b",
      section: "pipeline",
      table: windchillPartsTable
    });

    expect(selection).toMatchObject({
      type: "pipelineDatasetHandoff",
      id: "dataset:project-demo-3149a44b:windchill_wrs_core_entityset_prodmgmt_parts:Windchill Parts",
      payload: {
        createdAt: "2026-07-08T08:00:00.000Z",
        dataConnectionSourceId: "source-windchill-wrs-core",
        dataConnectionTargetDatasetId: "ontology/windchill",
        dataConnectionTargetObjectTypeId: "entityset:ProdMgmt/Parts",
        datasetName: "Windchill Parts",
        datasetRid: "ri.foundry.main.dataset.windchill_wrs_core_entityset_prodmgmt_parts",
        location: "//Demo Project/raw_data/windchill_wrs_core_entityset_prodmgmt_parts",
        projectId: "project-demo-3149a44b",
        resourceType: "Dataset",
        source: "dataset-preview",
        sourceResourceId: "windchill_wrs_core_entityset_prodmgmt_parts",
        sourceTitle: "Windchill Parts",
        table: {
          totalRows: 25,
          rows: [{ Name: "WCAI Robotics Platform", Number: "WCAI-LIVE-20260614182835" }]
        }
      }
    });
  });

  it("ignores sections that do not consume SQL table route context", () => {
    expect(workspaceSqlTableRouteSelection({
      projectId: "project-demo-3149a44b",
      section: "overview",
      table: windchillPartsTable
    })).toBeNull();
  });
});

const windchillPartsTable: SqlStudioTable = {
  id: "windchill_wrs_core_entityset_prodmgmt_parts",
  name: "Windchill Parts",
  path: "//Demo Project/raw_data/windchill_wrs_core_entityset_prodmgmt_parts",
  folder: "raw_data",
  rid: "ri.foundry.main.dataset.windchill_wrs_core_entityset_prodmgmt_parts",
  columns: [
    { id: "Name", label: "Name", type: "string" },
    { id: "Number", label: "Number", type: "string" },
    { id: "Modified At", label: "Modified At", type: "timestamp" }
  ],
  rows: [
    {
      "Modified At": "2026-06-15T04:21:04+08:00",
      Name: "WCAI Robotics Platform",
      Number: "WCAI-LIVE-20260614182835"
    }
  ],
  rowCount: 25,
  sizeLabel: "25 mirrored rows",
  sourceId: "source-windchill-wrs-core",
  targetDatasetId: "ontology/windchill",
  targetObjectTypeId: "entityset:ProdMgmt/Parts",
  createdAt: "2026-07-05T08:17:00.000Z",
  updatedAt: "2026-07-06T08:17:00.000Z",
  updatedVia: "Data Connection mirror"
};
