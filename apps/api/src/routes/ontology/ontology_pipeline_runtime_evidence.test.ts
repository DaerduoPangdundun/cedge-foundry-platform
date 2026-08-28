import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { loadOntologyPipelineRuntimeResources } from "./ontology_pipeline_runtime_evidence.js";

describe("Ontology Pipeline runtime evidence hydration", () => {
  it("bounds project resource reads and preserves binding order", async () => {
    let active = 0;
    let peak = 0;
    const bindings = Array.from({ length: 30 }, (_, index) => ({
      projectId: "project-one",
      resourceId: `pipeline-${index}`
    }));
    const projects = {
      getResource: async (projectId: string, resourceId: string) => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise<void>((resolve) => setTimeout(resolve, Number(resourceId.slice(9)) % 3 === 0 ? 8 : 2));
        active -= 1;
        return {
          resource: {
            projectId,
            resourceId,
            resourceType: "data-pipeline",
            updatedAt: `2026-08-13T00:00:${resourceId.slice(9).padStart(2, "0")}.000Z`,
            metadata: {
              pipelineWorkspace: {
                version: 1,
                layout: {},
                localUploads: [],
                localTransforms: [],
                localJoins: [],
                localOutputs: []
              }
            }
          }
        };
      }
    } as unknown as { getResource: NonNullable<PlatformProjectService["getResource"]> };

    const resources = await loadOntologyPipelineRuntimeResources(
      bindings,
      projects,
      { actor: "reader" }
    );

    assert.equal(peak, 8);
    assert.deepEqual(resources.map(({ resourceId }) => resourceId), bindings.map(({ resourceId }) => resourceId));
  });
});
