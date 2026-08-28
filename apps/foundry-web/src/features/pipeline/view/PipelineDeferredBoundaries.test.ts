import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

const viewDirectory = new URL("./", import.meta.url);

describe("Pipeline deferred boundaries", () => {
  it("keeps project-bar dialogs behind user-triggered lazy imports", async () => {
    const source = await readFile(new URL("PipelineProjectBar.tsx", viewDirectory), "utf8");

    for (const modulePath of [
      "../mapping/PipelineMappingBlueprintImportDialog",
      "./PipelineVersionControlDialogs",
      "./PipelineManageBranchesDialog",
      "./PipelineBuildSettingsDialog",
      "./PipelineDetailsDrawer"
    ]) {
      expect(source).toContain(`import(\"${modulePath}\")`);
      expect(source).not.toContain(`from \"${modulePath}\"`);
    }

    for (const openState of [
      "branchDialogOpen",
      "buildSettingsOpen",
      "detailsOpen",
      "proposalDialogOpen",
      "manageBranchesOpen",
      "mappingImportOpen"
    ]) {
      expect(source).toContain(`{${openState} ? (`);
    }
  });

  it("does not request interaction overlays to render notifications", async () => {
    const appView = await readFile(new URL("PipelineBuilderAppView.tsx", viewDirectory), "utf8");
    const overlays = await readFile(new URL("PipelineBuilderOverlays.tsx", viewDirectory), "utf8");

    expect(appView).toContain("interactionOverlaysActive ? (");
    expect(appView).toContain("<PipelineNotificationLayer {...notificationProps} />");
    expect(overlays).not.toContain("PipelineNotificationLayer");
  });

  it("loads transform recomputation only when a parameter or custom function changes", async () => {
    const source = await readFile(
      new URL("../controllers/usePipelineWorkspaceDomainCommands.ts", viewDirectory),
      "utf8"
    );
    const parametersPanel = await readFile(
      new URL("../panels/PipelineParametersPanel.tsx", viewDirectory),
      "utf8"
    );

    expect(source).toContain('await import("../domain/pipelineParametersModel")');
    expect(source).toContain('await import("../domain/pipelineCustomFunctionsModel")');
    expect(source).not.toContain('from "../domain/pipelineParametersModel"');
    expect(source).not.toContain('from "../domain/pipelineCustomFunctionsModel"');
    expect(parametersPanel).toContain('from "../domain/pipelineParameterUsageModel"');
    expect(parametersPanel).not.toContain('from "../domain/pipelineParametersModel"');
  });
});
