import { describe, expect, it } from "vitest";
import {
  agentKnowledgeSessionScopeQuery,
  isSupportedAgentKnowledgeUploadFile
} from "./AgentKnowledgeUploadClient";

describe("AgentKnowledgeUploadClient", () => {
  it("builds an agent-resource scoped session query without a durable dataset id", () => {
    const query = new URLSearchParams(agentKnowledgeSessionScopeQuery({
      agentId: "agent-one",
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent"
    }));

    expect(Object.fromEntries(query)).toEqual({
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent"
    });
    expect(query.has("datasetId")).toBe(false);
  });

  it("accepts only the Office formats supported by session extraction", () => {
    expect(isSupportedAgentKnowledgeUploadFile({ name: "policy.DOCX", type: "" })).toBe(true);
    expect(isSupportedAgentKnowledgeUploadFile({
      name: "untitled",
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    })).toBe(true);
    expect(isSupportedAgentKnowledgeUploadFile({ name: "scan.pdf", type: "application/pdf" })).toBe(false);
  });
});
