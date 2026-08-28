import { describe, expect, it } from "vitest";
import {
  agentLiteRouteParams,
  buildAgentLiteRunUrl,
  isAgentLiteRoute
} from "./agentLiteRoute";

describe("agentLiteRoute", () => {
  it("recognizes the existing direct Agent Lite query flag", () => {
    expect(isAgentLiteRoute("?agentLite=1&agentId=agent-one")).toBe(true);
  });

  it("recognizes Agent Studio run-mode links", () => {
    expect(isAgentLiteRoute("?section=agentStudio&agentView=run&agentId=agent-one")).toBe(true);
  });

  it("ignores regular Agent Studio editor routes", () => {
    expect(isAgentLiteRoute("?section=agentStudio&agentId=agent-one")).toBe(false);
  });

  it("parses scoped runtime-agent route parameters", () => {
    expect(agentLiteRouteParams(
      "?section=agentStudio&agentView=run&agentId=agent-one&projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
    )).toEqual({
      agentId: "agent-one",
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent"
    });
  });

  it("builds the Agent Studio run-mode link as the default Lite URL", () => {
    expect(buildAgentLiteRunUrl({
      agentId: "agent-one",
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent"
    })).toBe(
      "/foundry/?section=agentStudio&agentView=run&agentId=agent-one&projectId=project-one&resourceId=resource-one&resourceType=runtime-agent"
    );
  });

  it("round-trips an anonymous access token in share links", () => {
    const liteUrl = buildAgentLiteRunUrl({
      agentId: "agent-one",
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      organizationId: "org-one",
      spaceId: "space-one",
      accessToken: "falt_v1_signed-token"
    });
    const parsed = new URL(liteUrl, "http://foundry.local");
    expect(parsed.searchParams.has("accessToken")).toBe(false);
    expect(parsed.hash).toBe("#accessToken=falt_v1_signed-token");
    expect(agentLiteRouteParams(parsed.search, parsed.hash)).toEqual({
      agentId: "agent-one",
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent",
      organizationId: "org-one",
      spaceId: "space-one",
      accessToken: "falt_v1_signed-token"
    });
  });

  it("continues to parse legacy query-token links", () => {
    expect(agentLiteRouteParams(
      "?agentId=agent-one&projectId=project-one&resourceId=resource-one&resourceType=runtime-agent&accessToken=falt_v1_legacy",
      ""
    )?.accessToken).toBe("falt_v1_legacy");
  });

  it("rejects incomplete or non-agent scope", () => {
    expect(agentLiteRouteParams("?agentLite=1&agentId=agent-one&projectId=project-one")).toBeNull();
    expect(agentLiteRouteParams(
      "?agentLite=1&agentId=agent-one&projectId=project-one&resourceId=resource-one&resourceType=runtime-workshop"
    )).toBeNull();
  });
});
