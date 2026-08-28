// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from "vitest";
import {
  datasetPreviewCompareRouteTargetFromHref,
  datasetPreviewTabRouteTargetFromHref,
  datasetPreviewUrlWithCompareRouteTarget,
  datasetPreviewUrlWithTabRouteTarget,
  setDatasetPreviewTabRouteTarget
} from "./datasetPreviewRoute";

afterEach(() => {
  window.history.replaceState(null, "", "/foundry/");
});

describe("Dataset Preview tab route", () => {
  it("reads supported tabs and falls back to preview", () => {
    expect(datasetPreviewTabRouteTargetFromHref("/foundry/?section=datasetPreview&datasetTab=history")).toBe("history");
    expect(datasetPreviewTabRouteTargetFromHref("/foundry/?section=datasetPreview&datasetTab=unknown")).toBe("preview");
  });

  it("persists non-preview tabs without dropping dataset and project scope", () => {
    expect(datasetPreviewUrlWithTabRouteTarget(
      "/foundry/?section=datasetPreview&projectId=project-a&sqlTable=parts",
      "compare"
    )).toBe("/foundry/?section=datasetPreview&projectId=project-a&sqlTable=parts&datasetTab=compare");
  });

  it("removes the default preview tab from the route", () => {
    window.history.replaceState(null, "", "/foundry/?section=datasetPreview&sqlTable=parts&datasetTab=health");

    setDatasetPreviewTabRouteTarget("preview");

    expect(window.location.search).toBe("?section=datasetPreview&sqlTable=parts");
  });

  it("round-trips the selected comparison dataset without dropping scope", () => {
    const href = datasetPreviewUrlWithCompareRouteTarget(
      "/foundry/?section=datasetPreview&projectId=project-a&sqlTable=parts&datasetTab=compare",
      "documents"
    );

    expect(href).toBe("/foundry/?section=datasetPreview&projectId=project-a&sqlTable=parts&datasetTab=compare&datasetCompare=documents");
    expect(datasetPreviewCompareRouteTargetFromHref(href)).toBe("documents");
    expect(datasetPreviewUrlWithCompareRouteTarget(href, "")).toBe(
      "/foundry/?section=datasetPreview&projectId=project-a&sqlTable=parts&datasetTab=compare"
    );
  });
});
