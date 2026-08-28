import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { currentNotepadAiJobProjectAccess } from "./platform_notepad_ai_job_access.js";

const tenant = { organizationId: "org-one", spaceId: "space-one" };

describe("currentNotepadAiJobProjectAccess", () => {
  it("uses current normalized group membership instead of a durable grant snapshot", async () => {
    const access = await currentNotepadAiJobProjectAccess(
      { requestedBy: "user-one" },
      tenant,
      async () => ({
        id: "user-one",
        groups: [" operators ", "operators", "reviewers"],
        roles: ["current-role"]
      })
    );
    assert.deepEqual(access, {
      actor: "user-one",
      ...tenant,
      actorGroups: ["operators", "reviewers"]
    });
  });

  it("fails closed after the requesting account is disabled or deleted", async () => {
    await assert.rejects(
      currentNotepadAiJobProjectAccess({ requestedBy: "user-one" }, tenant, async () => null),
      /requester is no longer active/
    );
  });

  it("rejects identity resolver drift", async () => {
    await assert.rejects(
      currentNotepadAiJobProjectAccess(
        { requestedBy: "user-one" },
        tenant,
        async () => ({ id: "user-two" })
      ),
      /does not match the current principal/
    );
  });

  it("keeps the isolated worker fallback actor-only when no authority is attached", async () => {
    assert.deepEqual(
      await currentNotepadAiJobProjectAccess({ requestedBy: "user-one" }, tenant, undefined),
      { actor: "user-one", ...tenant }
    );
  });
});
