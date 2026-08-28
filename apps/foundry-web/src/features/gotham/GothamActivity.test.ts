import { describe, expect, it } from "vitest";
import { partitionActivityItems } from "./GothamActivity";

describe("Gotham activity information architecture", () => {
  it("keeps current object snapshots out of the immutable audit trail", () => {
    const items = [
      { kind: "application_audit" as const, id: "application" },
      { kind: "object_snapshot" as const, id: "snapshot" },
      { kind: "governance_audit" as const, id: "governance" }
    ];

    const result = partitionActivityItems(items);

    expect(result.auditItems.map((item) => item.id)).toEqual(["application", "governance"]);
    expect(result.snapshotItems.map((item) => item.id)).toEqual(["snapshot"]);
  });
});
