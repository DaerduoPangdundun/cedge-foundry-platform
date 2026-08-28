import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("Workflow Lineage official node card", () => {
  it("uses the active graph color for the official title band and isolated icon cell", () => {
    const appRoot = basename(process.cwd()) === "foundry-web"
      ? process.cwd()
      : resolve(process.cwd(), "apps/foundry-web");
    const graphStyles = readFileSync(
      resolve(appRoot, "src/features/workflow-lineage/official/WorkflowLineageNodes.css"),
      "utf8"
    );
    const workflowSource = readFileSync(
      resolve(appRoot, "src/features/workflow-lineage/app/WorkflowLineageApp.tsx"),
      "utf8"
    );

    expect(workflowSource).toContain('"--workflow-lineage-node-accent": nodeAccent');
    expect(graphStyles).toContain(
      "background: color-mix(in srgb, var(--workflow-lineage-node-accent) 24%, #ffffff);"
    );
    expect(graphStyles).toContain("grid-template-columns: 28px minmax(0, 1fr) auto;");
    expect(graphStyles).toContain("color: var(--workflow-lineage-node-accent);");
  });
});
