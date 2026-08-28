import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  deleteWorkflowLineageRelationship,
  loadWorkflowLineage,
  loadWorkflowLineageLogicRunDetail,
  loadWorkflowLineageRelationshipHistory,
  loadWorkflowLineageRunHistory,
  loadWorkflowLineageSecurityAnalysis,
  loadWorkflowLineageSecurityPrincipals,
  saveWorkflowLineageRelationship,
  saveWorkflowLineageSettings
} from "./workflowLineageClient";

const apiMock = vi.hoisted(() => ({
  apiDelete: vi.fn(),
  apiGet: vi.fn(),
  apiPut: vi.fn()
}));

vi.mock("../../../shared/api", () => apiMock);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("workflowLineageClient", () => {
  it("loads the project-scoped lineage with its requested locale", async () => {
    apiMock.apiGet.mockResolvedValue({ ok: true });

    await loadWorkflowLineage("project-1", "zh-CN");

    expect(apiMock.apiGet).toHaveBeenCalledWith("/api/workflow-lineage?locale=zh-CN&projectId=project-1");
  });

  it("owns scoped workflow settings and relationship mutation routes", async () => {
    apiMock.apiPut.mockResolvedValue({ ok: true });
    apiMock.apiDelete.mockResolvedValue({ ok: true });

    await saveWorkflowLineageSettings("project-1", { workflowName: "Assembly flow" });
    await saveWorkflowLineageRelationship("project-1", {
      from: "source-1",
      to: "target-1",
      relationType: "feeds"
    });
    await deleteWorkflowLineageRelationship("project-1", "edge/1", {
      expectedUpdatedAt: "2026-07-17T00:00:00.000Z"
    });

    expect(apiMock.apiPut).toHaveBeenNthCalledWith(
      1,
      "/api/workflow-lineage/workflow?projectId=project-1",
      { workflowName: "Assembly flow" }
    );
    expect(apiMock.apiPut).toHaveBeenNthCalledWith(
      2,
      "/api/workflow-lineage/relationships?projectId=project-1",
      { from: "source-1", to: "target-1", relationType: "feeds" }
    );
    expect(apiMock.apiDelete).toHaveBeenCalledWith(
      "/api/workflow-lineage/relationships/edge%2F1?projectId=project-1",
      { expectedUpdatedAt: "2026-07-17T00:00:00.000Z" }
    );
  });

  it("loads bounded relationship history through the feature client", async () => {
    apiMock.apiGet.mockResolvedValue({ history: [] });

    await loadWorkflowLineageRelationshipHistory("project-1", "edge/1", 500);

    expect(apiMock.apiGet).toHaveBeenCalledWith(
      "/api/workflow-lineage/relationships/edge%2F1/history?limit=100&projectId=project-1"
    );
  });

  it("uses governed project-scoped routes for View as user security analysis", async () => {
    apiMock.apiGet.mockResolvedValue({ ok: true });

    await loadWorkflowLineageSecurityPrincipals("project-1", "Ada Lovelace");
    await loadWorkflowLineageSecurityAnalysis("project-1", "user/ada", "zh-CN");

    expect(apiMock.apiGet).toHaveBeenNthCalledWith(
      1,
      "/api/workflow-lineage/security/principals?projectId=project-1&limit=50&search=Ada+Lovelace"
    );
    expect(apiMock.apiGet).toHaveBeenNthCalledWith(
      2,
      "/api/workflow-lineage/security/analysis?projectId=project-1&principalId=user%2Fada&locale=zh-CN"
    );
  });

  it("loads run history with selected Logic and AND-filter query state", async () => {
    apiMock.apiGet.mockResolvedValue({ ok: true });
    const signal = new AbortController().signal;

    await loadWorkflowLineageRunHistory("project-1", {
      functionId: "logic-1",
      status: "failure",
      user: "Ada Lovelace",
      minRuntimeMs: 100,
      limit: 25
    }, signal);

    expect(apiMock.apiGet).toHaveBeenCalledWith(
      "/api/workflow-lineage/run-history?functionId=logic-1&status=failure&user=Ada+Lovelace&minRuntimeMs=100&limit=25&projectId=project-1",
      { signal }
    );
  });

  it("loads a governed Logic trace for the selected Workflow Lineage run", async () => {
    apiMock.apiGet.mockResolvedValue({ ok: true, run: { runId: "run/1" } });
    const signal = new AbortController().signal;

    await loadWorkflowLineageLogicRunDetail("project-1", "run/1", signal);

    expect(apiMock.apiGet).toHaveBeenCalledWith(
      "/api/logic/runs/run%2F1?projectId=project-1",
      { signal }
    );
  });
});
