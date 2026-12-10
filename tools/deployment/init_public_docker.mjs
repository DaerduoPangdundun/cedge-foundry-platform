import { randomBytes } from "node:crypto";
import { chmod, lstat, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const generatedSecretKeys = [
  "platform_postgres_password",
  "platform_postgres_app_password",
  "platform_redis_password",
  "milvus_minio_access_key",
  "milvus_minio_secret_key",
  "platform_identity_session_secret",
  "platform_secret_master_key",
  "platform_notepad_collaboration_secret",
  "platform_agent_lite_access_secret"
];

async function readLocalFile(path) {
  const stat = await lstat(path);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error("Expected a regular local configuration file");
  return readFile(path, "utf8");
}

async function writeIfMissing(path, content, mode) {
  try {
    await writeFile(path, content, { encoding: "utf8", flag: "wx", mode });
  } catch (error) {
    if (error?.code !== "EEXIST") throw error;
  }
  return readLocalFile(path);
}

function localEnv(values) {
  return Object.entries(values).map(([key, value]) => `${key}=${JSON.stringify(value)}\n`).join("");
}

export async function initPublicDocker(workspace) {
  const secrets = join(workspace, ".platform", "public-docker-secrets");
  await mkdir(secrets, { recursive: true, mode: 0o700 });
  const directory = await lstat(secrets);
  if (!directory.isDirectory() || directory.isSymbolicLink()) throw new Error("Expected a local secrets directory");
  if (process.platform !== "win32") await chmod(secrets, 0o700);

  // Compose mounts each secret file by itself. Runtime UIDs must be able to read
  // the mount, while the private host directory controls access to the files.
  const values = {};
  for (const key of generatedSecretKeys) {
    const secret = (await writeIfMissing(join(secrets, key), `${randomBytes(32).toString("base64url")}\n`, 0o644)).trim();
    if (!/^[A-Za-z0-9_-]{43}$/u.test(secret)) throw new Error(`Invalid generated secret file: ${key}`);
    values[key] = secret;
  }

  const runtime = localEnv({
    FOUNDRY_DATABASE_URL: `postgresql://foundry_platform_app:${values.platform_postgres_app_password}@postgres:5432/foundry_platform`,
    PLATFORM_REDIS_URL: `redis://:${values.platform_redis_password}@redis:6379`,
    PLATFORM_IDENTITY_SESSION_SECRET: values.platform_identity_session_secret,
    PLATFORM_SECRET_MASTER_KEY: values.platform_secret_master_key,
    PLATFORM_NOTEPAD_COLLABORATION_SECRET: values.platform_notepad_collaboration_secret,
    PLATFORM_AGENT_LITE_ACCESS_SECRET: values.platform_agent_lite_access_secret
  });
  const redis = [
    "bind 0.0.0.0",
    "protected-mode yes",
    "appendonly yes",
    "dir /data",
    `requirepass ${values.platform_redis_password}`,
    ""
  ].join("\n");
  for (const [name, content] of [["platform_app_runtime.env", runtime], ["platform_redis.conf", redis]]) {
    const current = await writeIfMissing(join(secrets, name), content, 0o644);
    if (current !== content) throw new Error(`Generated configuration and stored secret files do not match: ${name}`);
  }

  const template = await readFile(join(workspace, "compose.env.example"), "utf8");
  await writeIfMissing(join(workspace, "compose.env"), template, 0o644);
}

const script = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === script) {
  await initPublicDocker(resolve(dirname(script), "../.."));
  console.log("Public Docker configuration ready. Existing credentials were kept.");
}
