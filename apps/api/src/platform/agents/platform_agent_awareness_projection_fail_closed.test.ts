import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformAgentDraftRecord, PlatformAgentRunRequest } from "#shared/agents";
import type { PlatformProjectRecord, PlatformProjectService } from "../projects/platform_project_contract.js";
import { createPlatformAgentAwarenessProvider } from "./platform_agent_awareness_context.js";

const PROJECT_ID = "demo-manufacturing-ops";
const SECOND_PROJECT_ID = "supply-chain-control";

describe("platform agent awareness projection failures", () => {
  it("does not fan out project resources after projection search errors", async () => {
    const result = await collectWithProjects(async () => {
      throw new Error("agent awareness projection search failed");
    });
    assert.equal(result.listResourcesCalls(), 0);
    assert.equal(result.context?.account?.visibleProjectCount, 2);
    assert.match(result.context?.notes?.join("\n") ?? "", /Project resource projection search unavailable: agent awareness projection search failed/);
  });

  it("does not fan out project resources when projection search is not attached", async () => {
    const result = await collectWithProjects();
    assert.equal(result.listResourcesCalls(), 0);
    assert.equal(result.context?.account?.visibleProjectCount, 2);
    assert.match(result.context?.notes?.join("\n") ?? "", /Project resource projection search unavailable: Agent awareness project-resource projection search is not attached/);
  });
});

async function collectWithProjects(searchResources?: () => Promise<never>) {
  let listResourcesCalls = 0;
  const projects = {
    listProjects: async () => ({
      items: [project(PROJECT_ID, "Manufacturing Ops"), project(SECOND_PROJECT_ID, "Supply Chain Control")],
      page: { limit: 100, nextCursor: null }
    }),
    getProject: async (projectId: string) => ({ project: project(projectId, "Manufacturing Ops") }),
    listResourceTypes: async () => ({ resourceTypes: [] }),
    ...(searchResources ? { searchResources } : {}),
    listResources: async () => {
      listResourcesCalls += 1;
      throw new Error("projection failures must not fan out to listResources");
    }
  } as unknown as PlatformProjectService;
  const context = await createPlatformAgentAwarenessProvider({
    runtimeId: "test-runtime",
    projects,
    now: () => new Date("2026-06-19T00:00:00.000Z")
  }).collect({
    draft: { agentId: "agent-awareness-projection", name: "Awareness Projection Agent", resourceType: "runtime-agent" } as PlatformAgentDraftRecord,
    request: {
      actor: "operator-1",
      credentialActor: { userId: "operator-1", organizationId: "org-ops", spaceId: "space-ops" }
    } as PlatformAgentRunRequest,
    input: "what resources can I use?",
    maxProjects: 2,
    maxResources: 5
  });
  return { context, listResourcesCalls: () => listResourcesCalls };
}

function project(projectId: string, name: string): PlatformProjectRecord {
  return {
    projectId,
    name,
    description: `${name} description`,
    portfolio: "Operations",
    role: "owner",
    status: "active",
    icon: "projects",
    createdAt: "2026-06-01T00:00:00.000Z",
    createdBy: "operator-1",
    updatedAt: "2026-06-01T00:00:00.000Z",
    updatedBy: "operator-1",
    tags: ["ops"],
    members: []
  };
}
