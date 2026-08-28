import type {
  MachineryProcessLogSetupPreflightRequest,
  MachineryProcessLogSetupPreflightResponse,
  MachineryProcessLogSetupOptionsResponse,
  MachineryProcessLogSetupInstallRequest,
  MachineryProcessLogSetupInstallResponse,
  MachineryProcessLogSetupInitializationResponse,
} from "#shared/machinery";
import { apiGet, apiPost } from "../../../shared/api";

export function loadMachineryProcessLogSetupOptions(
  projectId: string,
  signal?: AbortSignal,
): Promise<MachineryProcessLogSetupOptionsResponse> {
  return apiGet<MachineryProcessLogSetupOptionsResponse>(
    `/api/machinery/process-log/setup/options?projectId=${encodeURIComponent(projectId)}`,
    { signal },
  );
}

export function preflightMachineryProcessLogSetup(
  projectId: string,
  request: MachineryProcessLogSetupPreflightRequest,
  signal?: AbortSignal,
): Promise<MachineryProcessLogSetupPreflightResponse> {
  return apiPost<MachineryProcessLogSetupPreflightResponse>(
    `/api/machinery/process-log/setup/preflight?projectId=${encodeURIComponent(projectId)}`,
    request,
    { signal },
  );
}

export function installMachineryProcessLogSetup(
  projectId: string,
  request: MachineryProcessLogSetupInstallRequest,
  signal?: AbortSignal,
): Promise<MachineryProcessLogSetupInstallResponse> {
  return apiPost<MachineryProcessLogSetupInstallResponse>(
    `/api/machinery/process-log/setup/install?projectId=${encodeURIComponent(projectId)}`,
    request,
    { signal },
  );
}

export function initializeMachineryProcessLogSetup(
  projectId: string,
  request: MachineryProcessLogSetupInstallRequest,
  signal?: AbortSignal,
): Promise<MachineryProcessLogSetupInitializationResponse> {
  return apiPost<MachineryProcessLogSetupInitializationResponse>(
    `/api/machinery/process-log/setup/initialize?projectId=${encodeURIComponent(projectId)}`,
    request,
    { signal },
  );
}
