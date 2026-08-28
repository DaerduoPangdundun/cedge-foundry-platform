// @vitest-environment happy-dom

import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiGet } from "../../../shared/api";
import {
  useActionTypeActivity,
  type ActionTypeActivityReference
} from "./useActionTypeActivity";

vi.mock("../../../shared/api", () => ({ apiGet: vi.fn() }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("useActionTypeActivity", () => {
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

  it("loads and filters project-scoped proposal and outbox activity", async () => {
    vi.mocked(apiGet)
      .mockResolvedValueOnce({
        proposals: [
          { proposalId: "proposal-1", actionTypeId: "inspect-part", status: "approved" },
          { proposalId: "proposal-2", actionTypeId: "other-action", status: "approved" }
        ]
      })
      .mockResolvedValueOnce({
        outbox: [
          { proposalId: "proposal-1", actionTypeId: "inspect-part" },
          { proposalId: "proposal-2", actionTypeId: "other-action" }
        ]
      });
    const snapshots: Array<ReturnType<typeof useActionTypeActivity>> = [];

    act(() => root.render(<Harness reference={{
      id: "inspect-part",
      projectId: "project-a",
      resourceId: "inspect-part-resource",
      resourceType: "action-type"
    }} onChange={(value) => snapshots.push(value)} />));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(apiGet).toHaveBeenNthCalledWith(
      1,
      "/api/proposals?projectId=project-a&limit=100&resourceId=inspect-part-resource&resourceType=action-type",
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
    expect(apiGet).toHaveBeenNthCalledWith(
      2,
      "/api/proposals/execution-outbox?projectId=project-a&limit=100&resourceId=inspect-part-resource&resourceType=action-type",
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
    const ready = snapshots.at(-1)?.state;
    expect(ready?.status).toBe("ready");
    if (ready?.status !== "ready") throw new Error("expected ready activity");
    expect(ready.proposals.map((item) => item.proposalId)).toEqual(["proposal-1"]);
    expect(ready.outboxes.map((item) => item.proposalId)).toEqual(["proposal-1"]);
  });
});

function Harness({
  onChange,
  reference
}: {
  onChange: (value: ReturnType<typeof useActionTypeActivity>) => void;
  reference: ActionTypeActivityReference;
}) {
  const activity = useActionTypeActivity(reference);
  useEffect(() => {
    onChange(activity);
  }, [activity, onChange]);
  return null;
}
