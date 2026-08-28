import { describe, expect, it } from "vitest";
import type { SqlStudioWorkspaceResponse } from "#shared/sql-studio";
import { ApiError } from "../../../shared/api";
import { workspaceFromSqlStudioExecutionError } from "./sqlStudioService";

describe("sqlStudioService execution errors", () => {
  it("preserves current capabilities when an execution error workspace omits them", () => {
    const current = workspace({ preview: true, query: true });
    const failed = workspace();
    failed.history = [{
      id: "history-failed",
      label: "Query failed",
      status: "failed",
      durationMs: 1,
      startedAt: "2026-07-30T00:00:00.000Z",
      completedAt: "2026-07-30T00:00:00.001Z",
      sql: "UPDATE mirror SET value = 0",
      errorMessage: "read only"
    }];
    const error = new ApiError("read only", 400, {
      error: "read only",
      workspace: failed
    });

    const recovered = workspaceFromSqlStudioExecutionError(error, current);

    expect(recovered?.capabilities).toEqual(current.capabilities);
    expect(recovered?.history[0]?.status).toBe("failed");
  });

  it("uses capabilities supplied by the error workspace when present", () => {
    const current = workspace({ preview: true, query: true });
    const failed = workspace({ preview: true, query: false });
    const error = new ApiError("failed", 400, {
      error: "failed",
      workspace: failed
    });

    expect(
      workspaceFromSqlStudioExecutionError(error, current)?.capabilities
    ).toEqual(failed.capabilities);
  });
});

function workspace(
  capabilities?: Partial<NonNullable<SqlStudioWorkspaceResponse["capabilities"]>>
): SqlStudioWorkspaceResponse {
  return {
    ok: true,
    kind: "sql_studio_workspace",
    generatedAt: "2026-07-30T00:00:00.000Z",
    project: {
      id: "project-one",
      name: "Project one",
      path: "/Project one",
      owner: "platform-admin"
    },
    folders: [],
    worksheets: [],
    history: [],
    lineage: { nodes: [], edges: [] },
    builds: [],
    ...(capabilities ? {
      capabilities: {
        preview: false,
        query: false,
        download: false,
        worksheetRead: false,
        worksheetWrite: false,
        ...capabilities
      }
    } : {})
  };
}
