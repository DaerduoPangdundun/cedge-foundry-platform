import type {
  LogicEvalSuiteDefinition,
  LogicFunctionDefinition
} from "#shared/logic";
import { defaultLogicText } from "../models/platform_logic_text_model.js";

function smokeInput(definition: LogicFunctionDefinition): Record<string, unknown> {
  return Object.fromEntries(definition.inputs
    .filter((input) => input.required || input.id === "sessionRid")
    .map((input) => [
      input.id,
      input.id === "userInput"
        ? "Verify that the chatbot can produce a governed response."
        : input.id === "sessionRid"
          ? null
        : input.type === "string"
          ? "smoke test"
          : null
    ]));
}

export function defaultEvalCaseDefinition(
  definition: LogicFunctionDefinition,
  suiteId: string
): NonNullable<LogicEvalSuiteDefinition["caseDefinitions"]>[number] {
  return {
    id: `${suiteId}.case-1`,
    title: "Published chatbot smoke case",
    input: smokeInput(definition),
    expectedStatus: "completed",
    requiredOutputKeys: definition.outputs.filter((output) => output.required).map((output) => output.id)
  };
}

export function dynamicEvalSuitesFromFunctions(
  definitions: Iterable<LogicFunctionDefinition>
): Map<string, LogicEvalSuiteDefinition> {
  const suites = new Map<string, LogicEvalSuiteDefinition>();
  for (const definition of definitions) {
    for (const suiteId of definition.evalSuiteIds) {
      suites.set(suiteId, {
        id: suiteId,
        functionId: definition.id,
        title: `${defaultLogicText(definition.title, definition.id)} smoke eval`,
        status: "active",
        cases: 1,
        metrics: ["completes_read_only"],
        caseDefinitions: [defaultEvalCaseDefinition(definition, suiteId)]
      });
    }
  }
  return suites;
}
