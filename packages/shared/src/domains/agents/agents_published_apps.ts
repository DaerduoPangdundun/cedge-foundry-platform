import type {
  PlatformAgentApplicationVariable,
  PlatformAgentPublishedFunctionSummary,
  PlatformAgentProjectBinding,
  PlatformAgentPublishSettings,
  PlatformAgentResourceScope,
  PlatformAgentResourceType,
  PlatformAgentSessionFileStatus,
  PlatformAgentSessionStatus,
  PlatformAgentStatus,
  PlatformAgentToolBinding,
  PlatformAgentTypeId
} from "./agents_core.js";

export type PlatformAgentAppReferenceKind = "ontology_object_type" | "saved_object_set" | "tool";

export interface PlatformAgentAppReference {
  kind: PlatformAgentAppReferenceKind;
  id: string;
  label?: string;
  source: "agent.published";
}

export interface PlatformAgentAppReferences {
  ontologyObjectTypes: string[];
  savedObjectSets: string[];
  tools: string[];
}

export interface PlatformAgentPublishedAppCounts {
  variables: number;
  objectSetVariables: number;
  savedObjectSets: number;
  tools: number;
}

export interface PlatformAgentPublishedAppSummary {
  appId: string;
  agentId: string;
  name: string;
  title: string;
  description: string;
  agentType: PlatformAgentTypeId;
  status: "published";
  projectId: string;
  resourceId: string;
  resourceType: PlatformAgentResourceType;
  projectBinding: PlatformAgentProjectBinding;
  locationPath: string;
  model: string;
  version: number;
  updatedAt: string;
  updatedBy: string;
  publishedAt: string;
  publishedBy: string;
  objectTypeIds: string[];
  savedObjectSetIds: string[];
  toolNames: string[];
  toolBindings?: PlatformAgentToolBinding[];
  publishSettings?: PlatformAgentPublishSettings;
  publishedFunction?: PlatformAgentPublishedFunctionSummary;
  references: PlatformAgentAppReferences;
  assetReferences: PlatformAgentAppReference[];
  /** Published input metadata only; excludes defaults and bound object contents. */
  inputParameters?: Array<Pick<PlatformAgentApplicationVariable, "variableId" | "kind" | "name" | "description">>;
  counts: PlatformAgentPublishedAppCounts;
  links: {
    draft: string;
    lite: string;
    publish: string;
    testRun: string;
  };
}

export interface PlatformAgentPublishedAppsResponse {
  ok: true;
  kind: "agent_published_apps";
  generatedAt: string;
  total: number;
  projectId?: string;
  resourceId?: string;
  resourceType?: PlatformAgentResourceType;
  apps: PlatformAgentPublishedAppSummary[];
}

export interface PlatformAgentPublishedAppResponse {
  ok: true;
  kind: "agent_published_app";
  generatedAt: string;
  app: PlatformAgentPublishedAppSummary | null;
}

export interface PlatformAgentLiteAppSummary {
  agentId: string;
  title: string;
  description: string;
  publishedAt: string;
}

export interface PlatformAgentLiteAppResponse {
  ok: true;
  kind: "agent_lite_app";
  generatedAt: string;
  app: PlatformAgentLiteAppSummary | null;
}

export interface PlatformAgentLiteAccessResponse {
  ok: true;
  kind: "agent_lite_access";
  generatedAt: string;
  agentId: string;
  projectId: string;
  resourceId: string;
  resourceType: PlatformAgentResourceType;
  accessToken: string;
  liteUrl: string;
}

export interface PlatformAgentLiteSessionRecord {
  sessionId: string;
  status: PlatformAgentSessionStatus;
  createdAt: string;
  updatedAt: string;
  lastHeartbeatAt: string;
  expiresAt: string;
  ttlSeconds: number;
}

export interface PlatformAgentLiteSessionResponse {
  ok: true;
  kind: "agent_lite_session";
  generatedAt: string;
  agentId: string;
  session: PlatformAgentLiteSessionRecord;
}

export interface PlatformAgentLiteSessionFileRecord {
  fileId: string;
  fileName: string;
  mimeType?: string;
  sizeBytes: number;
  status: PlatformAgentSessionFileStatus;
  createdAt: string;
  updatedAt: string;
  ingestJobId?: string;
  skippedReason?: string;
}

export interface PlatformAgentLiteSessionIngestJobSummary {
  jobId: string;
  status: string;
  requestedDocuments: number;
  completedDocuments?: number;
  chunks?: number;
  embedded?: number;
  failedEmbeddings?: number;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PlatformAgentLiteSessionFilesResponse {
  ok: true;
  kind: "agent_lite_session_files";
  generatedAt: string;
  agentId: string;
  sessionId: string;
  session: PlatformAgentLiteSessionRecord;
  files: PlatformAgentLiteSessionFileRecord[];
  total: number;
  queued: number;
  skipped: number;
  job?: PlatformAgentLiteSessionIngestJobSummary;
}

export interface PlatformAgentLiteSessionIngestJobResponse {
  ok: true;
  kind: "agent_lite_session_ingest_job";
  generatedAt: string;
  agentId: string;
  sessionId: string;
  session: PlatformAgentLiteSessionRecord;
  job: PlatformAgentLiteSessionIngestJobSummary;
}

export interface PlatformAgentLiteRunResponse {
  ok: true;
  kind: "agent_lite_run";
  generatedAt: string;
  runId: string;
  status: "completed" | "failed" | "incomplete";
  answer: string;
}
