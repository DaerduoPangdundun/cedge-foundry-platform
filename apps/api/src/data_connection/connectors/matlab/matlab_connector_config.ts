export const MATLAB_CONNECTOR_ID = "platform.matlab";
export const MATLAB_SOURCE_TYPE_ID = "matlab-engine";
export const MATLAB_SOURCE_ID = "source-matlab-engine";
export const MATLAB_AGENT_ID = "agent-matlab-connector-service";
export const MATLAB_WORKSPACE_SYNC_ID = "sync-matlab-workspace-snapshot";
export const MATLAB_RESULTS_SYNC_ID = "sync-matlab-results-snapshot";
export const MATLAB_ICON_URL = "/assets/data-connection/matlab.png";

export interface MatlabConnectorConfig {
  serviceEndpoint?: string;
  publicEndpoint?: string;
  sessionName?: string;
}

export function matlabConnectorConfig(env: NodeJS.ProcessEnv = process.env): MatlabConnectorConfig {
  return {
    serviceEndpoint: firstEnv(env, "MATLAB_CONNECTOR_SERVICE_URL", "PLATFORM_MATLAB_CONNECTOR_SERVICE_URL"),
    publicEndpoint: firstEnv(env, "MATLAB_CONNECTOR_PUBLIC_ENDPOINT", "PLATFORM_MATLAB_CONNECTOR_PUBLIC_ENDPOINT"),
    sessionName: firstEnv(env, "MATLAB_CONNECTOR_SESSION", "PLATFORM_MATLAB_CONNECTOR_SESSION")
  };
}

function firstEnv(env: NodeJS.ProcessEnv, ...names: string[]): string | undefined {
  for (const name of names) {
    const value = env[name]?.trim();
    if (value) return value;
  }
  return undefined;
}
