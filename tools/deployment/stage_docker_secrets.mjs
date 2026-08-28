import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, parse, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const dockerSecretFileNames = Object.freeze({
  postgresPassword: "platform_postgres_password",
  postgresAppPassword: "platform_postgres_app_password",
  mapPostgresPassword: "platform_map_postgres_password",
  redisPassword: "platform_redis_password",
  redisConfig: "platform_redis.conf",
  minioAccessKey: "milvus_minio_access_key",
  minioSecretKey: "milvus_minio_secret_key",
  martinDatabaseUrl: "platform_martin_database_url",
  martinObjectDatabaseUrl: "platform_martin_object_database_url",
  pgBackRestS3Key: "platform_pgbackrest_s3_key",
  pgBackRestS3KeySecret: "platform_pgbackrest_s3_key_secret",
  pgBackRestCipherPass: "platform_pgbackrest_cipher_pass",
  appRuntimeEnv: "platform_app_runtime.env"
});

export function parseDotEnv(source) {
  const values = new Map();
  for (const rawLine of String(source).split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator <= 0) continue;
    const name = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    values.set(name, value);
  }
  return values;
}

function requiredSecret(values, name) {
  const value = String(values.get(name) ?? "");
  if (!value || /[\0\r\n]/u.test(value)) {
    throw new Error(`${name} must be a non-empty single-line value`);
  }
  return value;
}

function redisQuoted(value) {
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

function optionalSingleLine(values, name, fallback = "") {
  const value = String(values.get(name) ?? fallback);
  if (/[\0\r\n]/u.test(value)) {
    throw new Error(`${name} must be a single-line value`);
  }
  return value;
}

function enabledValue(values, name) {
  const value = optionalSingleLine(values, name).trim().toLowerCase();
  if (!value) return false;
  if (value === "true") return true;
  if (value === "false") return false;
  throw new Error(`${name} must be true or false`);
}

function safeDatabaseIdentity(values, name, fallback) {
  const value = optionalSingleLine(values, name, fallback);
  if (!/^[A-Za-z_][A-Za-z0-9_-]*$/u.test(value)) {
    throw new Error(`${name} must be a safe PostgreSQL identity`);
  }
  return value;
}

function validatedPostgresUrl(value) {
  if (!value) return "";
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("PLATFORM_DATABASE_URL must be a valid PostgreSQL URL");
  }
  if (!["postgres:", "postgresql:"].includes(parsed.protocol) || !parsed.hostname || !parsed.pathname.slice(1)) {
    throw new Error("PLATFORM_DATABASE_URL must target a PostgreSQL host and database");
  }
  return value;
}

function dotenvLine(name, value) {
  return `${name}=${JSON.stringify(value)}\n`;
}

export function deriveDockerSecrets(values) {
  const postgresPassword = requiredSecret(values, "PLATFORM_POSTGRES_PASSWORD");
  const postgresAppPassword = requiredSecret(values, "PLATFORM_POSTGRES_APP_PASSWORD");
  const mapPostgresPassword = requiredSecret(values, "PLATFORM_MAP_POSTGRES_PASSWORD");
  const redisPassword = requiredSecret(values, "PLATFORM_REDIS_PASSWORD");
  const minioAccessKey = requiredSecret(values, "MILVUS_MINIO_ACCESS_KEY");
  const minioSecretKey = requiredSecret(values, "MILVUS_MINIO_SECRET_KEY");
  const mapUser = safeDatabaseIdentity(values, "PLATFORM_MAP_POSTGRES_USER", "foundry_gotham_gis");
  const mapDatabase = safeDatabaseIdentity(values, "PLATFORM_MAP_POSTGRES_DB", "foundry_gotham_gis");
  const appUser = safeDatabaseIdentity(values, "PLATFORM_POSTGRES_APP_USER", "foundry_platform_app");
  const appDatabase = safeDatabaseIdentity(values, "PLATFORM_POSTGRES_DB", "foundry_platform");
  const configuredDatabaseUrl = validatedPostgresUrl(optionalSingleLine(values, "PLATFORM_DATABASE_URL"));
  const appDatabaseUrl = configuredDatabaseUrl
    || `postgresql://${encodeURIComponent(appUser)}:${encodeURIComponent(postgresAppPassword)}@postgres:5432/${encodeURIComponent(appDatabase)}`;
  const appRedisUrl = `redis://:${encodeURIComponent(redisPassword)}@redis:6379/0`;
  const collaborationSecret = optionalSingleLine(values, "PLATFORM_NOTEPAD_COLLABORATION_SECRET");
  const supportOrganizationId = optionalSingleLine(values, "PLATFORM_SUPPORT_ORGANIZATION_ID");
  const supportSpaceId = optionalSingleLine(values, "PLATFORM_SUPPORT_SPACE_ID");
  if (Boolean(supportOrganizationId) !== Boolean(supportSpaceId)) {
    throw new Error("PLATFORM_SUPPORT_ORGANIZATION_ID and PLATFORM_SUPPORT_SPACE_ID must be configured together");
  }
  const proxyClaimTokens = optionalSingleLine(
    values,
    "DATA_CONNECTION_AGENT_PROXY_CLAIM_TOKEN_SHA256_BY_AGENT_ID_JSON",
    "{}"
  );
  let parsedProxyClaimTokens;
  try {
    parsedProxyClaimTokens = JSON.parse(proxyClaimTokens);
  } catch {
    throw new Error("DATA_CONNECTION_AGENT_PROXY_CLAIM_TOKEN_SHA256_BY_AGENT_ID_JSON must be valid JSON");
  }
  if (!parsedProxyClaimTokens || Array.isArray(parsedProxyClaimTokens) || typeof parsedProxyClaimTokens !== "object") {
    throw new Error("DATA_CONNECTION_AGENT_PROXY_CLAIM_TOKEN_SHA256_BY_AGENT_ID_JSON must be a JSON object");
  }
  let appRuntimeEnv = dotenvLine("FOUNDRY_DATABASE_URL", appDatabaseUrl)
    + dotenvLine("DATABASE_URL", appDatabaseUrl)
    + dotenvLine("PLATFORM_REDIS_URL", appRedisUrl)
    + dotenvLine("DATA_CONNECTION_AGENT_PROXY_CLAIM_TOKEN_SHA256_BY_AGENT_ID_JSON", proxyClaimTokens);
  if (collaborationSecret) {
    appRuntimeEnv += dotenvLine("PLATFORM_NOTEPAD_COLLABORATION_SECRET", collaborationSecret);
  }
  if (supportOrganizationId && supportSpaceId) {
    appRuntimeEnv += dotenvLine("PLATFORM_SUPPORT_ORGANIZATION_ID", supportOrganizationId)
      + dotenvLine("PLATFORM_SUPPORT_SPACE_ID", supportSpaceId);
  }
  const secrets = new Map([
    [dockerSecretFileNames.postgresPassword, postgresPassword],
    [dockerSecretFileNames.postgresAppPassword, postgresAppPassword],
    [dockerSecretFileNames.mapPostgresPassword, mapPostgresPassword],
    [dockerSecretFileNames.redisPassword, redisPassword],
    [dockerSecretFileNames.redisConfig, `appendonly yes\nrequirepass ${redisQuoted(redisPassword)}\n`],
    [dockerSecretFileNames.minioAccessKey, minioAccessKey],
    [dockerSecretFileNames.minioSecretKey, minioSecretKey],
    [
      dockerSecretFileNames.martinDatabaseUrl,
      `postgresql://${encodeURIComponent(mapUser)}:${encodeURIComponent(mapPostgresPassword)}@map-postgis:5432/${encodeURIComponent(mapDatabase)}`
    ],
    [dockerSecretFileNames.martinObjectDatabaseUrl, appDatabaseUrl],
    [dockerSecretFileNames.appRuntimeEnv, appRuntimeEnv]
  ]);
  if (enabledValue(values, "PLATFORM_POSTGRES_PITR_ENABLED")) {
    const s3Key = requiredSecret(values, "PLATFORM_POSTGRES_PITR_S3_KEY");
    const s3KeySecret = requiredSecret(values, "PLATFORM_POSTGRES_PITR_S3_KEY_SECRET");
    const cipherPass = requiredSecret(values, "PLATFORM_POSTGRES_PITR_CIPHER_PASS");
    if (Buffer.byteLength(cipherPass, "utf8") < 32) {
      throw new Error("PLATFORM_POSTGRES_PITR_CIPHER_PASS must contain at least 32 bytes");
    }
    secrets.set(dockerSecretFileNames.pgBackRestS3Key, s3Key);
    secrets.set(dockerSecretFileNames.pgBackRestS3KeySecret, s3KeySecret);
    secrets.set(dockerSecretFileNames.pgBackRestCipherPass, cipherPass);
  }
  return secrets;
}

function assertBoundedOutputDirectory(outputDirectory) {
  const parsed = parse(outputDirectory);
  if (outputDirectory === parsed.root || resolve(outputDirectory) === resolve(parsed.root)) {
    throw new Error(`Refusing to stage Docker secrets at a filesystem root: ${outputDirectory}`);
  }
}

export async function stageDockerSecrets({ envFile, outputDirectory }) {
  const envPath = resolve(envFile);
  const secretDirectory = resolve(outputDirectory);
  assertBoundedOutputDirectory(secretDirectory);
  const values = parseDotEnv(await readFile(envPath, "utf8"));
  const secrets = deriveDockerSecrets(values);
  await mkdir(secretDirectory, { recursive: true, mode: 0o700 });
  await chmod(secretDirectory, 0o700);
  for (const [fileName, value] of secrets) {
    const target = resolve(secretDirectory, fileName);
    if (dirname(target) !== secretDirectory) throw new Error(`Unsafe Docker secret filename: ${fileName}`);
    const temporary = `${target}.tmp`;
    try {
      await writeFile(temporary, value, { encoding: "utf8", mode: 0o600 });
      await chmod(temporary, 0o600);
      await rename(temporary, target);
      await chmod(target, 0o600);
    } finally {
      await rm(temporary, { force: true });
    }
  }
  const desiredNames = new Set(secrets.keys());
  for (const fileName of Object.values(dockerSecretFileNames)) {
    if (desiredNames.has(fileName)) continue;
    const stalePath = resolve(secretDirectory, fileName);
    if (dirname(stalePath) !== secretDirectory) throw new Error(`Unsafe stale Docker secret filename: ${fileName}`);
    await rm(stalePath, { force: true });
  }
  return { outputDirectory: secretDirectory, files: [...secrets.keys()] };
}

async function main() {
  const args = process.argv.slice(2);
  const valueAfter = (flag, fallback) => {
    const index = args.indexOf(flag);
    return index >= 0 ? args[index + 1] : fallback;
  };
  const result = await stageDockerSecrets({
    envFile: valueAfter("--env-file", "compose.env"),
    outputDirectory: valueAfter("--output-dir", ".platform/docker-secrets")
  });
  console.log(JSON.stringify({
    status: "staged",
    outputDirectory: result.outputDirectory,
    files: result.files
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(isAbsolute(process.argv[1]) ? process.argv[1] : resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
