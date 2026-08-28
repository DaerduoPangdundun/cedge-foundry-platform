import { describe, expect, it } from "vitest";
import {
  parseDecisionExplanationDocument,
  selectRestorableDecisionExplanationRun
} from "./gothamDecisionExplanationClient";

describe("Gotham bounded Decision Explanation", () => {
  const allowed = new Set(["C1", "C2", "C3", "C4"]);

  it("accepts a structured explanation only when every claim cites the current catalog", () => {
    const document = parseDecisionExplanationDocument(JSON.stringify({
      headline: "A governed decision remains pending",
      summary: "The persisted run produced feasible trade-offs, while approval remains outside the model boundary.",
      findings: [{ statement: "Two options are on the Pareto frontier.", citationIds: ["C3"] }],
      assumptions: [{ statement: "Operating conditions are scenario assumptions.", citationIds: ["C1"] }],
      uncertainties: [{ statement: "No authoritative actual outcome is available.", citationIds: ["C4"] }],
      recommendation: { statement: "Review the feasible options before approval.", citationIds: ["C3", "C4"] }
    }), allowed);

    expect(document.findings[0]?.citationIds).toEqual(["C3"]);
    expect(document.recommendation.citationIds).toEqual(["C3", "C4"]);
  });

  it("rejects uncited or foreign claims instead of displaying plausible prose", () => {
    const base = {
      headline: "Decision",
      summary: "Summary",
      findings: [{ statement: "Finding", citationIds: ["C3"] }],
      assumptions: [{ statement: "Assumption", citationIds: ["C1"] }],
      uncertainties: [{ statement: "Uncertainty", citationIds: ["C4"] }],
      recommendation: { statement: "Recommendation", citationIds: ["C3"] }
    };
    expect(() => parseDecisionExplanationDocument(JSON.stringify({
      ...base,
      findings: [{ statement: "Unsupported", citationIds: [] }]
    }), allowed)).toThrow(/must cite only identifiers/);
    expect(() => parseDecisionExplanationDocument(JSON.stringify({
      ...base,
      recommendation: { statement: "Foreign evidence", citationIds: ["C99"] }
    }), allowed)).toThrow(/must cite only identifiers/);
  });

  it("rejects non-JSON model output", () => {
    expect(() => parseDecisionExplanationDocument("A persuasive but unstructured answer", allowed)).toThrow(/valid JSON/);
  });

  it("restores the newest valid cited result without letting a truncated run poison history", () => {
    const digest = "decision-context-v1";
    const marker = `[decision-context-digest:sha256:${digest}]`;
    const validAnswer = JSON.stringify({
      headline: "Decision",
      summary: "Summary",
      findings: [{ statement: "Finding", citationIds: ["C3"] }],
      assumptions: [{ statement: "Assumption", citationIds: ["C1"] }],
      uncertainties: [{ statement: "Uncertainty", citationIds: ["C4"] }],
      recommendation: { statement: "Recommendation", citationIds: ["C3"] }
    });
    const selected = selectRestorableDecisionExplanationRun([
      { status: "completed", input: marker, answer: validAnswer.slice(0, 80) },
      { status: "completed", input: marker, answer: validAnswer },
      { status: "completed", input: marker, answer: validAnswer }
    ], digest, allowed);

    expect(selected?.answer).toBe(validAnswer);
  });

  it("remains fail-closed when every matching persisted result is invalid", () => {
    const digest = "decision-context-v2";
    const marker = `[decision-context-digest:sha256:${digest}]`;
    expect(() => selectRestorableDecisionExplanationRun([
      { status: "completed", input: marker, answer: "{\"headline\":\"truncated" },
      { status: "completed", input: "different context", answer: "{}" }
    ], digest, allowed)).toThrow(/valid JSON/);
  });
});
