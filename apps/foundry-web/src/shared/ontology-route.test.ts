import { describe, expect, it } from "vitest";
import {
  ontologyCategoryPath,
  ontologyManagerViewPath,
  ontologyResourcePath,
  ontologyWorkspacePath,
  parseOntologyCanonicalRoute
} from "./ontology-route";

describe("canonical Ontology routes", () => {
  it("round trips resource identity through path segments", () => {
    const path = ontologyResourcePath({
      projectId: "project Singapore",
      resourceType: "function",
      resourceId: "ri.cedgeco.main.logic-function.4c3f",
      page: "publication"
    });

    expect(path).toBe(
      "/workspace/ontology/projects/project%20Singapore/functions/ri.cedgeco.main.logic-function.4c3f/publication"
    );
    expect(parseOntologyCanonicalRoute(path)).toEqual({
      projectId: "project Singapore",
      resourceType: "function",
      resourceId: "ri.cedgeco.main.logic-function.4c3f",
      page: "publication"
    });
  });

  it("supports manager, category, and project landing routes", () => {
    expect(ontologyWorkspacePath("project-one")).toBe(
      "/workspace/ontology/projects/project-one"
    );
    expect(parseOntologyCanonicalRoute(ontologyManagerViewPath("project-one", "history"))).toEqual({
      projectId: "project-one",
      view: "history"
    });
    expect(parseOntologyCanonicalRoute(ontologyCategoryPath("project-one", "interfaces"))).toEqual({
      projectId: "project-one",
      category: "interfaces"
    });
  });

  it("does not parse the removed query-string route contract", () => {
    expect(parseOntologyCanonicalRoute(
      "/foundry/?section=ontology&projectId=project-one&functionId=logic.published.logic-draft-old"
    )).toBeNull();
    expect(parseOntologyCanonicalRoute(
      "/workspace/ontology/projects/project-one/functions/function-one/overview/extra"
    )).toBeNull();
  });
});
