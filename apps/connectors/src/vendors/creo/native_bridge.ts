import { spawn } from "node:child_process";
import type {
  DataConnectionConnectorDiscoverSourcesRequest,
  DataConnectionConnectorDiscoverSourcesResponse,
  DataConnectionConnectorInspectSchemaRequest,
  DataConnectionConnectorInspectSchemaResponse,
  DataConnectionConnectorPlanSyncRequest,
  DataConnectionConnectorPlanSyncResponse,
  DataConnectionConnectorPreviewRecordsRequest,
  DataConnectionConnectorPreviewRecordsResponse,
  DataConnectionConnectorRunSyncRequest,
  DataConnectionConnectorRunSyncResponse,
  DataConnectionConnectorTestConnectionRequest,
  DataConnectionConnectorTestConnectionResponse,
  DataConnectionConnectorWriteBackRequest,
  DataConnectionConnectorWriteBackResponse
} from "#shared/data-connection";

export type CreoConnectorRequest =
  | DataConnectionConnectorTestConnectionRequest
  | DataConnectionConnectorDiscoverSourcesRequest
  | DataConnectionConnectorInspectSchemaRequest
  | DataConnectionConnectorPreviewRecordsRequest
  | DataConnectionConnectorPlanSyncRequest
  | DataConnectionConnectorRunSyncRequest
  | DataConnectionConnectorWriteBackRequest;

export type CreoConnectorResponse =
  | DataConnectionConnectorTestConnectionResponse
  | DataConnectionConnectorDiscoverSourcesResponse
  | DataConnectionConnectorInspectSchemaResponse
  | DataConnectionConnectorPreviewRecordsResponse
  | DataConnectionConnectorPlanSyncResponse
  | DataConnectionConnectorRunSyncResponse
  | DataConnectionConnectorWriteBackResponse;

export type CreoNativeBridgeRequest = CreoConnectorRequest & {
  objectRef?: string;
  action?: string;
  parameterName?: string;
  format?: string;
  outputPath?: string;
  value?: string;
};

export const DEFAULT_NATIVE_BRIDGE_TIMEOUT_MS = 30_000;
export const NATIVE_BRIDGE_MAX_OUTPUT_BYTES = 1024 * 1024;

export function createNativeBridgeDispatch(endpoint: string, timeoutMs = DEFAULT_NATIVE_BRIDGE_TIMEOUT_MS) {
  const command = endpoint.trim();
  return async <T extends CreoConnectorResponse>(
    request: CreoConnectorRequest,
    fallback: () => Promise<T> | T
  ): Promise<T> => {
    try {
      const body = await invokeNativeBridge(command, creoNativeBridgeRequestFor(request), timeoutMs);
      if (isCreoConnectorResponse(body, request)) return body as T;
      return bridgeFallbackResponse(request, await fallback(), "creo.native_bridge.invalid_response", "Creo native bridge returned an invalid connector response.");
    } catch (error) {
      return bridgeFallbackResponse(
        request,
        await fallback(),
        "creo.native_bridge.request_failed",
        error instanceof Error ? error.message : "Creo native bridge request failed."
      );
    }
  };
}

export function creoNativeBridgeRequestFor(request: CreoConnectorRequest): CreoNativeBridgeRequest {
  if (request.operation !== "writeBackRecords") return request;
  const record = request.records[0];
  const operation = bridgeScalarValue(record?.fields.operation)?.trim();
  const format = bridgeScalarValue(record?.fields.format)?.trim();
  const outputPath = bridgeScalarValue(record?.fields.outputPath ?? record?.fields.path)?.trim();
  const parameterName = bridgeParameterName(record?.fields.parameterName)
    ?? bridgeParameterName(record?.fields.name)
    ?? bridgeParameterName(record?.recordId)
    ?? parameterNameFromObjectRef(request.objectRef);
  const value = bridgeScalarValue(record?.fields.value ?? record?.fields.newValue);
  if (operation === "regenerate") {
    return {
      ...request,
      action: "compute",
      objectRef: "results:regenerate"
    };
  }
  if (operation === "export") {
    return {
      ...request,
      objectRef: format ? `exports:${format.toLowerCase()}` : request.objectRef,
      ...(format ? { format } : {}),
      ...(outputPath ? { outputPath } : {})
    };
  }
  return {
    ...request,
    ...(parameterName ? { parameterName, objectRef: request.objectRef === "parameters:active" ? `parameters:active/${parameterName}` : request.objectRef } : {}),
    ...(value !== undefined ? { value } : {})
  };
}

function invokeNativeBridge(command: string, request: CreoNativeBridgeRequest, timeoutMs: number): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, ["--json-rpc"], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let settled = false;
    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(new Error(`Creo native bridge timed out after ${timeoutMs} ms.`));
    }, timeoutMs);
    const complete = (callback: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      callback();
    };
    let outputBytes = 0;
    const collect = (target: Buffer[], chunk: Buffer | string) => {
      if (settled) return;
      const buffer = Buffer.from(chunk);
      outputBytes += buffer.length;
      if (outputBytes > NATIVE_BRIDGE_MAX_OUTPUT_BYTES) {
        complete(() => {
          child.kill();
          reject(new Error(`Creo native bridge output exceeded ${NATIVE_BRIDGE_MAX_OUTPUT_BYTES} bytes.`));
        });
        return;
      }
      target.push(buffer);
    };
    child.stdout.on("data", (chunk) => collect(stdout, chunk));
    child.stderr.on("data", (chunk) => collect(stderr, chunk));
    child.once("error", (error) => complete(() => reject(error)));
    child.once("close", (code) => {
      complete(() => {
        const output = Buffer.concat(stdout).toString("utf8").trim();
        if (code !== 0) {
          reject(new Error(Buffer.concat(stderr).toString("utf8").trim() || `Creo native bridge exited with code ${code}.`));
          return;
        }
        try {
          resolve(JSON.parse(output));
        } catch {
          reject(new Error("Creo native bridge did not return JSON."));
        }
      });
    });
    child.stdin.end(JSON.stringify(request));
  });
}

function bridgeParameterName(value: unknown): string | undefined {
  const scalar = bridgeScalarValue(value)?.trim();
  return scalar ? scalar : undefined;
}

function bridgeScalarValue(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  return undefined;
}

function parameterNameFromObjectRef(objectRef: string): string | undefined {
  const prefix = "parameters:active/";
  if (!objectRef.startsWith(prefix)) return undefined;
  return bridgeParameterName(objectRef.slice(prefix.length));
}

function isCreoConnectorResponse(value: unknown, request: CreoConnectorRequest): boolean {
  if (!value || typeof value !== "object") return false;
  const response = value as Partial<CreoConnectorResponse>;
  return response.kind === "data_connection_connector_response"
    && response.connectorId === request.connectorId
    && response.sourceTypeId === request.sourceTypeId
    && response.operation === request.operation
    && typeof response.ok === "boolean"
    && Array.isArray(response.diagnostics);
}

function bridgeFallbackResponse<T extends CreoConnectorResponse>(
  request: CreoConnectorRequest,
  fallback: T,
  code: string,
  message: string
): T {
  const response = {
    ...fallback,
    ok: false,
    diagnostics: [
      { severity: "warning", code, message },
      ...fallback.diagnostics
    ]
  } as T;
  if (request.operation === "testConnection") {
    const connection = response as DataConnectionConnectorTestConnectionResponse;
    connection.status = "blocked";
    connection.summary = "Creo native bridge is configured but unavailable or returned an invalid response.";
  }
  return response;
}
