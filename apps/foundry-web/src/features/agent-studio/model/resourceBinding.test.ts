import { describe, expect, it } from "vitest";
import type { PlatformAgentDraftRecord } from "#shared/agents";
import type { PlatformProjectResourceRecord } from "../../../shared/types";
import {
  normalizeRuntimeAgentDraft,
  RUNTIME_AGENT_RESOURCE_TYPE,
  type RuntimeAgentResourceBinding,
  runtimeAgentBindingFromDraft,
  runtimeAgentBindingFromProjectResource,
  runtimeAgentBindingFromSelection,
  runtimeAgentRequestScope
} from "./resourceBinding";

describe("Agent Studio runtime-agent resource binding", () => {
  it("extracts only runtime-agent project resources", () => {
    const resource = projectResource();

    expect(runtimeAgentBindingFromProjectResource(resource)).toEqual({
      projectId: "project-1",
      resourceId: "agent-resource-1",
      resourceType: RUNTIME_AGENT_RESOURCE_TYPE,
      resourceName: "Support agent"
    });
    expect(runtimeAgentBindingFromProjectResource(projectResource({ resourceType: "runtime-logic" }))).toBeNull();
    expect(runtimeAgentBindingFromProjectResource({ projectId: "project-1", resourceType: RUNTIME_AGENT_RESOURCE_TYPE })).toBeNull();
  });

  it("extracts the binding from direct or nested selection payloads", () => {
    const resource = projectResource();

    expect(runtimeAgentBindingFromSelection({ type: "projectfile", id: resource.resourceId, payload: resource })).toMatchObject({
      projectId: "project-1",
      resourceId: "agent-resource-1",
      resourceType: RUNTIME_AGENT_RESOURCE_TYPE
    });
    expect(runtimeAgentBindingFromSelection({ type: "agentContext", id: resource.resourceId, payload: { resource } })).toMatchObject({
      resourceId: "agent-resource-1"
    });
  });

  it("normalizes draft and request payloads to the runtime-agent resource anchor", () => {
    const draft = agentDraft();
    const binding: RuntimeAgentResourceBinding = {
      projectId: "project-1",
      resourceId: "agent-resource-1",
      resourceType: RUNTIME_AGENT_RESOURCE_TYPE
    };
    const normalized = normalizeRuntimeAgentDraft(draft, binding);

    expect(runtimeAgentBindingFromDraft(normalized)).toEqual({
      ...binding,
      resourceName: "Support agent"
    });
    expect(normalized.projectBinding).toEqual(binding);
    expect(runtimeAgentRequestScope(binding)).toEqual({
      projectId: "project-1",
      resourceId: "agent-resource-1",
      resourceType: RUNTIME_AGENT_RESOURCE_TYPE,
      projectBinding: binding
    });
  });
});

function projectResource(patch: Partial<PlatformProjectResourceRecord> = {}): PlatformProjectResourceRecord {
  return {
    resourceId: "agent-resource-1",
    projectId: "project-1",
    name: "Support agent",
    kind: "workspace",
    resourceType: RUNTIME_AGENT_RESOURCE_TYPE,
    status: "draft",
    icon: "chat",
    createdAt: "2026-05-27T00:00:00.000Z",
    createdBy: "tester",
    updatedAt: "2026-05-27T00:00:00.000Z",
    updatedBy: "tester",
    tags: [],
    section: "agentStudio",
    ...patch
  };
}

function agentDraft(): PlatformAgentDraftRecord {
  return {
    agentId: "agent-1",
    name: "Support agent",
    description: "",
    agentType: "standard",
    status: "draft",
    projectId: "project-1",
    resourceId: "agent-resource-1",
    resourceType: RUNTIME_AGENT_RESOURCE_TYPE,
    projectBinding: {
      projectId: "project-1",
      resourceId: "agent-resource-1",
      resourceType: RUNTIME_AGENT_RESOURCE_TYPE
    },
    locationPath: "/Projects/Project/Agents",
    createdAt: "2026-05-27T00:00:00.000Z",
    updatedAt: "2026-05-27T00:00:00.000Z",
    createdBy: "tester",
    updatedBy: "tester",
    version: 1,
    model: "deepseek-v4-pro",
    temperature: 0,
    instructions: "Help the user.",
    variables: [],
    toolNames: [],
    objectSetIds: [],
    governance: {
      citationsRequired: true,
      approvalRequiredForWrites: true,
      feedbackEnabled: true
    }
  };
}
