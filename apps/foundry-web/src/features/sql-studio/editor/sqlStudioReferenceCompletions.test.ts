import { describe, expect, it } from "vitest";
import { sqlStudioReferenceCompletions } from "./sqlStudioReferenceCompletions";

describe("SQL Studio reference completions", () => {
  it("offers official reference-qualified dataset identifiers", () => {
    expect(sqlStudioReferenceCompletions([{
      name: "port_readiness",
      path: "/Project/analytics_tables/port_readiness",
      rid: "ri.foundry.main.dataset.port-readiness",
      references: [{
        name: "audit",
        type: "branch",
        snapshotVersion: 3
      }]
    }])).toEqual([{
      label: "port_readiness.branch_audit",
      detail: "branch at snapshot v3 · /Project/analytics_tables/port_readiness",
      filterText: "audit branch port_readiness /Project/analytics_tables/port_readiness ri.foundry.main.dataset.port-readiness",
      insertText: "`/Project/analytics_tables/port_readiness`.`branch_audit`"
    }]);
  });
});
