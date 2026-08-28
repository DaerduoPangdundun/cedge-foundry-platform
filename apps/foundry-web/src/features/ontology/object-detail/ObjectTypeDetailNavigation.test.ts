import { describe, expect, it } from "vitest";
import {
  ontologyObjectTypeExplorerPath,
  ontologyObjectTypePermalink
} from "./ObjectTypeDetailNavigation";

describe("object type detail navigation", () => {
  it("builds a stable manager permalink without competing selections", () => {
    expect(ontologyObjectTypePermalink(
      "https://example.test/workspace/ontology/projects/project-one/action-types/old",
      "PortCall"
    )).toBe("/workspace/ontology/projects/project-one/object-types/PortCall");
  });

  it("includes the active project in shareable manager permalinks", () => {
    expect(ontologyObjectTypePermalink(
      "https://example.test/foundry/?section=files",
      "PortCall",
      "project-one"
    )).toBe(
      "/workspace/ontology/projects/project-one/object-types/PortCall"
    );
  });

  it("builds a type-level Object Explorer route", () => {
    expect(ontologyObjectTypeExplorerPath(
      "https://example.test/foundry/?section=ontology&projectId=old",
      "PortCall",
      "project-one"
    )).toBe(
      "/foundry/?section=objectExplorer&projectId=project-one&objectExplorerObjectTypeId=PortCall"
    );
  });
});
