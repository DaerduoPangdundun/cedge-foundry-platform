import { describe, expect, it } from "vitest";
import {
  createProjectScopedSimulationUrl,
  setOptionalNumber,
  setOptionalText
} from "./simulationClientUrl";

describe("simulationClientUrl", () => {
  it("creates a project-scoped URL helper using the shared project query convention", () => {
    const scoped = createProjectScopedSimulationUrl("project one");

    expect(scoped("/api/simulations/scenarios")).toBe(
      "/api/simulations/scenarios?projectId=project+one"
    );
    expect(scoped("/api/simulation-runs/run-one/metrics?limit=20")).toBe(
      "/api/simulation-runs/run-one/metrics?limit=20&projectId=project+one"
    );
  });

  it("leaves URLs unscoped when projectId is not available", () => {
    const scoped = createProjectScopedSimulationUrl(null);

    expect(scoped("/api/simulations/scenarios?limit=20")).toBe(
      "/api/simulations/scenarios?limit=20"
    );
  });

  it("sets optional query parameters consistently for simulation clients", () => {
    const params = new URLSearchParams();

    setOptionalNumber(params, "limit", 20);
    setOptionalText(params, "metricKey", " city.population ");
    setOptionalText(params, "empty", " ");

    expect(params.toString()).toBe("limit=20&metricKey=city.population");
  });
});
