import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PlatformAgentError } from "./platform_agent_model.js";
import { requireAgentTenantScope } from "./platform_agent_tenant_scope.js";

describe("platform agent tenant scope", () => {
  it("normalizes an explicitly supplied organization and space", () => {
    assert.deepEqual(requireAgentTenantScope({
      organizationId: "  org-agent-test  ",
      spaceId: "  space-agent-test  "
    }), {
      organizationId: "org-agent-test",
      spaceId: "space-agent-test"
    });
  });

  it("fails closed when either tenant coordinate is absent", () => {
    for (const scope of [
      undefined,
      {},
      { organizationId: "org-agent-test" },
      { spaceId: "space-agent-test" }
    ]) {
      assert.throws(
        () => requireAgentTenantScope(scope),
        (error) => error instanceof PlatformAgentError
          && error.status === 400
          && error.message === "agent tenant context is required"
      );
    }
  });
});
