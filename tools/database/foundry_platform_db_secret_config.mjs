import { lstat, readFile } from "node:fs/promises";

const MAX_SECRET_BYTES = 64 * 1024;
const SAFE_HOST_PATTERN = /^[A-Za-z0-9._-]+$/u;

function configuredValue(environment, name) {
  if (!Object.prototype.hasOwnProperty.call(environment, name)) return undefined;
  const value = String(environment[name] ?? "");
  if (!value) throw new Error(`${name} must not be empty`);
  return value;
}

export async function readRequiredSecretFile(filePath, label) {
  const path = String(filePath ?? "");
  if (!path) throw new Error(`${label} file path must not be empty`);
  const metadata = await lstat(path);
  if (metadata.isSymbolicLink() || !metadata.isFile()) {
    throw new Error(`${label} must reference a regular non-symbolic-link file`);
  }
  if (metadata.size <= 0 || metadata.size > MAX_SECRET_BYTES) {
    throw new Error(`${label} file must contain between 1 and ${MAX_SECRET_BYTES} bytes`);
  }
  let value = await readFile(path, "utf8");
  value = value.replace(/\r?\n$/u, "");
  if (!value || /[\0\r\n]/u.test(value)) {
    throw new Error(`${label} must be a non-empty single-line value`);
  }
  return value;
}

async function resolveSecret(environment, directName, fileName, label, reader) {
  const directValue = configuredValue(environment, directName);
  const filePath = configuredValue(environment, fileName);
  if (directValue !== undefined && filePath !== undefined) {
    throw new Error(`${directName} and ${fileName} are mutually exclusive`);
  }
  if (filePath !== undefined) return reader(filePath, label);
  return directValue;
}

function requiredComponent(value, label) {
  const normalized = String(value ?? "");
  if (!normalized || /[\0\r\n]/u.test(normalized)) {
    throw new Error(`${label} must be a non-empty single-line value`);
  }
  return normalized;
}

export function postgresConnectionString({ host, port, database, user, password }) {
  const safeHost = requiredComponent(host, "PostgreSQL host");
  if (!SAFE_HOST_PATTERN.test(safeHost)) throw new Error("PostgreSQL host contains unsupported characters");
  const numericPort = Number(port);
  if (!Number.isInteger(numericPort) || numericPort < 1 || numericPort > 65535) {
    throw new Error("PostgreSQL port must be an integer between 1 and 65535");
  }
  const safeDatabase = requiredComponent(database, "PostgreSQL database");
  const safeUser = requiredComponent(user, "PostgreSQL user");
  const safePassword = requiredComponent(password, "PostgreSQL password");
  return `postgresql://${encodeURIComponent(safeUser)}:${encodeURIComponent(safePassword)}@${safeHost}:${numericPort}/${encodeURIComponent(safeDatabase)}`;
}

export async function resolveMigrationDatabaseConfig(
  environment = process.env,
  { readSecret = readRequiredSecretFile } = {}
) {
  const explicitMigrationUrl = await resolveSecret(
    environment,
    "FOUNDRY_MIGRATION_DATABASE_URL",
    "FOUNDRY_MIGRATION_DATABASE_URL_FILE",
    "migration database URL",
    readSecret
  );
  const fallbackUrl = configuredValue(environment, "FOUNDRY_DATABASE_URL")
    ?? configuredValue(environment, "DATABASE_URL");
  const migrationPasswordDirect = configuredValue(environment, "PLATFORM_POSTGRES_PASSWORD");
  const migrationPasswordFile = configuredValue(environment, "PLATFORM_POSTGRES_PASSWORD_FILE");
  if ((explicitMigrationUrl !== undefined || fallbackUrl !== undefined)
      && (migrationPasswordDirect !== undefined || migrationPasswordFile !== undefined)) {
    throw new Error("Database URL configuration and PostgreSQL password configuration are mutually exclusive");
  }
  const migrationPassword = explicitMigrationUrl !== undefined || fallbackUrl !== undefined
    ? undefined
    : await resolveSecret(
        environment,
        "PLATFORM_POSTGRES_PASSWORD",
        "PLATFORM_POSTGRES_PASSWORD_FILE",
        "migration database password",
        readSecret
      );
  const connectionString = explicitMigrationUrl
    ?? fallbackUrl
    ?? (migrationPassword === undefined
      ? undefined
      : postgresConnectionString({
          host: environment.PLATFORM_POSTGRES_HOST ?? "postgres",
          port: environment.PLATFORM_POSTGRES_PORT ?? "5432",
          database: environment.PLATFORM_POSTGRES_DB ?? "foundry_platform",
          user: environment.PLATFORM_POSTGRES_USER ?? "foundry_platform",
          password: migrationPassword
        }));
  if (!connectionString) {
    throw new Error(
      "A migration database URL or PLATFORM_POSTGRES_PASSWORD_FILE is required"
    );
  }

  const runtimeRole = configuredValue(environment, "PLATFORM_POSTGRES_APP_USER");
  const runtimePassword = await resolveSecret(
    environment,
    "PLATFORM_POSTGRES_APP_PASSWORD",
    "PLATFORM_POSTGRES_APP_PASSWORD_FILE",
    "runtime database role password",
    readSecret
  );
  if (Boolean(runtimeRole) !== Boolean(runtimePassword)) {
    throw new Error(
      "PLATFORM_POSTGRES_APP_USER and its password or password file must be configured together"
    );
  }
  return { connectionString, runtimeRole, runtimePassword };
}
