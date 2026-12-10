import type {AipModelAccessContext} from "../../aip_control/aip_model_access.js";
import type {ResourceManagementAipUsageRecord, ResourceManagementUsageRecord, ResourceManagementBudgetRecord, ResourceManagementProjectQueue, ResourceManagementResourceQueueRecord} from "#shared/resource-management";
export interface ResourceManagementProjectionRequest {
  organizationId: string; spaceId: string; projectId: string; consumer: AipModelAccessContext;
}
export interface ResourceManagementProjectProjection {
  projectId: string; revision: string; view: "owner" | "project_manager";
  inventory: {resources: number; active: number; draft: number; archived: number; files: number};
  aipUsage: ResourceManagementAipUsageRecord[];
  usage: Array<Pick<ResourceManagementUsageRecord, "usageId" | "recordedAt" | "usageDate" | "metric" | "quantity" | "unit" | "projectId" | "resourceId" | "resourceType" | "userId" | "costUsd">>;
  budgets: Array<Pick<ResourceManagementBudgetRecord, "budgetId" | "name" | "frequency" | "periodStart" | "periodEnd" | "amount" | "currency" | "currentSpend" | "usageRatio" | "status" | "updatedAt"> & {scope: {kind: "project"; id: string}}>;
  queues: ResourceManagementProjectQueue[];
  coverage: {complete: false; limitations: string[]};
}
export interface ResourceManagementProjectionRecords {
  aipUsage: ResourceManagementAipUsageRecord[]; usage: ResourceManagementUsageRecord[];
  budgets: ResourceManagementBudgetRecord[]; queues: ResourceManagementResourceQueueRecord[];
}
