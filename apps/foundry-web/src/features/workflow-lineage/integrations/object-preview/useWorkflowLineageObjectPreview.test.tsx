// @vitest-environment happy-dom

import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import { apiGet } from "../../../../shared/api";
import { useWorkflowLineageObjectPreview } from "./useWorkflowLineageObjectPreview";

vi.mock("../../../../shared/api", () => ({ apiGet: vi.fn() }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("useWorkflowLineageObjectPreview", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    vi.mocked(apiGet).mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("loads real object records through the project-scoped API", async () => {
    vi.mocked(apiGet).mockResolvedValue({
      ok: true,
      kind: "object_query",
      generatedAt: "2026-08-01T00:00:00.000Z",
      objectTypeId: "vessel",
      total: 1,
      items: [{ objectTypeId: "vessel", objectId: "IMO-001", properties: { imo: "IMO-001" } }],
      page: { limit: 12, nextCursor: null }
    });
    const snapshots: Array<ReturnType<typeof useWorkflowLineageObjectPreview>> = [];

    act(() => root.render(<Harness node={objectNode()} onChange={(value) => snapshots.push(value)} />));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(apiGet).toHaveBeenCalledWith(
      "/api/objects?objectTypeId=vessel&projectId=project-one&limit=12"
    );
    expect(snapshots.at(-1)).toMatchObject({ active: true, error: false, loading: false });
    expect(snapshots.at(-1)?.table?.rows).toEqual([{ imo: "IMO-001" }]);
  });
});

function Harness({
  node,
  onChange
}: {
  node: WorkflowLineageNode;
  onChange: (value: ReturnType<typeof useWorkflowLineageObjectPreview>) => void;
}) {
  const preview = useWorkflowLineageObjectPreview({ locale: "en-US", node, projectId: "project-one" });
  useEffect(() => {
    onChange(preview);
  }, [onChange, preview]);
  return null;
}

function objectNode(): WorkflowLineageNode {
  return {
    id: "ontology-vessel",
    kind: "ontology",
    label: "Vessel",
    subtitle: "ontology object",
    status: "ready",
    x: 0,
    y: 0,
    icon: "cube",
    branchState: "live",
    payload: { id: "vessel", primaryKey: "imo", properties: [{ id: "imo", type: "string" }] },
    provenance: { sourceContract: "ontology.object_type", confidence: "declared", diagnostics: [] }
  };
}
