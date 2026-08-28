import { describe, expect, it } from "vitest";
import type { ActionParameter } from "../../../../../shared/types";
import type { ConditionVariableOption } from "./control-flow-shared";
import {
  actionBindingValueForTypedInput,
  decodeActionLiteralBinding,
  encodeActionLiteralBinding,
  rankActionBindingOptions,
  resolveActionBindingSelection,
  sourceMatchesActionQuery
} from "./action-binding-model";

describe("action binding model", () => {
  it("resolves selected structured fields from source.property refs", () => {
    const selection = resolveActionBindingSelection("triage.category", bindingOptions);

    expect(selection.option?.id).toBe("triage");
    expect(selection.field?.id).toBe("category");
    expect(selection.literalValue).toBeNull();
  });

  it("ranks structured fields ahead of their parent source for matching action parameters", () => {
    const ranked = rankActionBindingOptions(bindingOptions, parameter("category", "Category"));

    expect(ranked[0]?.id).toBe("triage");
    expect(ranked[0]?.fields?.[0]?.id).toBe("category");
  });

  it("matches source search queries against field names", () => {
    expect(sourceMatchesActionQuery(bindingOptions[0], "severity")).toBe(true);
    expect(sourceMatchesActionQuery(bindingOptions[1], "severity")).toBe(false);
  });

  it("encodes and decodes typed literal values", () => {
    expect(encodeActionLiteralBinding("3", "number")).toBe("literal:3");
    expect(decodeActionLiteralBinding("literal:true")).toBe("true");
    expect(decodeActionLiteralBinding("literal:\"Gold\"")).toBe("Gold");
  });

  it("prefers exact variable references over typed literal values", () => {
    expect(actionBindingValueForTypedInput("supportRequestText", "string", bindingOptions)).toBe("supportRequestText");
    expect(actionBindingValueForTypedInput("triage.category", "string", bindingOptions)).toBe("triage.category");
    expect(actionBindingValueForTypedInput("VIP", "string", bindingOptions)).toBe("literal:\"VIP\"");
  });
});

function parameter(id: string, label: string): ActionParameter {
  return { id, label, required: false, type: "string" };
}

const bindingOptions: ConditionVariableOption[] = [
  {
    detail: "Block output",
    fields: [
      {
        icon: "citation",
        id: "category",
        label: "category",
        matchKeys: ["triage.category"],
        type: "string"
      },
      {
        icon: "citation",
        id: "severity",
        label: "severity",
        matchKeys: ["triage.severity"],
        type: "string"
      }
    ],
    icon: "data-lineage",
    id: "triage",
    label: "Triage",
    matchKeys: ["triage"]
  },
  {
    detail: "Function input",
    icon: "citation",
    id: "supportRequestText",
    label: "Support Request Text"
  }
];
