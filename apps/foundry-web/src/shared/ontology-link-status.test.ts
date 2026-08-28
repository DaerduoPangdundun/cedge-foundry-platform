import { describe, expect, it } from "vitest";
import { ontologyLinkDisplayStatus } from "./ontology-link-status";

describe("ontologyLinkDisplayStatus", () => {
  it("uses one status precedence for link detail and object link rows", () => {
    expect(ontologyLinkDisplayStatus({ implemented: true })).toBe("ready");
    expect(ontologyLinkDisplayStatus({ implemented: false, status: "blocked", developmentStatus: "active" })).toBe("blocked");
    expect(ontologyLinkDisplayStatus({ implemented: false, status: "", developmentStatus: "active" })).toBe("active");
    expect(ontologyLinkDisplayStatus({ implemented: false })).toBe("planned");
  });
});
