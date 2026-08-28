import { describe, expect, it } from "vitest";
import { createI18n } from "../../../../../i18n";
import type { LogicDraftBuilderConfig } from "../../logic-models";
import {
  applyLogicBlockTool,
  buildFormattedSearchOutputFields,
  buildLogicBlockToolSpecs,
  buildSemanticSearchFields,
  buildSemanticSearchSummary,
  buildUseLlmSummary,
  initialBlockToolState,
  logicBlockStateClassName,
  restoreLogicBlock
} from "./BlockToolModel";

const i18n = createI18n("en-US");

describe("BlockToolModel", () => {
  it("applies block tool state changes and notice keys", () => {
    const disabled = applyLogicBlockTool(initialBlockToolState, "disabled");
    expect(disabled.state.disabled).toBe(true);
    expect(disabled.noticeKey).toBe("logic.blockToolDisabled");

    const collapsed = applyLogicBlockTool(disabled.state, "collapse");
    expect(collapsed.state.collapsed).toBe(true);
    expect(collapsed.noticeKey).toBe("logic.blockToolCollapsed");

    const copied = applyLogicBlockTool(collapsed.state, "copy");
    expect(copied.copySummary).toBe(true);
    expect(copied.noticeKey).toBe("logic.blockToolCopied");

    const removed = applyLogicBlockTool(collapsed.state, "remove");
    expect(removed.state.removed).toBe(true);
    expect(removed.noticeKey).toBe("logic.blockToolRemoved");

    const restored = restoreLogicBlock(removed.state);
    expect(restored.state.removed).toBe(false);
    expect(restored.noticeKey).toBe("logic.blockToolRestored");
  });

  it("builds tool specs from state", () => {
    const state = { ...initialBlockToolState, collapsed: true, disabled: true, hidden: true, swapped: true };
    const tools = buildLogicBlockToolSpecs(state, true);

    expect(tools.map((tool) => tool.id)).toEqual([
      "test",
      "swap",
      "run",
      "visibility",
      "copy",
      "disabled",
      "collapse",
      "remove"
    ]);
    expect(tools.find((tool) => tool.id === "visibility")).toMatchObject({
      icon: "eye-open",
      labelKey: "logic.blockToolShow",
      pressed: true
    });
    expect(tools.find((tool) => tool.id === "copy")).toMatchObject({
      icon: "duplicate",
      labelKey: "logic.blockToolCopy"
    });
    expect(tools.find((tool) => tool.id === "disabled")).toMatchObject({
      icon: "tick-circle",
      labelKey: "logic.blockToolEnable",
      pressed: true
    });
    expect(tools.find((tool) => tool.id === "collapse")).toMatchObject({
      icon: "chevron-down",
      labelKey: "logic.blockToolExpand",
      pressed: true
    });
  });

  it("builds state class names without leaking removed state into CSS", () => {
    expect(logicBlockStateClassName({
      collapsed: true,
      disabled: true,
      hidden: true,
      removed: true,
      swapped: true
    })).toBe("is-collapsed is-disabled is-hidden is-swapped");
  });

  it("builds semantic search fields and summaries for configured blocks", () => {
    expect(buildSemanticSearchFields(true, i18n.t)).toEqual([
      {
        icon: "cube",
        labelKey: "logic.objectSet",
        placeholder: "Project objects"
      },
      {
        labelKey: "logic.propertyToSearch",
        placeholder: "Embedding"
      },
      {
        icon: "citation",
        labelKey: "logic.numberReturnedObjects",
        placeholder: "10",
        prefix: "Integer",
        stepped: true
      },
      {
        icon: "citation",
        labelKey: "logic.query",
        placeholder: "reportText"
      }
    ]);

    expect(buildSemanticSearchSummary(true, i18n.t)).toContain("Object set: Project objects");
    expect(buildFormattedSearchOutputFields(i18n.t).map((field) => field.labelKey)).toEqual([
      "logic.extractedText",
      "logic.maximumNumberObjects",
      "logic.separator"
    ]);
  });

  it("builds use LLM summaries from current config", () => {
    const config: LogicDraftBuilderConfig = {
      evidenceToolEnabled: true,
      model: "registered-chat-model",
      outputType: "string",
      systemPrompt: "  Triage incident reports.  ",
      taskPrompt: ""
    };

    expect(buildUseLlmSummary(config, "Use LLM", i18n.t)).toBe([
      "Use LLM",
      "System prompt: Triage incident reports.",
      "Tools: search.evidence",
      `${i18n.t("logic.taskPrompt")}: ${i18n.t("logic.noValueSet")}`,
      "Model: registered-chat-model"
    ].join("\n"));
  });
});
