import { describe, expect, it } from "vitest";
import {
  PIPELINE_OUTPUT_TYPE_CAPABILITIES,
  effectivePipelineOutputTypeCapabilities
} from "./pipelineOutputTypeCapabilities";

describe("Pipeline output type capabilities", () => {
  it("declares every official output family without exposing unsupported no-op actions", () => {
    expect(PIPELINE_OUTPUT_TYPE_CAPABILITIES.map((capability) => capability.id)).toEqual([
      "dataset",
      "mediaSet",
      "objectType",
      "linkType",
      "timeSeriesSync",
      "geotemporalSeriesSync",
      "virtualTable"
    ]);
    expect(PIPELINE_OUTPUT_TYPE_CAPABILITIES.filter((capability) => capability.enabled).map((capability) => capability.id))
      .toEqual(["dataset", "mediaSet", "objectType", "linkType", "timeSeriesSync", "geotemporalSeriesSync", "virtualTable"]);
  });

  it("offers Media Set only for unstructured nodes and tabular outputs only for tables", () => {
    const unstructured = effectivePipelineOutputTypeCapabilities(undefined, "unstructured");
    expect(unstructured.filter(({ enabled }) => enabled).map(({ id }) => id)).toEqual(["mediaSet"]);
    const tabular = effectivePipelineOutputTypeCapabilities({ geotemporalSeriesSync: { enabled: true } }, "tabular");
    expect(tabular.find(({ id }) => id === "mediaSet")?.enabled).toBe(false);
    expect(tabular.find(({ id }) => id === "dataset")?.enabled).toBe(true);
  });

  it("keeps geotemporal output closed until both implementation and enrollment are ready", () => {
    const missing = effectivePipelineOutputTypeCapabilities();
    expect(missing.find(({ id }) => id === "geotemporalSeriesSync")?.enabled).toBe(false);

    const enrolled = effectivePipelineOutputTypeCapabilities({
      geotemporalSeriesSync: { enabled: true }
    });
    expect(enrolled.find(({ id }) => id === "geotemporalSeriesSync")?.enabled).toBe(true);
  });

  it("keeps Virtual Table closed until an executable writable source is available", () => {
    const unavailable = effectivePipelineOutputTypeCapabilities(undefined, "tabular");
    expect(unavailable.find(({ id }) => id === "virtualTable")?.enabled).toBe(false);

    const available = effectivePipelineOutputTypeCapabilities(undefined, "tabular", {
      virtualTableSourceAvailable: true
    });
    expect(available.find(({ id }) => id === "virtualTable")?.enabled).toBe(true);
  });
});
