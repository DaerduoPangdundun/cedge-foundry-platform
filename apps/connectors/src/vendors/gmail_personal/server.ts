import { pathToFileURL } from "node:url";
import { createConnectorServiceRuntime } from "../../service_dispatch.js";
import { startConnectorServiceServer } from "../../service_server.js";
import { createGmailPersonalConnectorServiceRuntime } from "./service.js";

export async function startGmailPersonalConnectorService() {
  return startConnectorServiceServer(
    createConnectorServiceRuntime(createGmailPersonalConnectorServiceRuntime()),
    {
      host: process.env.GMAIL_CONNECTOR_SERVICE_HOST ?? process.env.CONNECTOR_SERVICE_HOST ?? "127.0.0.1",
      port: integerEnv(process.env.GMAIL_CONNECTOR_SERVICE_PORT ?? process.env.CONNECTOR_SERVICE_PORT) ?? 0
    }
  );
}

function integerEnv(value: string | undefined): number | undefined {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const started = await startGmailPersonalConnectorService();
  console.log(`Gmail personal connector service listening on ${started.url}`);
}
