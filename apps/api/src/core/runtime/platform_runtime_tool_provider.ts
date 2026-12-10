import type {RegisteredToolDescriptor, ToolResultRecord} from "#shared";
import type {PlatformBlobStore} from "../persistence/platform_blob_store.js";
import type {PlatformAgentStudioService} from "../../platform/agents/platform_agent_contract.js";
import type {PlatformAuthService} from "../../platform/identity/platform_auth.js";
import type {PlatformProjectService} from "../../platform/projects/platform_project_contract.js";
import type {ToolResultSourceAuthorityServices, ToolResultSourceIdentity} from "../../platform/applications/capabilities/tool_result_source_authority.js";
import type {PlatformToolRun, PlatformToolService} from "./platform_runtime_services.js";

export type PlatformToolProviderExecutionServices = {
  projects: () => PlatformProjectService | undefined;
  agents: () => Pick<PlatformAgentStudioService, "getPublishedApp"> | undefined;
  auth: () => Pick<PlatformAuthService, "resolveObjectSecurityPrincipal"> | undefined;
  getResult: PlatformToolService["getResult"];
  blobStore: () => PlatformBlobStore | undefined;
  blobNamespace?: string;
};

export type PlatformToolSourceAuthorityServices = ToolResultSourceAuthorityServices & {
  agents?: Pick<PlatformAgentStudioService, "getPublishedApp">;
  tools?: Pick<PlatformToolService, "getResult" | "getResultArtifact" | "resultSourceAuthority">;
};

export type PlatformToolSourceAuthority = {
  inspect(services: PlatformToolSourceAuthorityServices, record: ToolResultRecord): {applicationResourceId: string};
  authorize(services: PlatformToolSourceAuthorityServices, record: ToolResultRecord,
    identity: ToolResultSourceIdentity & {projectId: string; applicationResourceId: string}): Promise<void>;
};

export type PlatformToolProviderArtifact = {
  artifactIndex: number;
  artifact: Record<string, unknown>;
  payload: {mediaType: unknown; sha256: string; sizeBytes: number};
  result: Record<string, unknown>;
};

/** This interface is available only to the server's trusted composition root. */
export type PlatformRuntimeToolProvider = {
  descriptor: RegisteredToolDescriptor;
  run(input: unknown, services: PlatformToolProviderExecutionServices, options: {signal?: AbortSignal}): Promise<PlatformToolRun>;
  admitArtifact?(artifact: PlatformToolProviderArtifact): ((content: Buffer) => void) | null;
  resultSourceAuthority?: PlatformToolSourceAuthority;
};
