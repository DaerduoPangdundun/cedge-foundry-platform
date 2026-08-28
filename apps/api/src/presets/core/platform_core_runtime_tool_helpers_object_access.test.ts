import assert from "node:assert/strict";
import { it } from "node:test";
import { bindVerifiedAgentObjectAccess } from "../../platform/agents/platform_agent_object_access.js";
import {
  agentRuntimeProviderActorFromAgentInput,
  objectAccessFromAgentInput,
  platformSearchScopeFromAgentInput,
  projectAccessFromAgentInput,
  tenantScopeFromAgentInput
} from "./platform_core_runtime_tool_helpers.js";

it("carries server-owned Agent object access through tool argument spreads without serializing it", () => {
  const principal = {
    id: "user-one",
    roles: ["operations"],
    groups: ["group-object-readers"],
    permissions: ["ontology:objects:read"],
    markingIds: ["marking-internal"],
    source: "verified_session" as const
  };
  const trustedArguments = bindVerifiedAgentObjectAccess({ actor: "user-one" }, {
    organizationId: "org-one",
    spaceId: "space-one",
    projectId: "project-one",
    principal,
    datasourceAccess: { source: "project_acl", projectIds: ["project-one"] }
  });
  const toolInput = { source: "agent_studio_run", ...trustedArguments };

  assert.deepEqual(
    objectAccessFromAgentInput(toolInput, "project-one", "dataset-one", "dataset"),
    {
      organizationId: "org-one",
      spaceId: "space-one",
      mode: "read",
      principal,
      projectId: "project-one",
      scope: "project",
      resourceId: "dataset-one",
      resourceType: "dataset",
      datasourceAccess: { source: "project_acl", projectIds: ["project-one"] }
    }
  );
  assert.equal(JSON.stringify(toolInput), '{"source":"agent_studio_run","actor":"user-one"}');
  assert.deepEqual(projectAccessFromAgentInput(toolInput), {
    actor: "user-one",
    actorGroups: ["group-object-readers"],
    organizationId: "org-one",
    spaceId: "space-one"
  });
  assert.deepEqual(platformSearchScopeFromAgentInput(toolInput), {
    actor: "user-one",
    actorGroups: ["group-object-readers"],
    organizationId: "org-one",
    spaceId: "space-one"
  });
  assert.deepEqual(agentRuntimeProviderActorFromAgentInput(toolInput), {
    userId: "user-one",
    organizationId: "org-one",
    teamId: "group-object-readers"
  });
  assert.deepEqual(tenantScopeFromAgentInput(toolInput), {
    organizationId: "org-one",
    spaceId: "space-one"
  });
});

it("rejects actor and credential fields that are not backed by server-owned Agent access", () => {
  assert.throws(
    () => objectAccessFromAgentInput({
      actor: "user-one",
      credentialActor: {
        userId: "user-one",
        teamIds: ["group-object-readers"],
        organizationId: "org-one",
        spaceId: "space-one"
      }
    }, "project-one", "dataset-one", "dataset"),
    /server-owned authorization context/
  );
  assert.throws(
    () => projectAccessFromAgentInput({ actor: "user-one", projectId: "project-one" }),
    /server-owned authorization context/
  );
  assert.throws(
    () => agentRuntimeProviderActorFromAgentInput({
      actor: "platform-admin",
      organizationId: "forged-org",
      credentialActor: { teamIds: ["forged-admins"] }
    }),
    /server-owned authorization context/
  );
  assert.throws(
    () => tenantScopeFromAgentInput({
      organizationId: "forged-org",
      spaceId: "forged-space"
    }),
    /server-owned authorization context/
  );
});
