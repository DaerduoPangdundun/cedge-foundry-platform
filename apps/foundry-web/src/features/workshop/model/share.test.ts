import { describe, expect, it } from "vitest";
import { WORKSHOP_RESOURCE_TYPE } from "#shared/workshop";
import {
  buildWorkshopPublishedAppShareUrl,
  workshopPublishedAppRouteTargetFromSearch
} from "./share";

describe("Workshop share links", () => {
  it("builds a direct route to a published Workshop app", () => {
    const url = buildWorkshopPublishedAppShareUrl({
      draftId: "draft one",
      origin: "http://127.0.0.1:5174",
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: WORKSHOP_RESOURCE_TYPE
    });

    expect(url).toBe(
      "http://127.0.0.1:5174/foundry/?section=workshop&workshopAppId=draft+one&projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop&workshopView=published"
    );
  });

  it("parses a shared route target from the query string", () => {
    expect(workshopPublishedAppRouteTargetFromSearch(
      "?section=workshop&workshopAppId=draft-1&projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop"
    )).toEqual({
      draftId: "draft-1",
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: WORKSHOP_RESOURCE_TYPE
    });
  });

  it("rejects routes without Workshop resource scope", () => {
    expect(workshopPublishedAppRouteTargetFromSearch(
      "?section=workshop&workshopAppId=draft-1&projectId=project-one&resourceType=runtime-agent"
    )).toBeNull();
  });
});
