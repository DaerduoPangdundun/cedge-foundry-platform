import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const AIP_LOGIC_SOURCE_MAX_LINES = 1000;

describe("AIP Logic architecture", () => {
  it("keeps production controllers, components, and models within the agreed file boundary", () => {
    const root = new URL("./", import.meta.url);
    const oversized = productionSourceFiles(root)
      .map((file) => ({
        file: file.pathname.replace(root.pathname, ""),
        lines: readFileSync(file, "utf8").trimEnd().split(/\r?\n/).length
      }))
      .filter(({ lines }) => lines > AIP_LOGIC_SOURCE_MAX_LINES);

    expect(oversized).toEqual([]);
  });

  it("keeps the root controller focused on orchestration", () => {
    const controller = readFileSync(new URL("./AipLogic.tsx", import.meta.url), "utf8");

    expect(controller).toContain('from "./AipLogicDraftModel"');
    expect(controller).toContain('from "./AipLogicHome"');
    expect(controller).not.toContain("function CreateLogicProjectDialog(");
    expect(controller).not.toContain("function addBuilderBlockToDraftDefinition(");
  });

  it("keeps canvas containers separate from their detailed editors", () => {
    const controlFlow = readFileSync(
      new URL("./builder/canvas/control-flow/ControlFlowBlocks.tsx", import.meta.url),
      "utf8"
    );
    const useLlm = readFileSync(
      new URL("./builder/canvas/use-llm/UseLlmBuilderCanvas.tsx", import.meta.url),
      "utf8"
    );

    expect(controlFlow).toContain('from "./ControlFlowBlockBodies"');
    expect(controlFlow).not.toContain("function ConditionalBlockBody(");
    expect(useLlm).toContain('from "./UseLlmConfiguration"');
    expect(useLlm).not.toContain("function LlmTypePickerRow(");
  });

  it("centers the shared initial canvas in draft and published function modes", () => {
    const canvasCards = readFileSync(
      new URL("./builder/canvas/shared/CanvasCards.css", import.meta.url),
      "utf8"
    );
    const initialFlowRule = canvasCards.match(/\.logic-builder-initial-flow-content\s*\{([^}]*)\}/)?.[1] ?? "";

    expect(initialFlowRule).toContain("width: min(960px, 100%);");
    expect(initialFlowRule).toContain("margin: 0 auto;");
  });
});

function productionSourceFiles(directory: URL): URL[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const child = new URL(entry.name + (entry.isDirectory() ? "/" : ""), directory);
    if (entry.isDirectory()) return productionSourceFiles(child);
    if (!entry.isFile() || !/\.(?:ts|tsx)$/.test(entry.name)) return [];
    return /\.(?:test|spec)\./.test(entry.name) ? [] : [child];
  });
}
