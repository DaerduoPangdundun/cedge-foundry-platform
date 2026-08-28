import { describe, expect, it } from "vitest";
import { createI18n } from "../../../../i18n";
import type { FoundryCodeProposal, FoundryCodeRepo, FoundryCodeRepositoryTemplate, Selection } from "../../../../shared/types";
import {
  codeHomeCardIdFromSelection,
  codeHomeCards,
  codeHomeTemplatesForCard,
  codeRepositoryOpenIntentFromSelection,
  filterCodeHomeCards,
  filterCodeHomePullRequests,
  filterCodeHomeRepos,
  selectCodeHomeCard,
  selectDeveloperHomeRepo,
  selectInitialCodeHomeTemplate
} from "./codeHomeModel";

const i18n = createI18n("en-US");

function makeTemplate(overrides: Partial<FoundryCodeRepositoryTemplate> = {}): FoundryCodeRepositoryTemplate {
  return {
    templateId: "pipeline-template",
    kind: "pipeline",
    name: "Pipeline template",
    description: "Build Python transforms",
    defaultName: "new-pipeline",
    languages: ["Python", "SQL"],
    capabilities: ["data transform"],
    tags: ["pipeline"],
    starterFiles: ["src/main.py"],
    ...overrides
  };
}

function makeRepo(overrides: Partial<FoundryCodeRepo> = {}): FoundryCodeRepo {
  return {
    repoId: "repo-pipeline",
    name: "Pipeline Repository",
    description: "Transform code",
    branch: "main",
    root: "/repos/pipeline",
    managed: true,
    kind: "pipeline",
    templateId: "pipeline-template",
    languages: ["Python"],
    updatedAt: "2026-05-24T10:00:00.000Z",
    capabilities: ["transform"],
    tags: ["pipeline"],
    ...overrides
  };
}

function makeProposal(overrides: Partial<FoundryCodeProposal> = {}): FoundryCodeProposal {
  return {
    proposalId: "proposal-1",
    repoId: "repo-pipeline",
    branch: "sandbox/change",
    targetBranch: "main",
    title: "Update pipeline",
    description: "Review the pipeline change.",
    status: "open",
    createdAt: "2026-07-28T00:00:00.000Z",
    createdBy: "user-1",
    changeSummary: {
      repoId: "repo-pipeline",
      branch: "sandbox/change",
      dirty: true,
      generatedAt: "2026-07-28T00:00:00.000Z",
      files: [],
      summary: { changedFiles: 0 }
    },
    checks: [],
    comments: [],
    reviews: [],
    ...overrides
  };
}

describe("code home model", () => {
  it("maps project new resource selections to code home cards", () => {
    expect(codeHomeCardIdFromSelection({
      type: "projectNewResource",
      id: "new-logic",
      payload: { resourceType: "runtime-logic" }
    })).toBe("functions");
    expect(codeHomeCardIdFromSelection({
      type: "projectNewResource",
      id: "new-pipeline",
      payload: { resourceType: "data-pipeline" }
    })).toBe("pipelines");
    expect(codeHomeCardIdFromSelection({
      type: "projectNewResource",
      id: "new-app",
      payload: { codeHomeCardId: "applications" }
    })).toBe("applications");
    expect(codeHomeCardIdFromSelection(null)).toBeNull();
  });

  it("extracts repository open intent from supported selections", () => {
    const direct: Selection = {
      type: "foundryCodeRepository",
      id: "repo-direct",
      payload: { repoId: "direct", entrypoint: "src/index.ts" }
    };
    const nested: Selection = {
      type: "projectRepository",
      id: "repo-nested",
      payload: { repo: { repoId: "nested", entrypoint: "main.py" } }
    };
    const fallback: Selection = {
      type: "foundryFilerepository",
      id: "repo-fallback",
      payload: {}
    };

    expect(codeRepositoryOpenIntentFromSelection(direct)).toEqual({ repoId: "direct", entrypoint: "src/index.ts" });
    expect(codeRepositoryOpenIntentFromSelection(nested)).toEqual({ repoId: "nested", entrypoint: "main.py" });
    expect(codeRepositoryOpenIntentFromSelection(fallback)).toEqual({ repoId: "fallback" });
    expect(codeRepositoryOpenIntentFromSelection({ type: "other", id: "repo-x", payload: {} })).toBeNull();
  });

  it("filters home cards by translated copy, hints, and template metadata", () => {
    const templates = [
      makeTemplate(),
      makeTemplate({
        templateId: "app-template",
        kind: "application",
        name: "Workshop OSDK app",
        description: "Create a React application",
        defaultName: "new-app",
        languages: ["TypeScript"],
        capabilities: ["osdk"],
        tags: ["workshop"]
      })
    ];

    expect(filterCodeHomeCards("osdk", templates, (key) => i18n.t(key)).map((card) => card.id)).toEqual(["functions", "applications"]);
    expect(filterCodeHomeCards("machine", templates, (key) => i18n.t(key)).map((card) => card.id)).toEqual(["models"]);
    expect(filterCodeHomeCards("", templates, (key) => i18n.t(key))).toHaveLength(codeHomeCards.length);
  });

  it("sorts and filters repositories for the home list", () => {
    const repos = [
      makeRepo({ repoId: "old", name: "Old Pipeline", updatedAt: "2026-05-23T10:00:00.000Z" }),
      makeRepo({
        repoId: "new",
        name: "Workshop Functions",
        kind: "function",
        languages: ["TypeScript"],
        capabilities: ["workshop"],
        updatedAt: "2026-05-24T12:00:00.000Z"
      })
    ];

    expect(filterCodeHomeRepos(repos, "").map((repo) => repo.repoId)).toEqual(["new", "old"]);
    expect(filterCodeHomeRepos(repos, "workshop").map((repo) => repo.repoId)).toEqual(["new"]);
  });

  it("filters persisted pull requests without fabricating review assignments", () => {
    const proposals = [
      makeProposal(),
      makeProposal({ proposalId: "proposal-2", title: "Blocked model", createdBy: "user-2", status: "blocked" })
    ];

    expect(filterCodeHomePullRequests(proposals, "all", "", "user-1")).toHaveLength(2);
    expect(filterCodeHomePullRequests(proposals, "vscode", "", "user-1").map((proposal) => proposal.proposalId)).toEqual(["proposal-1"]);
    expect(filterCodeHomePullRequests(proposals, "all", "model", "user-1").map((proposal) => proposal.proposalId)).toEqual(["proposal-2"]);
    expect(filterCodeHomePullRequests(proposals, "learn", "", "user-1")).toEqual([]);
  });

  it("selects templates and matching repositories for create/open flows", () => {
    const card = selectCodeHomeCard("functions");
    const templates = [
      makeTemplate(),
      makeTemplate({
        templateId: "function-template",
        kind: "function",
        name: "Function template",
        defaultName: "new-function"
      })
    ];
    const repos = [
      makeRepo({ repoId: "default" }),
      makeRepo({ repoId: "function-repo", name: "OSDK Function", languages: ["TypeScript"], capabilities: ["function"] })
    ];

    expect(card?.id).toBe("functions");
    expect(codeHomeTemplatesForCard(templates, card).map((template) => template.templateId)).toEqual(["function-template"]);
    expect(selectInitialCodeHomeTemplate(templates, card!)?.templateId).toBe("function-template");
    expect(selectDeveloperHomeRepo(repos, "default", card)?.repoId).toBe("function-repo");
    expect(selectDeveloperHomeRepo(repos, "default")?.repoId).toBe("default");
  });

});
