import { startDataConnectionAgentProxy } from "./agent_proxy.js";

const platformBaseUrl = requiredEnvironment("DATA_CONNECTION_AGENT_PROXY_PLATFORM_URL");
const agentId = requiredEnvironment("DATA_CONNECTION_AGENT_PROXY_ID");
const claimToken = requiredEnvironment("DATA_CONNECTION_AGENT_PROXY_CLAIM_TOKEN");
const proxy = await startDataConnectionAgentProxy({
  platformBaseUrl,
  agentId,
  displayName: process.env.DATA_CONNECTION_AGENT_PROXY_DISPLAY_NAME,
  claimToken,
  hostOverrides: jsonRecord(process.env.DATA_CONNECTION_AGENT_PROXY_HOST_OVERRIDES_JSON),
  localAllowlist: process.env.DATA_CONNECTION_AGENT_PROXY_LOCAL_ALLOWLIST?.split(",")
});

console.log(`Data Connection Agent proxy ${proxy.agentId} connected to ${proxy.url}`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void proxy.close().finally(() => process.exit(0));
  });
}

function requiredEnvironment(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

function jsonRecord(value: string | undefined): Record<string, string> {
  if (!value?.trim()) return {};
  const parsed = JSON.parse(value) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("DATA_CONNECTION_AGENT_PROXY_HOST_OVERRIDES_JSON must be a JSON object.");
  return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
}

