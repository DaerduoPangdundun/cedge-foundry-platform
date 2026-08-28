import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import type { IncomingMessage } from "node:http";
import { describe, it } from "node:test";
import { z } from "zod";
import { HttpBodyError, MAX_REQUEST_BODY_BYTES, readBody } from "./http.js";
import { PlatformConfiguredPersistenceError } from "../core/persistence/platform_persistence_helpers.js";
import {
  HttpRouteError,
  MAX_JSON_REQUEST_BODY_BYTES,
  matchRoutePath,
  readJsonBodyWithSchema,
  readJsonValue,
  routeErrorBody,
  routeErrorStatus,
  readOptionalPositiveIntegerQueryParam,
  readPositiveIntegerQueryParam
} from "./route_helpers.js";

describe("route helper query parsing", () => {
  it("returns defaults for missing positive integer query params", () => {
    const url = new URL("http://localhost/api/example");

    assert.equal(readPositiveIntegerQueryParam(url, "limit", 25), 25);
    assert.equal(readOptionalPositiveIntegerQueryParam(url, "limit"), undefined);
  });

  it("rejects non-positive and non-integer query params", () => {
    for (const value of ["0", "-1", "1.5", "abc"]) {
      assert.throws(
        () => readPositiveIntegerQueryParam(new URL(`http://localhost/api/example?limit=${value}`), "limit", 25),
        HttpRouteError
      );
    }
  });

  it("bounds positive integer query params unless a route declares a larger maximum", () => {
    assert.throws(
      () => readPositiveIntegerQueryParam(new URL("http://localhost/api/example?limit=5001"), "limit", 25),
      /limit must be at most 5000/
    );
    assert.equal(
      readPositiveIntegerQueryParam(new URL("http://localhost/api/example?intervalMs=7500"), "intervalMs", 1000, 10_000),
      7_500
    );
    assert.throws(
      () => readOptionalPositiveIntegerQueryParam(new URL("http://localhost/api/example?limit=5001"), "limit"),
      /limit must be at most 5000/
    );
  });

  it("matches and decodes path template parameters", () => {
    const match = matchRoutePath(
      new URL("http://localhost/api/projects/project-1/resources/resource%3A1"),
      "/api/projects/:projectId/resources/:resourceId"
    );

    assert.deepEqual(match, {
      projectId: "project-1",
      resourceId: "resource:1"
    });
  });

  it("keeps path template matching exact", () => {
    assert.equal(
      matchRoutePath(
        new URL("http://localhost/api/projects/project-1/resources/"),
        "/api/projects/:projectId/resources"
      ),
      null
    );
  });

  it("rejects request bodies above the shared API body limit", async () => {
    const stream = new PassThrough();
    const body = readBody(stream as unknown as IncomingMessage);

    stream.end(Buffer.alloc(MAX_REQUEST_BODY_BYTES + 1));

    await assert.rejects(body, HttpBodyError);
  });

  it("exposes configured persistence readiness messages without leaking internals", () => {
    const error = new PlatformConfiguredPersistenceError(
      "Read platform project failed while postgres persistence is configured (error): Schema baseline checksum mismatch for 00_reset_and_schema_status.sql; database has old, file has new.",
      "Read platform project failed because configured postgres persistence has schema baseline checksum drift. Run npm run db:schema:status and follow the reviewed repair plan."
    );

    assert.equal(routeErrorStatus(error), 503);
    assert.deepEqual(routeErrorBody(error), {
      error: "Read platform project failed because configured postgres persistence has schema baseline checksum drift. Run npm run db:schema:status and follow the reviewed repair plan."
    });
  });

  it("includes safe structured details on client errors", () => {
    const error = new HttpRouteError("agent publish validation failed: missing function", 422) as HttpRouteError & {
      details: Record<string, unknown>;
    };
    error.details = {
      validation: {
        ok: false,
        issues: [{ severity: "error", field: "toolBindings", message: "missing function" }]
      }
    };

    assert.deepEqual(routeErrorBody(error), {
      error: "agent publish validation failed: missing function",
      validation: {
        ok: false,
        issues: [{ severity: "error", field: "toolBindings", message: "missing function" }]
      }
    });
  });

  it("retains safe client error codes when the message itself is redacted", () => {
    const error = new HttpRouteError("SQL preview cannot execute this WHERE clause", 400) as HttpRouteError & {
      details: Record<string, unknown>;
    };
    error.details = { code: "SQL_STUDIO_UNSUPPORTED_FILTER" };

    assert.deepEqual(routeErrorBody(error), {
      error: "a system error occurred",
      code: "SQL_STUDIO_UNSUPPORTED_FILTER"
    });
  });

  it("uses an explicit public message for client errors without exposing diagnostics", () => {
    const error = new Error("internal readiness issues=private-source") as Error & {
      status: number;
      publicMessage: string;
    };
    error.status = 409;
    error.publicMessage = "resource is not ready";

    assert.deepEqual(routeErrorBody(error), { error: "resource is not ready" });
  });

  it("exposes only public messages and machine codes for server errors", () => {
    const error = new Error("credential secret and upstream stack") as Error & {
      status: number;
      publicMessage: string;
      details: Record<string, unknown>;
    };
    error.status = 503;
    error.publicMessage = "SQL assistant model is unavailable.";
    error.details = {
      code: "SQL_STUDIO_AI_UNAVAILABLE",
      modelId: "private-model-id",
      cause: "private upstream failure"
    };

    assert.deepEqual(routeErrorBody(error), {
      error: "SQL assistant model is unavailable.",
      code: "SQL_STUDIO_AI_UNAVAILABLE"
    });
  });
});

describe("route helper JSON object parsing", () => {
  it("accepts an object envelope", async () => {
    const stream = new PassThrough();
    const body = readJsonBodyWithSchema(stream as unknown as IncomingMessage, z.strictObject({ input: z.string() }));
    stream.end(JSON.stringify({ input: "hello" }));

    assert.deepEqual(await body, { input: "hello" });
  });

  it("rejects JSON scalars and arrays where an object envelope is required", async () => {
    for (const raw of ["null", "[]", "\"text\"", "42"]) {
      const stream = new PassThrough();
      const body = readJsonBodyWithSchema(stream as unknown as IncomingMessage, z.strictObject({}));
      stream.end(raw);
      await assert.rejects(body, /invalid request body/);
    }
  });

  it("keeps arbitrary JSON values behind the explicit protocol escape hatch", async () => {
    const stream = new PassThrough();
    const body = readJsonValue(stream as unknown as IncomingMessage);
    stream.end(JSON.stringify([{ jsonrpc: "2.0", method: "tools/list", id: 1 }]));

    assert.deepEqual(await body, [{ jsonrpc: "2.0", method: "tools/list", id: 1 }]);
  });

  it("rejects control-plane JSON above the default one MiB budget", async () => {
    const stream = new PassThrough();
    const body = readJsonBodyWithSchema(stream as unknown as IncomingMessage, z.strictObject({ input: z.string() }));
    stream.end(JSON.stringify({ input: "x".repeat(MAX_JSON_REQUEST_BODY_BYTES) }));

    await assert.rejects(body, (error: unknown) => (
      error instanceof HttpBodyError
      && error.status === 413
      && error.message === "request body is too large"
    ));
  });

  it("returns bounded machine-readable issues for schema-invalid bodies", async () => {
    const stream = new PassThrough();
    const body = readJsonBodyWithSchema(stream as unknown as IncomingMessage, z.strictObject({
      organizationId: z.string().min(1),
      limit: z.number().int().positive().max(100)
    }));
    stream.end(JSON.stringify({ organizationId: 42, limit: 101, unexpected: true }));

    const error = await body.catch((caught: unknown) => caught);
    assert.equal(routeErrorStatus(error), 400);
    assert.deepEqual(routeErrorBody(error), {
      error: "invalid request body",
      code: "INVALID_REQUEST_SCHEMA",
      issues: [
        { code: "invalid_type", message: "Invalid input: expected string, received number", path: "organizationId" },
        { code: "too_big", message: "Too big: expected number to be <=100", path: "limit" },
        { code: "unrecognized_keys", message: "Unrecognized key: \"unexpected\"", path: "$" }
      ]
    });
  });
});
