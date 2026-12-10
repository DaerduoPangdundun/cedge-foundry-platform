import type {
  ResourceManagementProjectQueue,
  ResourceManagementProjectQueueSummary
} from "#shared/resource-management";

export type ProjectResourceQueueAssignment = {
  assignment?: "explicit" | "branch-only";
  isDefaultFallback: boolean;
  queue: ResourceManagementProjectQueue;
};

export function projectResourceQueueAssignments(
  summary: ResourceManagementProjectQueueSummary | null
): ProjectResourceQueueAssignment[] {
  if (summary?.status !== "connected") return [];
  const assignments = new Map<string, ProjectResourceQueueAssignment>(summary.queues.map((queue) => [
    queue.queueId, { assignment: queue.assignment, isDefaultFallback: false, queue }
  ]));
  for (const queue of summary.defaultQueues ?? []) {
    const binding = assignments.get(queue.queueId);
    assignments.set(queue.queueId, { queue: binding?.queue ?? queue, assignment: binding?.assignment, isDefaultFallback: true });
  }
  return [...assignments.values()];
}
