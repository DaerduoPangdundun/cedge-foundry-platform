import type { ToolResultRecord } from "#shared";
import type { FreeApplicationTaskHistory, FreeApplicationTaskSummary } from "#shared/applications";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformResourceCursor } from "../../platform/resources/platform_resource_kernel.js";

export interface FreeApplicationHistoryScope extends PlatformTenantScope {
  projectId: string;
  applicationResourceId: string;
  actor: string;
  agentId: string;
  agentResourceId: string;
}

export interface FreeApplicationLegacyQuery extends FreeApplicationHistoryScope {
  savedOnly?:boolean;
  sourceResourceIds: string[];
  projectDrawingIds: string[];
  cursor?: { createdAt: string; resultId: string };
  limit: number;
}

export interface FreeApplicationDrawingDocumentIndexQuery extends FreeApplicationHistoryScope {
  sourceResourceId:string; fileId:string; expectedSourceSha256:string; pageNumber:number;
  limit:number; cursor?:{createdAt:string;resultId:string};
}
export interface FreeApplicationDrawingDocumentIndexCandidates {
  revisionSha256:string; scopedCount:number; cursorPresent:boolean;
  references:Array<{resultId:string;sha256:string;createdAt:string}>;
}
export interface PlatformFreeApplicationHistoryPersistence {
  markTaskOpened?(namespace:string,scope:FreeApplicationHistoryScope,taskId:string,openedAt:string):Promise<FreeApplicationTaskHistory|void>;
  pruneUnopenedTasks?(namespace:string,scope:FreeApplicationHistoryScope,before:string):Promise<number>;
  /** Bounded references for one authorized PDF/page. No manifest, geometry or private result payloads. */
  listDrawingDocumentIndexCandidates?(namespace:string,query:FreeApplicationDrawingDocumentIndexQuery):Promise<FreeApplicationDrawingDocumentIndexCandidates>;
  /** Bounded metadata projection; no sealed result rows, review geometry or tool configuration. */
  listQueryCandidates?(namespace: string, query: FreeApplicationLegacyQuery & {metadataCursor?: {updatedAt: string; key: string}}): Promise<{
    candidates: Array<{kind: "saved" | "legacy"; task?: FreeApplicationTaskSummary; record: ToolResultRecord | null; expectedSha?: string; unknownQueryFields?: boolean}>;
    nextCursor?: {updatedAt: string; key: string};
  }>;
  getTask(namespace: string, scope: FreeApplicationHistoryScope, taskId: string): Promise<FreeApplicationTaskHistory | null>;
  listTasks(namespace: string, scope: FreeApplicationHistoryScope, options: { limit: number; cursor?: PlatformResourceCursor }): Promise<{
    tasks: FreeApplicationTaskHistory[]; nextCursor?: PlatformResourceCursor;
  }>;
  saveTask(namespace: string, scope: FreeApplicationHistoryScope, task: FreeApplicationTaskHistory, expectedUpdatedAt?: string): Promise<void>;
  listLegacyResults(namespace: string, query: FreeApplicationLegacyQuery): Promise<ToolResultRecord[]>;
  findInspection(namespace: string, scope: FreeApplicationHistoryScope, sourceSha256: string, at: string): Promise<string | null>;
}
