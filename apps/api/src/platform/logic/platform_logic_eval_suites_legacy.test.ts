import assert from "node:assert/strict";
import { it } from "node:test";
import type { PlatformProjectService } from "../projects/platform_project_contract.js";
import { listPersistedLogicEvalSuites } from "./platform_logic_eval_suites.js";

it("normalizes a legacy persisted single ObjectSet source without writing it back", async () => {
  const projects = {
    listResources: async () => ({
      items: [{
        resourceId: "suite-one",
        projectId: "project-one",
        createdAt: "2026-08-01T00:00:00.000Z",
        createdBy: "creator",
        updatedAt: "2026-08-02T00:00:00.000Z",
        updatedBy: "editor",
        metadata: {
          artifactType: "aip-eval-suite",
          suite: {
            id: "suite-one",
            functionId: "function-one",
            projectId: "project-one",
            resourceId: "suite-one",
            title: "Legacy suite",
            status: "active",
            cases: 5,
            metrics: [],
            objectSetCaseSource: {
              kind: "object_set",
              objectTypeId: "Customer",
              limit: 5,
              inputMappings: { customer: { kind: "object" } }
            }
          }
        }
      }],
      page: { limit: 500, nextCursor: null },
      total: 1
    })
  } as unknown as PlatformProjectService;

  const [suite] = await listPersistedLogicEvalSuites(projects, { projectId: "project-one", actor: "reader" });
  assert.equal(suite?.objectSetCaseSource, undefined);
  assert.deepEqual(suite?.objectSetCaseSources, [{
    id: "legacy-object-set",
    kind: "object_set",
    objectTypeId: "Customer",
    limit: 5,
    inputMappings: { customer: { kind: "object" } }
  }]);
});
