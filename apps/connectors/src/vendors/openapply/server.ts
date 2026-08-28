import { pathToFileURL } from "node:url";
import { createConnectorServiceRuntime } from "../../service_dispatch.js";
import { startConnectorServiceServer } from "../../service_server.js";
import { createOpenApplyConnectorServiceRuntime } from "./service.js";

export async function startOpenApplyConnectorService() {
  return startConnectorServiceServer(
    createConnectorServiceRuntime(createOpenApplyConnectorServiceRuntime()),
    {
      host: process.env.OPENAPPLY_CONNECTOR_SERVICE_HOST ?? process.env.CONNECTOR_SERVICE_HOST ?? "127.0.0.1",
      port: integerEnv(process.env.OPENAPPLY_CONNECTOR_SERVICE_PORT ?? process.env.CONNECTOR_SERVICE_PORT) ?? 0
    }
  );
}

function integerEnv(value: string | undefined): number | undefined {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const started = await startOpenApplyConnectorService();
  console.log(`OpenApply connector service listening on ${started.url}`);
}
