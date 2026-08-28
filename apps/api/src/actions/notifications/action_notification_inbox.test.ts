import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WriteExecutionOutboxRecord } from "#shared/actions";
import { actionNotificationInbox } from "./action_notification_inbox.js";

describe("Action notification inbox", () => {
  it("returns only durable notifications addressed to the verified principal", () => {
    const inbox = actionNotificationInbox([
      outbox("one", ["user-one"], [], "2026-07-25T01:00:00.000Z"),
      outbox("two", [], ["operations"], "2026-07-25T02:00:00.000Z"),
      outbox("three", ["other-user"], [], "2026-07-25T03:00:00.000Z")
    ], {
      id: "user-one",
      groups: ["operations"],
      source: "verified_session"
    }, 10);

    assert.deepEqual(inbox.map((record) => record.notificationId), ["two:notify", "one:notify"]);
  });
});

function outbox(
  id: string,
  recipientUserIds: string[],
  recipientGroupIds: string[],
  deliveredAt: string
): WriteExecutionOutboxRecord {
  return {
    outboxId: id,
    proposalId: `proposal-${id}`,
    operation: "unknown",
    status: "executed",
    attempt: 1,
    maxAttempts: 3,
    createdAt: deliveredAt,
    updatedAt: deliveredAt,
    readinessBlockers: [],
    readinessWarnings: [],
    realWriteEnabled: true,
    executorAttached: true,
    sideEffectExecutions: [{
      effectId: "notify",
      effectKind: "notify",
      phase: "post_object_write",
      startedAt: deliveredAt,
      completedAt: deliveredAt,
      status: "succeeded",
      ok: true,
      dispatcherName: "platform-action-inbox",
      retryable: false,
      blockers: [],
      warnings: [],
      failureVisibleToUser: false,
      outputPreview: {
        notificationId: `${id}:notify`,
        channel: "platform_inbox",
        recipientUserIds,
        recipientGroupIds,
        subject: "Updated",
        body: "The object changed.",
        deliveredAt
      }
    }]
  };
}
