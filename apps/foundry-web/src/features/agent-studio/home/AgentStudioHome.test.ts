import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { filterAgentHomeRows, projectDisplayName } from "./AgentStudioHome";
import type { AgentHomeRow } from "../model/types";

describe("projectDisplayName", () => {
  it("shows only the project name instead of the internal portfolio path", () => {
    expect(projectDisplayName({ name: "新加坡航运" }, "未选择项目")).toBe("新加坡航运");
  });

  it("uses the fallback when no project is selected", () => {
    expect(projectDisplayName(null, "未选择项目")).toBe("未选择项目");
  });
});

describe("AgentStudioHome boundaries", () => {
  it("keeps platform AI design scenarios out of the chatbot resource home", () => {
    const source = readFileSync(resolve(process.cwd(), "apps/foundry-web/src/features/agent-studio/home/AgentStudioHome.tsx"), "utf8");

    expect(source).not.toContain("AgentWorkflowCatalog");
    expect(source).not.toContain("aiDesign");
  });
});

describe("filterAgentHomeRows", () => {
  const rows: AgentHomeRow[] = [{
    id: "resource-one",
    agentId: "agent-one",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "runtime-agent",
    title: "Admissions Assistant",
    subtitle: "resource-one",
    createdBy: "user-one",
    lastModified: "Aug 10, 2026",
    status: "draft"
  }, {
    id: "resource-two",
    agentId: "agent-two",
    projectId: "project-one",
    resourceId: "resource-two",
    resourceType: "runtime-agent",
    title: "Parent Mailbox Agent",
    subtitle: "resource-two",
    createdBy: "user-two",
    lastModified: "Aug 9, 2026",
    status: "published"
  }];

  it("returns all loaded project agents when the query is empty", () => {
    expect(filterAgentHomeRows(rows, "")).toEqual(rows);
  });

  it("matches names, resource ids, actors, and statuses case-insensitively", () => {
    expect(filterAgentHomeRows(rows, "MAILBOX").map((row) => row.agentId)).toEqual(["agent-two"]);
    expect(filterAgentHomeRows(rows, "resource-one").map((row) => row.agentId)).toEqual(["agent-one"]);
    expect(filterAgentHomeRows(rows, "published").map((row) => row.agentId)).toEqual(["agent-two"]);
  });
});
