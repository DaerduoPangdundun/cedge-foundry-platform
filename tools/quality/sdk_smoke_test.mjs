import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PlatformClient } from "../../build/packages/sdk/src/index.js";

function loadDotEnv(path) {
  if (!existsSync(path)) {
    return;
  }
  const raw = readFileSync(path, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator === -1) continue;
    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] ??= value;
  }
}

loadDotEnv(resolve(process.cwd(), ".env"));

const port = process.env.PLATFORM_API_PORT || "8790";
const client = new PlatformClient({
  baseUrl: `http://127.0.0.1:${port}`,
  approvalSecret: process.env.PLATFORM_APPROVAL_SECRET
});

const health = await client.health();
const dataConnections = await client.dataConnectionRegistry();
const windchillSourceType = dataConnections.sourceTypes.find((sourceType) => sourceType.id === "windchill-wrs");
const windchillSources = dataConnections.sources.filter((source) => source.kind === "windchill_wrs");

console.log(JSON.stringify({
  ok: true,
  health: {
    documents: health.documents,
    parts: health.parts,
    realWritesEnabled: health.realWritesEnabled
  },
  dataConnections: {
    ok: dataConnections.ok,
    sourceTypes: dataConnections.sourceTypes.length,
    windchillConnectorPresent: Boolean(windchillSourceType),
    windchillSourceCount: windchillSources.length
  }
}, null, 2));
