import { existsSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { createPlatformBlobStore } from "../../../core/persistence/platform_blob_store.js";
import { requireConfiguredPlatformPersistence } from "../../../core/persistence/postgres/platform_persistence_postgres.js";
import {
  platformBlobBackendConfig,
  platformBlobObjectStoreConfig
} from "../../../core/runtime/runtime_env.js";
import { createPlatformSecretStore } from "../../secrets/platform_secret_store.js";
import { createFunctionDeploymentWorkerArtifactProvider } from "./function_deployment_worker_artifacts.js";
import { createDockerFunctionDeploymentReplicaRuntime } from "./function_deployment_worker_docker_runtime.js";
import { FunctionDeploymentWorkerFleet } from "./function_deployment_worker_fleet.js";
import { createFunctionDeploymentWorkerHttpServer } from "./function_deployment_worker_http_server.js";

export async function runFunctionDeploymentWorkerProcess(
  environment: NodeJS.ProcessEnv = process.env
): Promise<void> {
  const appRoot = resolveAppRoot(environment.PLATFORM_APP_ROOT);
  const namespace = requiredEnvironment(environment, "FOUNDRY_FUNCTIONS_DEPLOYMENT_NAMESPACE");
  const token = workerToken(environment);
  const host = environment.FOUNDRY_FUNCTIONS_DEPLOYMENT_WORKER_HOST?.trim() || "127.0.0.1";
  const port = positiveInteger(environment.FOUNDRY_FUNCTIONS_DEPLOYMENT_WORKER_PORT, 8091);
  const persistence = requireConfiguredPlatformPersistence(appRoot);
  await persistence.ready?.();
  const blobBackend = platformBlobBackendConfig();
  const storage = {
    namespace,
    blobBackend,
    blobObjectStore: platformBlobObjectStoreConfig(blobBackend)
  };
  const blobStore = createPlatformBlobStore(appRoot, storage);
  const secretStore = createPlatformSecretStore(appRoot, storage, persistence);
  const workRoot = environment.FOUNDRY_FUNCTIONS_DEPLOYMENT_WORK_ROOT?.trim();
  const fleet = new FunctionDeploymentWorkerFleet({
    artifactProvider: createFunctionDeploymentWorkerArtifactProvider(blobStore, { workRoot }),
    secretResolver: {
      resolve: (ref, tenantScope) => secretStore.getSecret(ref, tenantScope)
    },
    replicaRuntime: createDockerFunctionDeploymentReplicaRuntime({
      workRoot,
      volumesFrom: environment.FOUNDRY_FUNCTIONS_DEPLOYMENT_VOLUMES_FROM
    }),
    scaleDownIdleMs: positiveInteger(
      environment.FOUNDRY_FUNCTIONS_DEPLOYMENT_SCALE_DOWN_IDLE_MS,
      60_000
    )
  });
  const tls = workerTls(environment);
  const worker = createFunctionDeploymentWorkerHttpServer({
    fleet,
    bearerToken: token,
    host,
    port,
    reconcileIntervalMs: positiveInteger(
      environment.FOUNDRY_FUNCTIONS_DEPLOYMENT_RECONCILE_INTERVAL_MS,
      15_000
    ),
    ...tls
  });
  const address = await worker.listen();
  console.log(`Functions deployment worker listening on ${tls.tls ? "https" : "http"}://${address.host}:${address.port}`);
  let closing = false;
  const shutdown = async (signal: string) => {
    if (closing) return;
    closing = true;
    console.log(`Functions deployment worker stopping after ${signal}`);
    await worker.close().catch((error) => console.error("Functions worker shutdown failed", error));
    await persistence.close?.().catch((error) => console.error("Functions worker persistence close failed", error));
  };
  process.once("SIGINT", () => { void shutdown("SIGINT").finally(() => process.exit(0)); });
  process.once("SIGTERM", () => { void shutdown("SIGTERM").finally(() => process.exit(0)); });
}

function workerTls(environment: NodeJS.ProcessEnv): {
  tls?: { certificate: Buffer; privateKey: Buffer };
} {
  const certificatePath = environment.FOUNDRY_FUNCTIONS_DEPLOYMENT_TLS_CERT_FILE?.trim();
  const privateKeyPath = environment.FOUNDRY_FUNCTIONS_DEPLOYMENT_TLS_KEY_FILE?.trim();
  if (!certificatePath && !privateKeyPath) return {};
  if (!certificatePath || !privateKeyPath) {
    throw new Error("Functions deployment worker TLS certificate and key files must be configured together");
  }
  return {
    tls: {
      certificate: readBoundedFile(certificatePath, "TLS certificate"),
      privateKey: readBoundedFile(privateKeyPath, "TLS private key")
    }
  };
}

function readBoundedFile(path: string, label: string): Buffer {
  if (!isAbsolute(path)) throw new Error(`Functions deployment worker ${label} file must be absolute`);
  const stats = statSync(path);
  if (!stats.isFile() || stats.size <= 0 || stats.size > 1024 * 1024) {
    throw new Error(`Functions deployment worker ${label} file has an invalid size`);
  }
  return readFileSync(path);
}

function workerToken(environment: NodeJS.ProcessEnv): string {
  const direct = environment.FOUNDRY_FUNCTIONS_DEPLOYMENT_RUNTIME_TOKEN?.trim();
  const file = environment.FOUNDRY_FUNCTIONS_DEPLOYMENT_RUNTIME_TOKEN_FILE?.trim();
  if (direct && file) throw new Error("configure only one Functions deployment worker token source");
  const value = direct ?? (file ? readToken(file) : "");
  if (value.length < 32 || value.length > 16_384) {
    throw new Error("Functions deployment worker token must contain 32 to 16384 characters");
  }
  return value;
}

function readToken(path: string): string {
  if (!isAbsolute(path)) throw new Error("Functions deployment worker token file must be absolute");
  const stats = statSync(path);
  if (!stats.isFile() || stats.size < 32 || stats.size > 16_384) {
    throw new Error("Functions deployment worker token file has an invalid size");
  }
  return readFileSync(path, "utf8").trim();
}

function requiredEnvironment(environment: NodeJS.ProcessEnv, name: string): string {
  const value = environment[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function positiveInteger(value: string | undefined, fallback: number): number {
  if (!value?.trim()) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) throw new Error("Functions worker numeric environment value is invalid");
  return parsed;
}

function resolveAppRoot(configured?: string): string {
  if (configured?.trim()) return resolve(configured);
  let current = resolve(process.cwd());
  while (true) {
    if (
      existsSync(join(current, "apps", "api", "package.json"))
      && existsSync(join(current, "packages", "shared", "package.json"))
    ) return current;
    const parent = resolve(current, "..");
    if (parent === current) throw new Error("Foundry application root could not be resolved");
    current = parent;
  }
}
