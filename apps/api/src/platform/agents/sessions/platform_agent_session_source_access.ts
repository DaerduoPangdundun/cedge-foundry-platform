import type { PlatformAgentSessionFileRecord } from "#shared/agents";
import type { PlatformAgentSessionFileContentRecord } from "./platform_agent_session_file_store.js";

/** Server-owned capability, never reconstructed from model arguments or JSON. */
export interface AgentSessionSourceAccess {
  sessionId: string;
  listFiles(): Promise<PlatformAgentSessionFileRecord[]>;
  readFile(fileId: string): Promise<PlatformAgentSessionFileContentRecord>;
}
const SESSION_SOURCE_ACCESS = Symbol("agent.sessionSourceAccess");
export function bindAgentSessionSourceAccess(input: unknown, access: AgentSessionSourceAccess): unknown {
  if (!input || typeof input !== "object" || Array.isArray(input)) return input;
  return Object.assign({}, input, { [SESSION_SOURCE_ACCESS]: access });
}
export function agentSessionSourceAccess(input: unknown): AgentSessionSourceAccess | undefined {
  return input && typeof input === "object"
    ? (input as { [SESSION_SOURCE_ACCESS]?: AgentSessionSourceAccess })[SESSION_SOURCE_ACCESS] : undefined;
}
