import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  agentCreateRequestBodySchema,
  agentDraftUpdateRequestBodySchema
} from "./agent_request_schemas.js";

describe("agent request schemas", () => {
  it("accepts an empty speech model as an explicit TTS deselection", () => {
    assert.equal(agentCreateRequestBodySchema.safeParse({
      name: "CAD Agent",
      model: "Qwen3.8-27B-AEON-ULTIMATE-UNCENSORED-NVFP4",
      speechModel: ""
    }).success, true);
    assert.equal(agentDraftUpdateRequestBodySchema.safeParse({
      model: "Qwen3.8-27B-AEON-ULTIMATE-UNCENSORED-NVFP4",
      speechModel: ""
    }).success, true);
  });

  it("still rejects blank or malformed speech model identifiers", () => {
    assert.equal(agentDraftUpdateRequestBodySchema.safeParse({ speechModel: "   " }).success, false);
    assert.equal(agentDraftUpdateRequestBodySchema.safeParse({ speechModel: 42 }).success, false);
  });
});
