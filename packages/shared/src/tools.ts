/** Public tool catalog, call and result contracts, shared by all transports. */
export type PermissionLevel = "read" | "write";
export type ToolCategory = string;
export type ToolboxId = string;

export interface ToolCallRecord {
  name: string;
  permission: PermissionLevel;
  input: unknown;
  resultSummary: string;
}

export interface RegisteredToolDescriptor {
  name: string;
  description: string;
  permission: PermissionLevel;
  category: ToolCategory;
  toolboxId: ToolboxId;
  inputSchema?: Record<string, unknown>;
  outputHint?: string;
  uiSurface?: string;
}

export interface ToolboxDescriptor {
  id: ToolboxId;
  title: string;
  summary: string;
  permission: PermissionLevel;
  categories: ToolCategory[];
  toolCount: number;
  toolNames: string[];
  keywords: string[];
}

export interface ToolboxListResponse {
  toolboxes: ToolboxDescriptor[];
}

export type ToolboxResponse = ToolboxListResponse;

export interface ToolboxToolsResponse {
  toolbox?: ToolboxDescriptor;
  tools: RegisteredToolDescriptor[];
}

export interface ToolDescriptorResponse {
  tool: RegisteredToolDescriptor;
}

export interface ToolboxSelectionRecord {
  id: ToolboxId;
  reason: string;
}

export interface ToolRunRequest {
  name: string;
  input?: unknown;
}

export interface ToolResultRef {
  resultId: string;
  path: string;
  bytes: number;
  sha256: string;
}

export interface ToolResultProjectBinding {
  projectId: string;
  resourceId: string;
  resourceType: string;
}

export interface ToolResultRecord {
  resultId: string;
  createdAt: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  projectBinding?: ToolResultProjectBinding;
  tool: RegisteredToolDescriptor;
  toolCall: ToolCallRecord;
  input: unknown;
  result: unknown;
  bytes: number;
  sha256: string;
}

export interface ToolResultResponse {
  record: ToolResultRecord;
}

export interface ToolRunFailure {
  code: string;
  status: number;
  limitBytes?: number;
}

export interface ToolRunResponse {
  ok: boolean;
  tool?: RegisteredToolDescriptor;
  toolCall?: ToolCallRecord;
  resultRef?: ToolResultRef;
  resultPreview?: unknown;
  /** The current call returns inline content and creates no saved result or artifact. */
  resultRetention?: "ephemeral";
  result?: unknown;
  compact: true;
  error?: string;
  failure?: ToolRunFailure;
}

