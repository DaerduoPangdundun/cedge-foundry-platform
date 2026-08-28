import type {
  ResourceManagementResourceQueueRecord,
  ResourceManagementSummaryResponse
} from "../../../shared/types";

export type ProjectResourceQueueAssignment = {
  assignment: "explicit" | "default";
  queue: ResourceManagementResourceQueueRecord;
};

export function projectResourceQueueAssignments(
  summary: ResourceManagementSummaryResponse | null,
  projectId: string
): ProjectResourceQueueAssignment[] {
  if (!summary || summary.resourceQueues.status !== "connected") return [];
  const explicit = summary.resourceQueues.queues.filter((queue) => queue.projectIds.includes(projectId));
  if (explicit.length) return explicit.map((queue) => ({ assignment: "explicit", queue }));
  return summary.resourceQueues.queues
    .filter((queue) => queue.defaultQueue)
    .map((queue) => ({ assignment: "default", queue }));
}
