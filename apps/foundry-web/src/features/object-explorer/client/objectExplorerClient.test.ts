import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiGet, apiPost } from "../../../shared/api";
import {
  loadObjectExplorerActionTypes,
  searchObjectExplorerObjects,
  searchObjectExplorerPlatform,
  submitObjectExplorerProposal
} from "./objectExplorerClient";

vi.mock("../../../shared/api", () => ({
  apiGet: vi.fn(),
  apiPost: vi.fn()
}));

describe("objectExplorerClient", () => {
  beforeEach(() => vi.clearAllMocks());

  it("scopes Action registry reads to the selected project", () => {
    void loadObjectExplorerActionTypes("project-a");
    expect(apiGet).toHaveBeenCalledWith("/api/action-types?projectId=project-a", undefined);
  });

  it("uses both governed search surfaces without dropping project scope", () => {
    const params = new URLSearchParams({ q: "vessel", limit: "60", projectId: "project-a" });
    void searchObjectExplorerPlatform(params);
    void searchObjectExplorerObjects(params);
    expect(apiGet).toHaveBeenNthCalledWith(1, "/api/search?q=vessel&limit=60&projectId=project-a");
    expect(apiGet).toHaveBeenNthCalledWith(2, "/api/objects/search?q=vessel&limit=60&projectId=project-a");
  });

  it("submits governed proposals against the resource-scoped endpoint", () => {
    const request = {
      question: "Update vessel",
      actionTypeId: "action-a",
      projectId: "project-a",
      resourceId: "resource-a",
      resourceType: "ontology_action_type",
      target: "Vessel/1",
      parameters: {},
      rationale: "Governed inline update",
      persist: true
    } as const;
    void submitObjectExplorerProposal("project-a", request);
    expect(apiPost).toHaveBeenCalledWith(
      "/api/proposals?projectId=project-a&resourceId=resource-a&resourceType=ontology_action_type",
      request
    );
  });
});
