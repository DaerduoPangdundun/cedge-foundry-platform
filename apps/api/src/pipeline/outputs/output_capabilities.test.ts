import { describe, expect, it } from "vitest";
import {
  PIPELINE_GEOTEMPORAL_RUNTIME_ENV,
  PIPELINE_OUTPUT_ENROLLMENTS_METADATA_KEY,
  pipelineOutputCapabilities,
  requireGeotemporalSeriesEnrollment
} from "./output_capabilities.js";

describe("Pipeline output capabilities", () => {
  it("fails closed when the runtime is not installed", () => {
    expect(pipelineOutputCapabilities({}, {})).toEqual({
      geotemporalSeriesSync: { enabled: false, reason: "runtime_not_installed" }
    });
  });

  it("requires project-scoped enrollment after installation", () => {
    const environment = { [PIPELINE_GEOTEMPORAL_RUNTIME_ENV]: "true" };
    expect(pipelineOutputCapabilities({}, environment)).toEqual({
      geotemporalSeriesSync: { enabled: false, reason: "project_not_enrolled" }
    });
    expect(pipelineOutputCapabilities({
      metadata: {
        [PIPELINE_OUTPUT_ENROLLMENTS_METADATA_KEY]: { geotemporalSeriesSync: true }
      }
    }, environment)).toEqual({ geotemporalSeriesSync: { enabled: true } });
  });

  it("provides a deploy guard with an explicit reason", () => {
    expect(() => requireGeotemporalSeriesEnrollment(
      pipelineOutputCapabilities({}, {})
    )).toThrow("runtime is not installed");
  });
});
