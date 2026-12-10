import { createHash } from "node:crypto";
import type { PlatformAgentSessionFilesResponse } from "#shared/agents";

/** Canonical trusted manifest identity; content/status changes cannot reuse an old event key. */
export function sessionFilesGoalEvent(result: PlatformAgentSessionFilesResponse) {
  const files = result.files.map(file => [file.fileId, file.sha256, file.status, file.updatedAt, file.sizeBytes])
    .sort((left, right) => String(left[0]).localeCompare(String(right[0])));
  const digest = createHash("sha256").update(JSON.stringify(files)).digest("hex");
  return {
    id: `session-files:${result.sessionId}:${digest}`,
    type: "session.files.updated" as const,
    sessionId: result.sessionId,
    text: `The authorized session file manifest changed (${files.length} files; digest ${digest}). Re-read authorized session files before using earlier conclusions.`
  };
}
