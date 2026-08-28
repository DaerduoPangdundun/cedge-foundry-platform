import assert from "node:assert/strict";
import test from "node:test";
import {
  isPublishedFunctionRid,
  newPublishedFunctionRid,
  publishedFunctionIdForDraft
} from "./platform_logic_function_model.js";
import { publishLogicDraftIntoCache } from "./platform_logic_function_cache.js";

test("published Functions use the canonical RID namespace", () => {
  const first = newPublishedFunctionRid();
  const second = newPublishedFunctionRid();

  assert.match(first, /^ri\.cedgeco\.main\.logic-function\.[a-f0-9-]{36}$/);
  assert.match(second, /^ri\.cedgeco\.main\.logic-function\.[a-f0-9-]{36}$/);
  assert.notEqual(first, second);
  assert.equal(isPublishedFunctionRid(first), true);
  assert.equal(isPublishedFunctionRid("logic.published.logic-draft-old"), false);
});

test("persisted canonical Function RIDs remain stable", () => {
  const functionRid = "ri.cedgeco.main.logic-function.5ddf92a2-e3c7-467e-a503-b80b7b834588";
  assert.equal(publishedFunctionIdForDraft({
    draftId: "logic-draft-unrelated",
    publishedFunctionId: functionRid
  }), functionRid);
});

test("legacy stored identities are rejected and are never valid aliases", () => {
  const legacy = "logic.published.logic-draft-5ddf92a2-e3c7-467e-a503-b80b7b834588";
  assert.throws(() => publishedFunctionIdForDraft({
    draftId: "logic-draft-5ddf92a2-e3c7-467e-a503-b80b7b834588",
    publishedFunctionId: legacy
  }), /requires a canonical RID/);
  assert.equal(isPublishedFunctionRid(legacy), false);
});

test("working drafts do not require or invent a published Function RID", () => {
  assert.doesNotThrow(() => publishLogicDraftIntoCache({
    draftId: "logic-draft-working",
    status: "validated",
    validationProblems: [],
    definition: {}
  } as never, {
    functionsById: new Map(),
    evalSuitesById: new Map(),
    loaded: false
  }));
});
