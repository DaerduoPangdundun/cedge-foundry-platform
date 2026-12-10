import type {
  LogicFunctionDefinition,
  LogicFunctionRunCaller,
  LogicFunctionStreamChunk,
} from "#shared/logic";
import type {
  PlatformObjectSetAccessRequest,
  PlatformObjectSetPrincipal,
} from "#shared/objects";
import type {
  LogicFunctionExecutionAuthority,
  LogicProjectExecutionCredential
} from "../../../platform/logic/functions/platform_logic_function_execution_access.js";
import type { PlatformProjectContextFilters } from "../../../platform/projects/access/project_context_filtering.js";
import type { PlatformTenantScope } from "../../../platform/tenancy/platform_tenant_scope.js";

export type PlatformLogicRunHistoryFilters = PlatformProjectContextFilters
  & PlatformTenantScope
  & { actorId?: string; functionId?: string };

export type PlatformLogicHistoryAccessFilters = PlatformProjectContextFilters
  & PlatformTenantScope
  & { actorId?: string; experimentId?: string };

export interface PlatformLogicOntologyExecutionOptions {
  /** Original initiating credential ceiling for model access; separate from a project runtime principal. */
  modelPrincipal?: PlatformObjectSetPrincipal;
  modelAccess?: import("../../../aip_control/aip_control.js").AipModelAccessContext;
  /** Verified server-side principal used for every Ontology-backed input. */
  principal?: PlatformObjectSetPrincipal;
  /** Project-scoped object access derived from the same authenticated session. */
  objectAccess?: PlatformObjectSetAccessRequest;
  /** Trusted execution boundary; never derived from the public request body. */
  executionAuthority?: LogicFunctionExecutionAuthority;
  /** Server-issued project authority; never derived from the public request body. */
  projectCredential?: LogicProjectExecutionCredential;
}

export interface PlatformLogicPreviewExecutionOptions extends PlatformLogicOntologyExecutionOptions {
  /** Native server-only broker-free execution; not accepted from public Function JSON. */
  capabilityMode?: "pure";
  signal?: AbortSignal;
}

export interface PlatformLogicFunctionExecutionOptions extends PlatformLogicPreviewExecutionOptions {
  /** Internal fixed-publication fence, resolved and checked by the owning Logic runtime. */
  expectedDefinitionSha256?: string;
  /** Server-owned repository expectation for pinned background invocations. */
  expectedProjectBinding?: LogicFunctionDefinition["projectBinding"] | null;
  /** Server-resolved resource that triggered this execution. */
  caller?: LogicFunctionRunCaller;
  onStreamChunk?: (chunk: LogicFunctionStreamChunk) => void | Promise<void>;
  platformClient?: {
    baseUrl: string;
    accessToken: string;
    scopes: string[];
  };
  brokerClient?: {
    baseUrl: string;
    accessToken: string;
    functionId: string;
    buildId: string;
    artifactSha256: string;
  };
}
