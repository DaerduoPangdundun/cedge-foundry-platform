import { z } from "zod";
import type { ResourceManagementResourceQueueRecord } from "#shared/resource-management";
import { REQUEST_LIST_MAX_ITEMS, requestIdSchema, requestStrictObject } from "../../http/request_schema.js";

// Match the names accepted by Pipeline branch version control.
const branchNameSchema = z.string().trim()
  .regex(/^[A-Za-z0-9](?:[A-Za-z0-9._/-]{0,78}[A-Za-z0-9])?$/u, "expected a 1–80 character branch name")
  .refine((name) => !name.includes("..") && !name.includes("//"), "branch name contains an invalid segment");

export const resourceQueuePriorityBranchesSchema = z.array(requestStrictObject({
  projectId: requestIdSchema.regex(/^[^\p{Cc}\p{Cs}]+$/u, "expected a valid project identifier"),
  branchName: branchNameSchema
})).max(REQUEST_LIST_MAX_ITEMS).transform((bindings) => [
  ...new Map(bindings.map((binding) => [JSON.stringify([binding.projectId, binding.branchName]), binding])).values()
]).optional();

export function resourceQueueBoundToProject(queue: ResourceManagementResourceQueueRecord, projectId: string): boolean {
  return queue.projectIds.includes(projectId) ||
    queue.priorityBranches?.some((binding) => binding.projectId === projectId) === true;
}
