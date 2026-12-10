import type { CadBridgeRequest } from "./bridge.js";
import { cadProducerSceneVersion, normalizeCadProducerConfig, type CadTakeoffConnectorServiceConfig } from "./service_config.js";

export function bridgeRequest(
  config: CadTakeoffConnectorServiceConfig,
  request: Omit<CadBridgeRequest, "sourceRoot" | "artifactRoot" | "dwgreadPath" | "timeoutSeconds">
): CadBridgeRequest {
  config = normalizeCadProducerConfig(config);
  if (!config.sourceRoot) throw new Error("CAD_CONNECTOR_SOURCE_ROOT is required.");
  return {
    ...request,
    projectUnitPolicy: config.projectUnitPolicy,
    ...(request.file && /\.(dxf|dwg)$/i.test(request.file)
      ? { sceneVersion: cadProducerSceneVersion(request.sceneVersion ?? config.sceneVersion) } : {}),
    sourceRoot: config.sourceRoot,
    artifactRoot: config.artifactRoot,
    ...(config.dwgreadPath ? { dwgreadPath: config.dwgreadPath } : {}),
    // Leave a five-second cleanup window before the parent process deadline.
    timeoutSeconds: Math.max(5, Math.ceil(config.timeoutMs / 1_000) - 5)
  };
}
