import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { scoreText } from "./memory_core.js";

describe("keyword memory scoring", () => {
  it("ranks a distinctive multi-word policy topic above generic school prose", () => {
    const query = "What measures does the EDB public page recommend for preventing sexual harassment in schools? Cite the source.";
    const exact = scoreText(query, "EDB prevention of sexual harassment in schools: written policy, awareness and complaint handling.");
    const generic = scoreText(query, "EDB public information page for schools. Cite the official source and complete human review.");

    assert.ok(exact > generic, `expected exact topic score ${exact} to exceed generic score ${generic}`);
  });

  it("normalizes punctuation and preserves useful CJK topic matching", () => {
    assert.ok(scoreText("学校性骚扰预防措施？", "教育局：学校应制定性骚扰预防政策及投诉机制。") > 0);
    assert.equal(scoreText("学校性骚扰预防措施？", "unrelated admissions fee schedule"), 0);
  });
});
