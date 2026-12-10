import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {CodeRepository} from "#shared/code";
import type {OntologyRegistryResponse} from "#shared/ontology";
import type {DataConnectionRegistryResponse} from "#shared/data-connection";
import type {LogicRegistryResponse} from "#shared/logic";
import type {CodeBuildSourceSnapshot} from "../core/foundry_code.js";

/** Server-only invocation context. Transport JSON cannot create the private capability. */
export interface CodeBuildAuthorityOptions {
  /** Server-selected purpose, never parsed from a client body. */
  purpose?: "use" | "read";
  /** Required by the configured native dependency resolver; omitted only by legacy trusted constructors. */
  access?: PlatformObjectSetAccessRequest;
  signal?: AbortSignal;
  sourceSnapshot?: CodeBuildSourceSnapshot;
}
export interface CodeBuildDependencyLease {
  ontology?: OntologyRegistryResponse;
  dataConnections?: DataConnectionRegistryResponse;
  logic?: LogicRegistryResponse;
  revalidate(): Promise<void>;
  revalidateRequester?(): Promise<void>;
}
export type CodeBuildDependencySource = Pick<CodeBuildSourceSnapshot,"branch"|"files">;
export type ResolveCodeBuildDependencies = (repo: CodeRepository, snapshot: CodeBuildDependencySource,
  authority: CodeBuildAuthorityOptions | undefined) => Promise<CodeBuildDependencyLease>;
