import { pathToFileURL } from "node:url";
import { createConnectorServiceRuntime } from "../../service_dispatch.js";
import { startConnectorServiceServer } from "../../service_server.js";
import { createSchoolKnowledgeConnectorServiceRuntime } from "./service.js";

export async function startSchoolKnowledgeConnectorService() {
  return startConnectorServiceServer(
    createConnectorServiceRuntime(createSchoolKnowledgeConnectorServiceRuntime()),
    {
      host: process.env.SCHOOL_KNOWLEDGE_CONNECTOR_SERVICE_HOST ?? process.env.CONNECTOR_SERVICE_HOST ?? "127.0.0.1",
      port: integerEnv(process.env.SCHOOL_KNOWLEDGE_CONNECTOR_SERVICE_PORT ?? process.env.CONNECTOR_SERVICE_PORT) ?? 0
    }
  );
}

function integerEnv(value: string | undefined): number | undefined {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const started = await startSchoolKnowledgeConnectorService();
  console.log(`School knowledge connector service listening on ${started.url}`);
}
