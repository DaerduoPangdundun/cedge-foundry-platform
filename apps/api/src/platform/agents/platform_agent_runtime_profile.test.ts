import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createPlatformAgentRuntimeKernel } from "./platform_agent_runtime_kernel.js";
import {
  PLATFORM_AGENT_RUNTIME_PROFILE_PLUGIN_ID,
  createPlatformAgentRuntimeProfileRegistry,
  defaultPlatformAgentRuntimeProfileRegistry,
  defaultPlatformAgentRuntimeProfile,
  validatePlatformAgentRuntimeProfile
} from "./platform_agent_runtime_profile.js";
import { agentDraft, PROJECT_ID, RESOURCE_ID, RESOURCE_TYPE } from "./platform_agent_runtime.test_support.js";

const request = {
  input: "Inspect the project",
  actor: "profile-tester",
  projectId: PROJECT_ID,
  resourceId: RESOURCE_ID,
  resourceType: RESOURCE_TYPE,
  projectBinding: { projectId: PROJECT_ID, resourceId: RESOURCE_ID, resourceType: RESOURCE_TYPE }
} as const;

describe("platform Agent runtime profiles", () => {
  it("selects the product profile without duplicating the runtime", () => {
    assert.equal(defaultPlatformAgentRuntimeProfile({ draft: agentDraft(), request }).id, "standard");
    assert.equal(defaultPlatformAgentRuntimeProfile({
      draft: agentDraft({ executionMode: "evidence_first" }),
      request
    }).id, "evidence_first");
    assert.equal(defaultPlatformAgentRuntimeProfile({
      draft: agentDraft({ agentType: "assist" }),
      request
    }).id, "assist");
  });

  it("publishes explicit headless capabilities through the kernel service registry", async () => {
    const profile = validatePlatformAgentRuntimeProfile({ id: "headless_job", plugins: [] });
    assert.equal(profile.plugins[0]?.id, PLATFORM_AGENT_RUNTIME_PROFILE_PLUGIN_ID);
    const kernel = await createPlatformAgentRuntimeKernel({
      scope: {
        agentId: "agent-profile",
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE
      },
      profileId: profile.id,
      plugins: profile.plugins
    });

    assert.deepEqual(kernel.requireService("runtime.profile"), {
      id: "headless_job",
      execution: "headless_job",
      interaction: "batch",
      durableSession: "required",
      resume: "required",
      writeGovernance: "proposal_only"
    });
    await kernel.dispose();
  });

  it("requires custom profiles to be registered and rejects empty identities", async () => {
    assert.throws(() => validatePlatformAgentRuntimeProfile({ id: "", plugins: [] }), /profile id is required/);
    assert.throws(
      () => validatePlatformAgentRuntimeProfile({ id: "tenant-special", plugins: [] }),
      /not registered/
    );
    const registry = createPlatformAgentRuntimeProfileRegistry([{
      id: "tenant-special",
      capabilities: {
        id: "tenant-special",
        execution: "custom",
        interaction: "batch",
        durableSession: "required",
        resume: "unsupported",
        writeGovernance: "proposal_only"
      }
    }]);
    const profile = validatePlatformAgentRuntimeProfile({ id: "tenant-special", plugins: [] }, registry);
    const kernel = await createPlatformAgentRuntimeKernel({
      scope: {
        agentId: "agent-profile-custom",
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE
      },
      profileId: profile.id,
      plugins: profile.plugins
    });
    assert.deepEqual(kernel.requireService("runtime.profile"), {
      id: "tenant-special",
      execution: "custom",
      interaction: "batch",
      durableSession: "required",
      resume: "unsupported",
      writeGovernance: "proposal_only"
    });
    await kernel.dispose();
  });

  it("publishes a closed built-in registry and rejects duplicate or capability-service plugins", () => {
    assert.deepEqual(
      defaultPlatformAgentRuntimeProfileRegistry.list().map((definition) => definition.id),
      ["standard", "evidence_first", "assist", "headless_job", "test_harness"]
    );
    assert.throws(
      () => createPlatformAgentRuntimeProfileRegistry([{
        id: "standard",
        capabilities: {
          id: "standard",
          execution: "custom",
          interaction: "batch",
          durableSession: "required",
          resume: "unsupported",
          writeGovernance: "proposal_only"
        }
      }]),
      /registered more than once/
    );
    assert.throws(
      () => validatePlatformAgentRuntimeProfile({
        id: "standard",
        plugins: [{ id: PLATFORM_AGENT_RUNTIME_PROFILE_PLUGIN_ID, setup: () => undefined }]
      }),
      /cannot replace the profile capability service/
    );
  });

  it("describes deterministic Harness execution as a batch profile", async () => {
    const profile = validatePlatformAgentRuntimeProfile({ id: "test_harness", plugins: [] });
    const kernel = await createPlatformAgentRuntimeKernel({
      scope: {
        agentId: "agent-profile-harness",
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: RESOURCE_TYPE
      },
      profileId: profile.id,
      plugins: profile.plugins
    });
    assert.deepEqual(kernel.requireService("runtime.profile"), {
      id: "test_harness",
      execution: "test_harness",
      interaction: "batch",
      durableSession: "required",
      resume: "supported",
      writeGovernance: "proposal_only"
    });
    await kernel.dispose();
  });
});
