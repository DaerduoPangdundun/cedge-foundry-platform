// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  PlatformApplicationSummary,
  PlatformOperationalApplicationAwarenessRunResponse,
  PlatformOperationalApplicationSituationScopePreviewResponse
} from "#shared/applications";
import { useMapSituationScopeAwareness } from "./useMapSituationScopeAwareness";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const requests = vi.hoisted(() => [] as Array<{
  resolve: (value: PlatformOperationalApplicationAwarenessRunResponse) => void;
  signal?: AbortSignal;
}>);
vi.mock("../../../operational-app", () => ({
  operationalSituationScopeAwarenessPath: () => "/awareness-runs",
  runOperationalSituationScopeAwareness: (
    _application: unknown,
    _preview: unknown,
    _input: unknown,
    signal?: AbortSignal
  ) => new Promise<PlatformOperationalApplicationAwarenessRunResponse>((resolve) => requests.push({ resolve, signal }))
}));
afterEach(() => requests.splice(0));

describe("useMapSituationScopeAwareness", () => {
  it("runs only explicitly and aborts/discards stale selection results", async () => {
    const application = app();
    const preview = scopePreview(application, "a".repeat(64));
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => root.render(<Probe application={application} preview={preview} selectionKey="first" />));
    expect(requests).toHaveLength(0);
    act(() => (container.querySelector("button") as HTMLButtonElement).click());
    expect(requests).toHaveLength(1);
    await act(async () => root.render(<Probe application={application} preview={preview} selectionKey="second" />));
    expect(requests[0]!.signal?.aborted).toBe(true);
    await act(async () => {
      requests[0]!.resolve({ run: { answer: "stale" } } as PlatformOperationalApplicationAwarenessRunResponse);
      await Promise.resolve();
    });
    expect(container.textContent).not.toContain("stale");
    act(() => root.unmount());
    container.remove();
  });
});

function Probe({ application, preview, selectionKey }: {
  application: PlatformApplicationSummary;
  preview: PlatformOperationalApplicationSituationScopePreviewResponse;
  selectionKey: string;
}) {
  const runtime = useMapSituationScopeAwareness({ application, preview, selectionKey });
  return <><button onClick={() => void runtime.runAssessment()}>run</button><span>{runtime.run?.run.answer}</span></>;
}
function app() {
  return {
    applicationId: "app",
    producer: "agent",
    producerAppId: "agent",
    status: "published",
    version: 1
  } as PlatformApplicationSummary;
}
function scopePreview(application: PlatformApplicationSummary, scopeHash: string) {
  return {
    applicationId: application.applicationId,
    applicationVersion: application.version,
    applicableActionTypeIds: [],
    resolvedScope: {
      coverage: { state: "ready", rejectedAnchors: 0 },
      scopeHash,
      executionEvidenceDigest: "e".repeat(64)
    }
  } as PlatformOperationalApplicationSituationScopePreviewResponse;
}
