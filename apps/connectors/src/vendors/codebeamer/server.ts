import { pathToFileURL } from "node:url";
import { createConnectorServiceRuntime } from "../../service_dispatch.js";
import { startConnectorServiceServer } from "../../service_server.js";
import { createCodebeamerConnectorServiceRuntime } from "./service.js";

export async function startCodebeamerConnectorService() {
  const runtime = createConnectorServiceRuntime(createCodebeamerConnectorServiceRuntime());
  return startConnectorServiceServer(runtime, {
    host: process.env.CODEBEAMER_CONNECTOR_SERVICE_HOST ?? process.env.CONNECTOR_SERVICE_HOST ?? "127.0.0.1",
    port: integerEnv("CODEBEAMER_CONNECTOR_SERVICE_PORT", "CONNECTOR_SERVICE_PORT") ?? 0
  });
}

function integerEnv(...names: string[]): number | undefined {
  for (const name of names) {
    const value = process.env[name];
    if (!value) continue;
    const parsed = Number.parseInt(value, 10);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return undefined;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const started = await startCodebeamerConnectorService();
  console.log(`Codebeamer connector service listening on ${started.url}`);
}
