import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformAgentDraftRecord } from "#shared/agents";
import {
  platformAgentIdFromPublishedAppId,
  platformAgentPublishedAppSummary
} from "./platform_agent_apps.js";

describe("platform agent published apps", () => {
  it("exposes Agent Lite links through the Agent Studio run route", () => {
    const summary = platformAgentPublishedAppSummary(agentDraft({
      agentId: "agent one",
      projectId: "project one",
      resourceId: "runtime-agent:agent one"
    }));

    assert.equal(
      summary.links.lite,
      "/foundry/?section=agentStudio&agentView=run&agentId=agent+one&projectId=project+one&resourceId=runtime-agent%3Aagent+one&resourceType=runtime-agent"
    );
  });

  it("maps published app ids back to runtime agent ids for detail reads", () => {
    assert.equal(platformAgentIdFromPublishedAppId("agent:agent-one"), "agent-one");
    assert.equal(platformAgentIdFromPublishedAppId("73e37bf8-6842-40b9"), "73e37bf8-6842-40b9");
  });
});

function agentDraft(overrides: Partial<PlatformAgentDraftRecord> = {}): PlatformAgentDraftRecord {
  const timestamp = "2026-07-07T00:00:00.000Z";
  const projectId = overrides.projectId ?? "project-one";
  const resourceId = overrides.resourceId ?? "resource-one";
  const resourceType = overrides.resourceType ?? "runtime-agent";
  return {
    agentId: overrides.agentId ?? "agent-one",
    name: overrides.name ?? "Agent One",
    description: "Test agent",
    agentType: "standard",
    status: overrides.status ?? "published",
    projectId,
    resourceId,
    resourceType,
    projectBinding: {
      projectId,
      resourceId,
      resourceType
    },
    locationPath: "/Foundry Platform/Agents",
    createdAt: timestamp,
    updatedAt: timestamp,
    createdBy: "tester",
    updatedBy: "tester",
    publishedAt: timestamp,
    publishedBy: "tester",
    version: 1,
    model: "runtime-default",
    temperature: 0,
    instructions: "Use configured runtime context only.",
    variables: [],
    toolNames: [],
    objectSetIds: [],
    governance: {
      citationsRequired: true,
      approvalRequiredForWrites: true,
      feedbackEnabled: true
    },
    ...overrides
  };
}
