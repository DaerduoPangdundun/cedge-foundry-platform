import { describe, expect, it } from "vitest";
import { createI18n } from "../../../i18n";
import type { LogicFunctionDefinition } from "../../../shared/types";
import { buildTaskPrompt } from "./logic-run-utils";

describe("buildTaskPrompt", () => {
  it("uses variable references instead of generated sample values", () => {
    const prompt = buildTaskPrompt(
      testDefinition,
      {
        id: "complaintText",
        label: "Complaint text",
        required: true,
        type: "string"
      },
      createI18n("en-US")
    );

    expect(prompt).toContain("Complaint text: complaintText");
    expect(prompt).not.toContain("sample");
    expect(prompt).not.toContain("Broken shower");
    expect(prompt).not.toContain("Sample item");
  });
});

const testDefinition: LogicFunctionDefinition = {
  id: "quality_complaint_triage",
  title: "Quality complaint triage",
  description: "Classify the complaint category and severity.",
  version: "0.1.0",
  status: "draft",
  inputs: [],
  outputs: [],
  blocks: [],
  toolBindings: [],
  actionBindings: [],
  ontologyBinding: {
    objectTypeIds: [],
    readPolicy: "current_user"
  },
  execution: {
    defaultMode: "proposal",
    allowedModes: ["proposal"],
    reviewPolicy: "proposal_required",
    auditLevel: "block"
  },
  evalSuiteIds: [],
  tags: [],
  updatedAt: "2026-06-03T00:00:00.000Z"
};
