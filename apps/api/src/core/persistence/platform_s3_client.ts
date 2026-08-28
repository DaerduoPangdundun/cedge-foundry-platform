import { Agent as HttpAgent } from "node:http";
import { Agent as HttpsAgent } from "node:https";
import { S3Client } from "@aws-sdk/client-s3";
import { NodeHttpHandler } from "@smithy/node-http-handler";

export const PLATFORM_S3_CONNECTION_TIMEOUT_MS = 5_000;
export const PLATFORM_S3_REQUEST_TIMEOUT_MS = 120_000;
export const PLATFORM_S3_SOCKET_TIMEOUT_MS = 30_000;
export const PLATFORM_S3_MAX_ATTEMPTS = 3;
export const PLATFORM_S3_MAX_SOCKETS = 64;

export interface PlatformS3TransportPolicyInput {
  connectionTimeoutMs?: number;
  maxAttempts?: number;
  maxSockets?: number;
  requestTimeoutMs?: number;
  socketTimeoutMs?: number;
}

export interface PlatformS3TransportPolicy {
  connectionTimeoutMs: number;
  maxAttempts: number;
  maxSockets: number;
  requestTimeoutMs: number;
  socketTimeoutMs: number;
}

export interface PlatformS3ClientInput extends PlatformS3TransportPolicyInput {
  credentials?: { accessKeyId: string; secretAccessKey: string };
  endpoint?: string;
  forcePathStyle?: boolean;
  region: string;
}

function boundedInteger(
  value: number | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
  label: string
): number {
  const resolved = value ?? fallback;
  if (!Number.isSafeInteger(resolved) || resolved < minimum || resolved > maximum) {
    throw new Error(`${label} must be an integer between ${minimum} and ${maximum}`);
  }
  return resolved;
}

export function resolvePlatformS3TransportPolicy(
  input: PlatformS3TransportPolicyInput = {}
): PlatformS3TransportPolicy {
  const policy = {
    connectionTimeoutMs: boundedInteger(
      input.connectionTimeoutMs,
      PLATFORM_S3_CONNECTION_TIMEOUT_MS,
      100,
      60_000,
      "S3 connection timeout"
    ),
    requestTimeoutMs: boundedInteger(
      input.requestTimeoutMs,
      PLATFORM_S3_REQUEST_TIMEOUT_MS,
      250,
      15 * 60_000,
      "S3 request timeout"
    ),
    socketTimeoutMs: boundedInteger(
      input.socketTimeoutMs,
      PLATFORM_S3_SOCKET_TIMEOUT_MS,
      250,
      5 * 60_000,
      "S3 socket timeout"
    ),
    maxAttempts: boundedInteger(input.maxAttempts, PLATFORM_S3_MAX_ATTEMPTS, 1, 5, "S3 max attempts"),
    maxSockets: boundedInteger(input.maxSockets, PLATFORM_S3_MAX_SOCKETS, 1, 256, "S3 max sockets")
  };
  if (policy.requestTimeoutMs < policy.socketTimeoutMs) {
    throw new Error("S3 request timeout must be greater than or equal to the socket timeout");
  }
  return policy;
}

export function createBoundedPlatformS3Client(input: PlatformS3ClientInput): S3Client {
  const region = input.region.trim();
  if (!region) throw new Error("S3 client requires a configured region");
  const policy = resolvePlatformS3TransportPolicy(input);
  const httpAgent = new HttpAgent({ keepAlive: true, maxSockets: policy.maxSockets });
  const httpsAgent = new HttpsAgent({ keepAlive: true, maxSockets: policy.maxSockets });
  return new S3Client({
    ...(input.endpoint?.trim() ? { endpoint: input.endpoint.trim() } : {}),
    ...(input.forcePathStyle !== undefined ? { forcePathStyle: input.forcePathStyle } : {}),
    ...(input.credentials ? { credentials: input.credentials } : {}),
    region,
    maxAttempts: policy.maxAttempts,
    retryMode: "standard",
    requestHandler: new NodeHttpHandler({
      connectionTimeout: policy.connectionTimeoutMs,
      requestTimeout: policy.requestTimeoutMs,
      socketTimeout: policy.socketTimeoutMs,
      throwOnRequestTimeout: true,
      httpAgent,
      httpsAgent
    })
  });
}
