import {isIP} from "node:net";
import {z} from "zod";
import type {McpOutboundHostPolicy} from "../../../platform/mcp/outbound/mcp_outbound_contract.js";
import {mcpOutboundEndpoint} from "../../../platform/mcp/outbound/mcp_outbound_fetch.js";

const name = z.string().min(1).max(128).regex(/^[A-Za-z_][A-Za-z0-9_.:-]*$/u)
  .refine(value => !["__proto__", "constructor", "prototype"].includes(value));
const resultKey = z.string().min(1).max(128).regex(/^[A-Za-z_][A-Za-z0-9_]*$/u)
  .refine(value => !["__proto__", "constructor", "prototype"].includes(value));
const tool = z.object({effect: z.enum(["read", "compute"]), publicResultKeys: z.array(resultKey).min(1).max(100)}).strict();
const protocol = z.union([z.object({mode: z.enum(["legacy", "auto"])}).strict(),
  z.object({mode: z.literal("pinned-modern"), version: z.literal("2026-07-28")}).strict()]);
const schema = z.object({endpoints: z.array(z.string().min(1).max(4096)).min(1).max(32),
  privateAddressCidrs: z.array(z.string().max(64)).max(64).optional(), allowLoopbackHttp: z.boolean().optional(),
  tools: z.record(name, tool).refine(value => Object.keys(value).length > 0 && Object.keys(value).length <= 100),
  protocol: protocol.optional()}).strict();

/** Deployment-owned policy. Public calls never select endpoints, protocols, CIDRs or result fields. */
export function platformMcpOutboundConfig(environment: NodeJS.ProcessEnv = process.env): McpOutboundHostPolicy | undefined {
  const flag = environment.PLATFORM_MCP_OUTBOUND_ENABLED?.trim().toLowerCase();
  if (flag && !["true", "false", "1", "0"].includes(flag)) throw new Error("PLATFORM_MCP_OUTBOUND_ENABLED must be true or false");
  if (flag !== "true" && flag !== "1") return undefined;
  const raw = environment.PLATFORM_MCP_OUTBOUND_POLICY_JSON;
  if (!raw || Buffer.byteLength(raw, "utf8") > 128 * 1024) throw new Error("Outbound MCP requires a bounded PLATFORM_MCP_OUTBOUND_POLICY_JSON");
  let policy: McpOutboundHostPolicy;
  try {
    policy = schema.parse(JSON.parse(raw));
    for (const endpoint of policy.endpoints) {
      if (mcpOutboundEndpoint(endpoint, policy).href !== endpoint) throw new Error("Noncanonical endpoint");
    }
    for (const cidr of policy.privateAddressCidrs ?? []) {
      const parts = cidr.split("/"), family = isIP(parts[0] ?? "");
      if (parts.length !== 2 || !family || !/^\d+$/u.test(parts[1] ?? "") || Number(parts[1]) > (family === 4 ? 32 : 128)) throw new Error("Invalid CIDR");
    }
  } catch {throw new Error("Outbound MCP policy must contain exact endpoints, approved read/compute tools and valid network bounds");}
  return policy;
}
