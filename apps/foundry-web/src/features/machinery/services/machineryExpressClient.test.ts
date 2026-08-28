import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkshopDraftPayload } from "#shared/workshop";

const apiPostMock = vi.hoisted(() => vi.fn());
const apiPutMock = vi.hoisted(() => vi.fn());
vi.mock("../../../shared/api", () => ({
  apiPost: apiPostMock,
  apiPut: apiPutMock,
}));

import {
  machineryExpressDraftId,
  saveMachineryExpressDraft,
  saveMachineryExpressObjectSet,
} from "./machineryExpressClient";

const draft: WorkshopDraftPayload = {
  schemaVersion: 1,
  id: "machinery-express-process",
  name: "Port call Operations",
  description: "Express module",
  variables: [],
  widgets: [],
  layout: {
    pages: [{
      id: "main",
      title: "Operations",
      root: { id: "main:root", kind: "container", direction: "columns", children: [] },
    }],
    overlays: [],
  },
  events: [],
  settings: {
    defaultPageId: "main",
    routing: { enabled: true, preservePage: true },
    stateSaving: { enabled: false, preservePage: true },
  },
};

describe("machineryExpressClient", () => {
  beforeEach(() => {
    apiPostMock.mockReset();
    apiPutMock.mockReset();
  });

  it("creates a project-scoped Workshop draft and preserves the resource binding on update", async () => {
    apiPutMock.mockResolvedValue({ ok: true, draft: { draftId: "draft" } });
    await saveMachineryExpressDraft({
      draft,
      draftId: "draft",
      projectId: "project singapore",
      title: draft.name,
    });
    await saveMachineryExpressDraft({
      draft,
      draftId: "draft",
      projectId: "project singapore",
      resourceId: "workshop/resource",
      title: draft.name,
    });

    expect(apiPutMock).toHaveBeenNthCalledWith(
      1,
      "/api/workshop/drafts/draft?projectId=project+singapore&resourceType=runtime-workshop",
      expect.objectContaining({ projectId: "project singapore", resourceType: "runtime-workshop" }),
    );
    expect(apiPutMock).toHaveBeenNthCalledWith(
      2,
      "/api/workshop/drafts/draft?projectId=project+singapore&resourceId=workshop%2Fresource&resourceType=runtime-workshop",
      expect.objectContaining({
        resourceId: "workshop/resource",
        projectBinding: {
          projectId: "project singapore",
          resourceId: "workshop/resource",
          resourceType: "runtime-workshop",
        },
      }),
    );
  });

  it("saves root ObjectSets inside the created Workshop resource scope", async () => {
    apiPostMock.mockResolvedValue({ ok: true, objectSet: { objectSetId: "saved-port-calls" } });
    await saveMachineryExpressObjectSet({
      description: "Port call root",
      name: "Port calls",
      objectTypeId: "PortCall",
      projectId: "project singapore",
      resourceId: "workshop/resource",
    });
    expect(apiPostMock).toHaveBeenCalledWith(
      "/api/object-sets/save?projectId=project+singapore",
      expect.objectContaining({
        resourceId: "workshop/resource",
        resourceType: "runtime-workshop",
        query: { objectTypeId: "PortCall", limit: 100, projectId: "project singapore" },
      }),
    );
  });

  it("uses a valid bounded draft identifier", () => {
    const id = machineryExpressDraftId("Singapore port-call/lifecycle");
    expect(id).toMatch(/^machinery-express-singapore-port-call-lifecycle-[a-z0-9]+$/u);
    expect(id.length).toBeLessThanOrEqual(80);
  });
});
