import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformApplicationRegistryService } from "../../core/runtime/platform_runtime_services.js";
import {
  buildOperationalApplicationBootstrap,
  type PlatformOperationalApplicationDependencyResolver
} from "./platform_operational_application_runtime.js";

describe("Operational Application runtime", () => {
  it("bounds dependency resolution and preserves manifest order", async () => {
    let active = 0;
    let peak = 0;
    const dependencies = Array.from({ length: 40 }, (_, index) => ({
      kind: "tool" as const,
      id: `tool-${index}`,
      required: true,
      source: "workbench.published"
    }));
    const applications = {
      get: async () => ({
        ok: true,
        kind: "platform_application",
        generatedAt: "2026-08-13T00:00:00.000Z",
        app: {
          applicationId: "workbench:operations",
          producer: "workbench",
          producerAppId: "operations",
          title: "Operations",
          status: "published",
          version: "1",
          source: { capabilityId: "workbench", route: "/operations" },
          references: {
            ontologyObjectTypes: [],
            savedObjectSets: [],
            actionTypes: [],
            tools: dependencies.map(({ id }) => id)
          },
          dependencies
        },
        provenance: { diagnostics: [] }
      })
    } as unknown as PlatformApplicationRegistryService;
    const resolver: PlatformOperationalApplicationDependencyResolver = {
      id: "core.tools",
      supports: ({ kind }) => kind === "tool",
      resolve: async () => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise<void>((resolve) => setTimeout(resolve, 4));
        active -= 1;
        return { status: "available" };
      }
    };

    const bootstrap = await buildOperationalApplicationBootstrap(
      applications,
      "workbench:operations",
      { projectId: "project-one" },
      { resolvers: [resolver] }
    );

    assert.equal(peak, 8);
    assert.equal(bootstrap.readiness.state, "ready");
    assert.deepEqual(bootstrap.dependencies.map(({ id }) => id), dependencies.map(({ id }) => id));
  });
});
