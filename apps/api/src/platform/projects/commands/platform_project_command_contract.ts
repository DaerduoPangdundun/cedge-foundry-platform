import type {PlatformObjectSetAccessRequest} from "#shared/objects";
export type ProjectCommandAction = "metadata.update" | "archive" | "restore";
export interface ProjectCommandInput {
  idempotencyKey: string;
  expectedUpdatedAt: string;
  name?: string;
  description?: string | null;
}
export interface ProjectCommandReceipt {
  command: {provider:"platform.projects.command.v1";action:ProjectCommandAction;receiptId:string;status:"completed";occurredAt:string};
  project: {projectId:string;name:string;description?:string;status:string;updatedAt:string};
}
export interface ProjectCommandPorts {
  executeCommand?(projectId:string,action:ProjectCommandAction,input:ProjectCommandInput,access:PlatformObjectSetAccessRequest):Promise<ProjectCommandReceipt>;
  readCommandReceipt?(projectId:string,action:ProjectCommandAction,input:ProjectCommandInput,access:PlatformObjectSetAccessRequest):Promise<ProjectCommandReceipt>;
}
