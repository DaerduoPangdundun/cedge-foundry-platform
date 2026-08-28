import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

describe("Foundry bundle boundaries", () => {
  it("keeps the Notepad document protocol out of the global shared runtime", async () => {
    const viteConfig = await readFile(new URL("../../vite.config.ts", import.meta.url), "utf8");

    expect(viteConfig).toContain(
      'normalizedId.endsWith("/packages/shared/src/notepad.ts")) return "shared-notepad"'
    );
    expect(viteConfig).toContain(
      'normalizedId.endsWith("/packages/shared/src/vertex.ts")) return "shared-vertex"'
    );
  });

  it("keeps feature protocols out of application-shell resource identity", async () => {
    const resourceTypes = await readFile(new URL("../shared/project-resource-types.ts", import.meta.url), "utf8");
    const foundryModel = await readFile(new URL("../shared/foundry-model.ts", import.meta.url), "utf8");
    const foundryDraftModel = await readFile(new URL("../shared/foundry-draft-model.ts", import.meta.url), "utf8");

    expect(resourceTypes).toContain('from "#shared/projects"');
    expect(resourceTypes).not.toMatch(/#shared\/(?:pipeline|machinery|models)/u);
    expect(foundryModel).toContain('from "#shared/ontology-property-types"');
    expect(foundryDraftModel).toContain('from "#shared/ontology-property-types"');
  });

  it("does not force lazy feature models into the global shared runtime", async () => {
    const viteConfig = await readFile(new URL("../../vite.config.ts", import.meta.url), "utf8");

    expect(viteConfig).toContain('normalizedId.endsWith("/apps/foundry-web/src/shared/create-object-type-model.ts")');
    expect(viteConfig).toContain('return "feature-ontology-create-object-type-model"');
    expect(viteConfig).toContain('normalizedId.endsWith("/apps/foundry-web/src/shared/ontology-model.ts")');
    expect(viteConfig).toContain('return "feature-ontology-shared-model"');
    expect(viteConfig).toContain('normalizedId.endsWith("/apps/foundry-web/src/shared/action-form-sections.ts")');
    expect(viteConfig).toContain('return "feature-ontology-action-form-sections"');
    expect(viteConfig).toContain('normalizedId.endsWith("/apps/foundry-web/src/shared/authGrantPresentation.ts")');
    expect(viteConfig).toContain('return "feature-auth-grant-presentation"');
    expect(viteConfig).toContain('normalizedId.endsWith("/apps/foundry-web/src/shared/foundry-draft-model.ts")');
    expect(viteConfig).toContain('return "app-foundry-draft-projection"');
    expect(viteConfig).toContain('normalizedId.endsWith("/apps/foundry-web/src/shared/foundry-model.ts")');
    expect(viteConfig).toContain('return "app-foundry-object-model"');
    expect(viteConfig).toContain('normalizedId.endsWith("/apps/foundry-web/src/shared/contour-analysis-session.ts")');
    expect(viteConfig).toContain('return "app-workspace-selection-session"');
  });

  it("loads the heavy Foundry draft projection only when draft data or interactions require it", async () => {
    const runtimeDataHook = await readFile(new URL("./hooks/useFoundryRuntimeData.ts", import.meta.url), "utf8");
    const runtimeViewHook = await readFile(new URL("./hooks/useWorkspaceRuntimeView.ts", import.meta.url), "utf8");
    const ontologyActionsHook = await readFile(new URL("./hooks/useOntologyWorkspaceActions.ts", import.meta.url), "utf8");

    expect(runtimeDataHook).toContain('await import("../../shared/foundry-draft-model")');
    expect(runtimeDataHook).not.toContain('from "../../shared/foundry-draft-model"');
    expect(runtimeViewHook).not.toContain("foundry-draft-model");
    expect(ontologyActionsHook).toContain('await import("../../shared/foundry-draft-model")');
    expect(ontologyActionsHook).not.toContain('from "../../shared/foundry-draft-model"');
  });

  it("loads the full Foundry object model only for ontology interactions and feature routes", async () => {
    const ontologyActionsHook = await readFile(new URL("./hooks/useOntologyWorkspaceActions.ts", import.meta.url), "utf8");
    const objectDetailModel = await readFile(new URL("../shared/ontology-object-detail-model.ts", import.meta.url), "utf8");

    expect(ontologyActionsHook).toContain('await import("../../shared/foundry-model")');
    expect(ontologyActionsHook).not.toContain('from "../../shared/foundry-model"');
    expect(objectDetailModel).not.toContain('from "./foundry-model"');
    expect(objectDetailModel).toContain('from "./ontology-relations"');
  });

  it("loads workspace selection session parsing only for restoration and selection interactions", async () => {
    const appSource = await readFile(new URL("./App.tsx", import.meta.url), "utf8");

    expect(appSource).toContain('import("../shared/contour-analysis-session")');
    expect(appSource).toContain('import("./workspaceSqlTableRouteSelection")');
    expect(appSource).not.toContain('from "../shared/contour-analysis-session"');
    expect(appSource).not.toContain('from "./workspaceSqlTableRouteSelection"');
  });
});
