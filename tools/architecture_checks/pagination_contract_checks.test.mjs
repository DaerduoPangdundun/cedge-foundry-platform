import assert from "node:assert/strict";
import test from "node:test";
import { checkPublicPaginationContract } from "./pagination_contract_checks.mjs";

test("accepts the canonical required-nullable cursor envelope", () => {
  const errors = [];
  checkPublicPaginationContract("packages/shared/src/example.ts", `
    import type { PageEnvelope } from "./pagination.js";
    export interface ExampleResponse extends PageEnvelope<string, string> { ok: true; }
  `, errors);
  assert.deepEqual(errors, []);
});

test("rejects optional cursors and contradictory completion flags", () => {
  const errors = [];
  checkPublicPaginationContract("packages/shared/src/example.ts", `
    export interface ExampleResponse {
      items: string[];
      page: { limit: number; hasMore: boolean; nextCursor?: string };
    }
  `, errors);
  assert.equal(errors.some((error) => error.includes("required and nullable")), true);
  assert.equal(errors.some((error) => error.includes("must not carry hasMore")), true);
  assert.equal(errors.some((error) => error.includes("must use PageInfo")), true);
});

test("preserves the upstream MCP protocol cursor exception", () => {
  const errors = [];
  checkPublicPaginationContract("packages/shared/src/mcp_protocol.ts", `
    export interface McpListResponse { nextCursor?: string; }
  `, errors);
  assert.deepEqual(errors, []);
});
