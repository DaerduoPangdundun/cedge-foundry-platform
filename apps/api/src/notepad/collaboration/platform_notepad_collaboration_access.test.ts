import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  issuePlatformNotepadCollaborationToken,
  verifyPlatformNotepadCollaborationToken
} from "./platform_notepad_collaboration_access.js";
import { configurePlatformNotepadCollaborationSecret } from "./platform_notepad_collaboration_secret.js";
import { PLATFORM_SIGNED_TOKEN_MAX_ENCODED_CHARS } from "../../core/limits/platform_bounded_encoding.js";

const room = {
  organizationId: "org-a",
  spaceId: "space-a",
  projectId: "project-a",
  documentId: "document-a"
};

test("Notepad collaboration rejects weak configured signing secrets", () => {
  const root = mkdtempSync(join(tmpdir(), "foundry-notepad-secret-"));
  const previous = process.env.PLATFORM_NOTEPAD_COLLABORATION_SECRET;
  process.env.PLATFORM_NOTEPAD_COLLABORATION_SECRET = "too-short";
  try {
    assert.throws(() => configurePlatformNotepadCollaborationSecret(root), /at least 32 bytes/u);
  } finally {
    if (previous === undefined) delete process.env.PLATFORM_NOTEPAD_COLLABORATION_SECRET;
    else process.env.PLATFORM_NOTEPAD_COLLABORATION_SECRET = previous;
    rmSync(root, { recursive: true, force: true });
  }
});

test("local Notepad collaboration signing survives API process restarts", () => {
  const root = mkdtempSync(join(tmpdir(), "foundry-notepad-secret-"));
  const previous = process.env.PLATFORM_NOTEPAD_COLLABORATION_SECRET;
  try {
    delete process.env.PLATFORM_NOTEPAD_COLLABORATION_SECRET;
    const firstProcessSecret = configurePlatformNotepadCollaborationSecret(root);
    const issued = issuePlatformNotepadCollaborationToken({
      subject: "user-a",
      room,
      access: "write",
      ttlSeconds: 300
    }, firstProcessSecret);

    delete process.env.PLATFORM_NOTEPAD_COLLABORATION_SECRET;
    const restartedProcessSecret = configurePlatformNotepadCollaborationSecret(root);

    assert.equal(restartedProcessSecret, firstProcessSecret);
    assert.equal(
      verifyPlatformNotepadCollaborationToken(issued.accessToken, restartedProcessSecret, issued.payload.roomName).ok,
      true
    );
    assert.equal(
      readFileSync(join(root, ".foundry", "notepad-collaboration-secret"), "utf8").trim(),
      firstProcessSecret
    );
  } finally {
    if (previous === undefined) delete process.env.PLATFORM_NOTEPAD_COLLABORATION_SECRET;
    else process.env.PLATFORM_NOTEPAD_COLLABORATION_SECRET = previous;
    rmSync(root, { recursive: true, force: true });
  }
});

test("Notepad collaboration capabilities are tenant scoped and short lived", () => {
  const now = new Date("2026-07-11T10:00:00.000Z");
  const issued = issuePlatformNotepadCollaborationToken({
    subject: "user-a",
    actorGroups: ["writers", "writers", "reviewers"],
    projectManage: true,
    room,
    access: "write",
    ttlSeconds: 300
  }, "test-secret", now);

  assert.equal(issued.expiresAt, "2026-07-11T10:05:00.000Z");
  assert.deepEqual(issued.payload.actorGroups, ["writers", "reviewers"]);
  assert.equal(issued.payload.projectManage, true);
  assert.deepEqual(
    verifyPlatformNotepadCollaborationToken(issued.accessToken, "test-secret", "org-a/space-a/project-a/document-a", now),
    { ok: true, payload: issued.payload }
  );
  assert.equal(
    verifyPlatformNotepadCollaborationToken(issued.accessToken, "test-secret", "org-a/space-a/project-a/other", now).ok,
    false
  );
});

test("Notepad collaboration capabilities reject tampering and expiration", () => {
  const issuedAt = new Date("2026-07-11T10:00:00.000Z");
  const issued = issuePlatformNotepadCollaborationToken({
    subject: "viewer-a",
    room,
    access: "read",
    ttlSeconds: 60
  }, "test-secret", issuedAt);

  assert.equal(verifyPlatformNotepadCollaborationToken(`${issued.accessToken}x`, "test-secret", undefined, issuedAt).ok, false);
  assert.deepEqual(
    verifyPlatformNotepadCollaborationToken(
      "x".repeat(PLATFORM_SIGNED_TOKEN_MAX_ENCODED_CHARS + 1),
      "test-secret",
      undefined,
      issuedAt
    ),
    { ok: false, reason: "invalid Notepad collaboration token" }
  );
  assert.deepEqual(
    verifyPlatformNotepadCollaborationToken(issued.accessToken, "test-secret", undefined, new Date("2026-07-11T10:01:01.000Z")),
    { ok: false, reason: "Notepad collaboration token expired" }
  );
});
