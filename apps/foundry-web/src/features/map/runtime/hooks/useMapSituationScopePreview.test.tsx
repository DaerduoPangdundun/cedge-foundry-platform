// @vitest-environment happy-dom

import { randomUUID } from "node:crypto";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  PlatformApplicationSummary,
  PlatformOperationalApplicationSituationResponse,
  PlatformOperationalApplicationSituationScope,
  PlatformOperationalApplicationSituationScopePreviewResponse
} from "#shared/applications";
import type { MapSelection } from "../../model/shared/mapTypes";
import { useMapSituationScopePreview } from "./useMapSituationScopePreview";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const requests = vi.hoisted(() => [] as Array<{
  applicationId: string;
  ontologyVersion: string;
  resolve: (response: PlatformOperationalApplicationSituationScopePreviewResponse) => void;
  signal?: AbortSignal;
}>);

vi.mock("../../../operational-app", () => ({
  buildOperationalSituationScopeCandidate: (
    selections: readonly MapSelection[]
  ) => ({
    status: "ready",
    scope: {
      schemaVersion: "platform.situation-scope/v2",
      anchors: selections.map((selection) => ({
        objectTypeId: selection.objectTypeId,
        objectId: selection.objectId,
        provenance: {
          kind: "saved_object_set_member",
          objectSetId: "dynamic-set",
          membershipVersion: "dynamic-membership"
        }
      })),
      expansion: { mode: "application_declared_relationships", maxDepth: 2, maxObjects: 200 }
    }
  }),
  loadOperationalSituationScopePreview: (
    application: PlatformApplicationSummary,
    _scope: PlatformOperationalApplicationSituationScope,
    ontologyVersion: string,
    signal?: AbortSignal
  ) => new Promise<PlatformOperationalApplicationSituationScopePreviewResponse>((resolve) => {
    requests.push({ applicationId: application.applicationId, ontologyVersion, resolve, signal });
  })
}));

afterEach(() => requests.splice(0));

describe("useMapSituationScopePreview", () => {
  it("aborts the prior request and ignores stale responses when the application changes", async () => {
    const first = application();
    const second = application();
    const firstSituation = situation(first);
    const secondSituation = situation(second);
    const selections = [selection(), selection()];
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<Probe application={first} selections={selections} situation={firstSituation} />);
    });
    expect(requests).toHaveLength(1);

    await act(async () => {
      root.render(<Probe application={second} selections={selections} situation={secondSituation} />);
    });
    expect(requests).toHaveLength(2);
    expect(requests[0]!.signal?.aborted).toBe(true);
    expect(requests[0]!.ontologyVersion).toBe(firstSituation.ontology.version);
    expect(requests[1]!.ontologyVersion).toBe(secondSituation.ontology.version);

    await act(async () => {
      requests[0]!.resolve(preview(first, selections));
      requests[1]!.resolve(preview(second, selections));
      await Promise.resolve();
    });
    expect(container.textContent).toBe(second.applicationId);

    act(() => root.unmount());
    container.remove();
  });
});

function Probe({
  application: selectedApplication,
  selections,
  situation: currentSituation
}: {
  application: PlatformApplicationSummary;
  selections: MapSelection[];
  situation: PlatformOperationalApplicationSituationResponse;
}) {
  const runtime = useMapSituationScopePreview({
    application: selectedApplication,
    selections,
    situation: currentSituation
  });
  return <div>{runtime.preview?.applicationId ?? (runtime.loading ? "loading" : runtime.candidateStatus)}</div>;
}

function application(): PlatformApplicationSummary {
  const projectId = `project-${randomUUID()}`;
  return {
    applicationId: `app-${randomUUID()}`,
    version: 3,
    status: "published",
    projectId,
    resourceId: `resource-${randomUUID()}`,
    resourceType: `resource-type-${randomUUID()}`,
    projectBinding: { projectId, resourceId: `resource-${randomUUID()}`, resourceType: `resource-type-${randomUUID()}` }
  } as PlatformApplicationSummary;
}

function situation(selectedApplication: PlatformApplicationSummary): PlatformOperationalApplicationSituationResponse {
  return {
    applicationId: selectedApplication.applicationId,
    applicationVersion: selectedApplication.version,
    state: "ready",
    projection: { mode: "current" },
    ontology: { source: "current_registry", version: `ontology-${randomUUID()}` },
    sources: []
  } as unknown as PlatformOperationalApplicationSituationResponse;
}

function selection(): MapSelection {
  const objectTypeId = `type-${randomUUID()}`;
  const objectId = `object-${randomUUID()}`;
  return { objectTypeId, objectId, displayName: objectId, bindingId: `binding-${randomUUID()}` } as MapSelection;
}

function preview(
  selectedApplication: PlatformApplicationSummary,
  selections: readonly MapSelection[]
): PlatformOperationalApplicationSituationScopePreviewResponse {
  return {
    applicationId: selectedApplication.applicationId,
    applicationVersion: selectedApplication.version,
    scope: {
      anchors: selections.map((selected) => ({ objectTypeId: selected.objectTypeId, objectId: selected.objectId }))
    }
  } as unknown as PlatformOperationalApplicationSituationScopePreviewResponse;
}
