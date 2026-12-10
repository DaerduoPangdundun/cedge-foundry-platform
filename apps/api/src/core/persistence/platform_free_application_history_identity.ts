import { createHash } from "node:crypto";
import type { FreeApplicationHistoryScope } from "./platform_free_application_history_persistence.js";

/** Stable legacy identity: preserve tuple order and exact JSON encoding across persistence adapters. */
export function freeApplicationTaskResourceId(scope: FreeApplicationHistoryScope, taskId: string): string {
  return `free-application-task/${createHash("sha256").update(JSON.stringify([scope.projectId, scope.applicationResourceId, scope.actor, taskId])).digest("hex")}`;
}
