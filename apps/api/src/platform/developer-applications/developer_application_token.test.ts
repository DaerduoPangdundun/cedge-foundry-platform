import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  configureDeveloperApplicationTokenSecret,
  issueDeveloperApplicationToken,
  verifyDeveloperApplicationToken
} from "./developer_application_token.js";
import { PLATFORM_SIGNED_TOKEN_MAX_ENCODED_CHARS } from "../../core/limits/platform_bounded_encoding.js";

const SECRET = "developer-application-token-test-secret";
const ISSUED_AT = new Date("2026-07-17T00:00:00.000Z");

test("persists the Developer Application signing secret across process configuration", () => {
  const appRoot = mkdtempSync(join(tmpdir(), "foundry-developer-token-secret-"));
  const previous = process.env.PLATFORM_DEVELOPER_APPLICATION_TOKEN_SECRET;
  try {
    delete process.env.PLATFORM_DEVELOPER_APPLICATION_TOKEN_SECRET;
    const first = configureDeveloperApplicationTokenSecret(appRoot);
    delete process.env.PLATFORM_DEVELOPER_APPLICATION_TOKEN_SECRET;
    assert.equal(configureDeveloperApplicationTokenSecret(appRoot), first);
  } finally {
    if (previous === undefined) delete process.env.PLATFORM_DEVELOPER_APPLICATION_TOKEN_SECRET;
    else process.env.PLATFORM_DEVELOPER_APPLICATION_TOKEN_SECRET = previous;
    rmSync(appRoot, { recursive: true, force: true });
  }
});

test("signs short-lived application context tokens and rejects tampering or expiry", () => {
  const issued = issueDeveloperApplicationToken({
    actor: "developer-1",
    applicationId: "developer-app-coffee",
    projectId: "project-coffee",
    versionId: "osdk-version-coffee-001",
    semver: "0.1.0",
    manifestSha256: "a".repeat(64),
    organizationId: "organization-1",
    spaceId: "space-1",
    authorizationMode: "user_delegated",
    ttlSeconds: 60
  }, SECRET, ISSUED_AT);

  const verified = verifyDeveloperApplicationToken(issued.token, SECRET, new Date("2026-07-17T00:00:30.000Z"));
  assert.equal(verified.ok, true);
  if (verified.ok) {
    assert.equal(verified.claims.actor, "developer-1");
    assert.equal(verified.claims.projectId, "project-coffee");
  }

  assert.deepEqual(
    verifyDeveloperApplicationToken(`${issued.token}x`, SECRET, new Date("2026-07-17T00:00:30.000Z")),
    { ok: false, reason: "invalid application token signature" }
  );
  assert.deepEqual(
    verifyDeveloperApplicationToken(
      "x".repeat(PLATFORM_SIGNED_TOKEN_MAX_ENCODED_CHARS + 1),
      SECRET,
      new Date("2026-07-17T00:00:30.000Z")
    ),
    { ok: false, reason: "invalid application token" }
  );
  assert.deepEqual(
    verifyDeveloperApplicationToken(issued.token, SECRET, new Date("2026-07-17T00:01:00.000Z")),
    { ok: false, reason: "application token expired" }
  );
});

test("caps application context token lifetime", () => {
  assert.throws(() => issueDeveloperApplicationToken({
    actor: "developer-1",
    applicationId: "developer-app-coffee",
    projectId: "project-coffee",
    versionId: "osdk-version-coffee-001",
    semver: "0.1.0",
    manifestSha256: "a".repeat(64),
    organizationId: "organization-1",
    spaceId: "space-1",
    authorizationMode: "user_delegated",
    ttlSeconds: 901
  }, SECRET, ISSUED_AT), /between 1 and 900 seconds/);
});
