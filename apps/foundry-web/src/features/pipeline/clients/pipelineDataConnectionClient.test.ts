import { beforeEach, describe, expect, it, vi } from "vitest";
import { runPipelineSyncs } from "./pipelineDataConnectionClient";
import type { ScopedPipelineUrl } from "./pipelineApiClient";

const apiGetMock = vi.hoisted(() => vi.fn());
const apiPostMock = vi.hoisted(() => vi.fn());

vi.mock("../../../shared/api", () => ({
  apiGet: apiGetMock,
  apiPost: apiPostMock
}));

const scopedPipelineUrl: ScopedPipelineUrl = (path) => `${path}?projectId=demo&resourceId=pipeline-1`;

describe("pipelineDataConnectionClient", () => {
  beforeEach(() => {
    apiGetMock.mockReset();
    apiPostMock.mockReset();
  });

  it("passes the selected sync transaction type through pipeline-scoped sync runs", async () => {
    apiPostMock.mockResolvedValueOnce({
      ok: true,
      kind: "data_connection_sync_run",
      generatedAt: "2026-06-29T00:00:00.000Z",
      root: "/Demo",
      runs: [],
      summary: {
        requested: 0,
        completed: 0,
        blocked: 0,
        queued: 0,
        rows: 0
      }
    });

    await runPipelineSyncs(scopedPipelineUrl, ["sync-a"], "append", false, {
      kind: "pipeline_job_group",
      jobGroupId: "output-1:default",
      jobGroupName: "Default group",
      outputId: "output-1",
      outputName: "Output",
      syncIds: ["sync-a", "sync-b"]
    }, "feature/orders");

    expect(apiPostMock).toHaveBeenCalledWith(
      "/api/data-connection/syncs/run?projectId=demo&resourceId=pipeline-1",
      {
        syncIds: ["sync-a"],
        dryRun: false,
        branchName: "feature/orders",
        transactionType: "append",
        executionScope: {
          kind: "pipeline_job_group",
          jobGroupId: "output-1:default",
          jobGroupName: "Default group",
          outputId: "output-1",
          outputName: "Output",
          syncIds: ["sync-a"]
        }
      }
    );
  });

  it("runs Pipeline Builder syncs live by default", async () => {
    apiPostMock.mockResolvedValueOnce({
      ok: true,
      kind: "data_connection_sync_run",
      generatedAt: "2026-06-29T00:00:00.000Z",
      root: "/Demo",
      runs: [],
      summary: {
        requested: 0,
        completed: 0,
        blocked: 0,
        queued: 0,
        rows: 0
      }
    });

    await runPipelineSyncs(scopedPipelineUrl, ["sync-live"], "snapshot");

    expect(apiPostMock).toHaveBeenCalledWith(
      "/api/data-connection/syncs/run?projectId=demo&resourceId=pipeline-1",
      {
        syncIds: ["sync-live"],
        dryRun: false,
        branchName: "main",
        transactionType: "snapshot"
      }
    );
  });
});
