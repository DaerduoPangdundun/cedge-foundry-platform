import { createHash, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { createReadStream } from "node:fs";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

import { runDockerVolumeAudit } from "./audit_foundry_platform_docker_volumes.mjs";
import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import { runBoundedCommand } from "./check_foundry_platform_db_storage_host.mjs";
import {
  decryptPlatformBackupToWritable,
  encryptPlatformBackupStream
} from "./platform_backup_crypto.mjs";
import {
  archiveRunName,
  assertRetiredVolumeArchiveCandidate,
  buildDockerVolumeArchiveManifest,
  dockerVolumeArchiveRestoreArgs,
  dockerVolumeArchiveSourceArgs,
  parseDockerVolumeArchiveArgs,
  parsePgControlEvidence,
  resolvedArchivePath
} from "./platform_docker_volume_archive_contract.mjs";

const COMMAND_TIMEOUT_MS = 30_000;
const STREAM_ERROR_LIMIT = 64 * 1024;
const RESTORE_START_TIMEOUT_MS = 120_000;

function printHelp() {
  console.log([
    "Retired Foundry Docker volume archive and restore drill",
    "",
    "Usage:",
    "  node tools/database/archive_retired_foundry_docker_volume.mjs --volume NAME",
    "  node tools/database/archive_retired_foundry_docker_volume.mjs --volume NAME --key-file PATH --apply",
    "  node tools/database/archive_retired_foundry_docker_volume.mjs --generate-key --key-file PATH",
    "",
    "Safety:",
    "  Dry-run is the default. Apply never deletes the source volume.",
    "  The source must be Foundry-owned, unreferenced, absent from current Compose declarations,",
    "  and classified by the volume audit as archive-before-retire.",
    "  Source data is mounted read-only and streamed directly into an AES-256-GCM archive.",
    "  Verification restores into a newly-created disposable volume, starts PostgreSQL without",
    "  publishing a port, verifies the system identifier, then removes the drill resources.",
    "",
    "Options:",
    "  --volume NAME       Retired Docker volume to archive.",
    "  --output-dir PATH   Archive root (default artifacts/db-volume-archives).",
    "  --key-file PATH     File containing at least 32 bytes of encryption key material.",
    "  --image IMAGE       Compatible PostgreSQL image used for archive and drill.",
    "  --apply             Create and verify the encrypted archive.",
    "  --generate-key      Create a new 48-byte recovery key; requires --key-file."
  ].join("\n"));
}

async function checkedDocker(args, options = {}) {
  const result = await runBoundedCommand("docker", args, {
    timeoutMs: options.timeoutMs ?? COMMAND_TIMEOUT_MS,
    maxOutputBytes: options.maxOutputBytes ?? 1024 * 1024,
    cwd: options.cwd
  });
  if (result.exitCode !== 0 || result.overflow) {
    const detail = String(result.stderr || result.stdout || result.error || "unknown failure").trim();
    throw new Error(`docker ${args.slice(0, 2).join(" ")} failed: ${detail}`);
  }
  return result.stdout;
}

function streamingDocker(args) {
  const child = spawn("docker", args, {
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"]
  });
  let stderr = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => {
    if (Buffer.byteLength(stderr) < STREAM_ERROR_LIMIT) stderr += chunk;
  });
  const completed = new Promise((resolvePromise, rejectPromise) => {
    child.once("error", rejectPromise);
    child.once("close", (code, signal) => {
      if (code === 0) return resolvePromise();
      rejectPromise(new Error(`streaming Docker command exited ${code ?? signal}: ${stderr.trim()}`));
    });
  });
  return { child, completed };
}

function meteredTransform() {
  const hash = createHash("sha256");
  let bytes = 0;
  const stream = new Transform({
    transform(chunk, _encoding, callback) {
      bytes += chunk.length;
      hash.update(chunk);
      callback(null, chunk);
    }
  });
  return { stream, evidence: () => ({ bytes, sha256: hash.digest("hex") }) };
}

async function sha256File(path) {
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), new Transform({
    transform(chunk, _encoding, callback) {
      hash.update(chunk);
      callback();
    }
  }));
  return hash.digest("hex");
}

async function keyEnvironment(keyFile) {
  if (!keyFile) return process.env;
  const key = (await readFile(resolve(keyFile), "utf8")).trim();
  if (Buffer.byteLength(key, "utf8") < 32) throw new Error("key file must contain at least 32 bytes");
  return { ...process.env, PLATFORM_BACKUP_ENCRYPTION_KEY: key };
}

async function generateKeyFile(keyFile) {
  const keyPath = resolve(keyFile);
  await mkdir(dirname(keyPath), { recursive: true });
  await writeFile(keyPath, `${randomBytes(48).toString("base64url")}\n`, { flag: "wx", mode: 0o600 });
  return keyPath;
}

async function pgControl(volume, image) {
  const output = await checkedDocker([
    "run", "--rm", "--network", "none",
    "--mount", `type=volume,src=${volume},dst=/source,readonly`,
    "--entrypoint", "pg_controldata", image, "/source"
  ]);
  return parsePgControlEvidence(output);
}

async function imageDigest(image) {
  const output = await checkedDocker(["image", "inspect", image, "--format", "{{json .RepoDigests}}"]);
  const digests = JSON.parse(output);
  return Array.isArray(digests) && digests[0] ? digests[0] : image;
}

async function sourceArchive({ volume, image, archivePath, environment }) {
  const source = streamingDocker(dockerVolumeArchiveSourceArgs(volume, image));
  source.child.stdin.end();
  const meter = meteredTransform();
  try {
    await encryptPlatformBackupStream(
      source.child.stdout.pipe(meter.stream),
      archivePath,
      `${volume}.tar.gz`,
      environment
    );
    await source.completed;
    return meter.evidence();
  } catch (error) {
    source.child.kill();
    await rm(archivePath, { force: true }).catch(() => undefined);
    throw error;
  }
}

async function restoreArchive({ archivePath, volume, image, environment }) {
  const extractor = streamingDocker(dockerVolumeArchiveRestoreArgs(volume, image));
  const meter = meteredTransform();
  const forwarding = pipeline(meter.stream, extractor.child.stdin);
  const decryption = decryptPlatformBackupToWritable(archivePath, meter.stream, environment);
  try {
    await Promise.all([decryption, forwarding, extractor.completed]);
    return meter.evidence();
  } catch (error) {
    extractor.child.kill();
    await Promise.allSettled([forwarding, extractor.completed]);
    throw error;
  }
}

async function waitForPostgres(container) {
  const deadline = Date.now() + RESTORE_START_TIMEOUT_MS;
  let lastError = "not ready";
  while (Date.now() < deadline) {
    const result = await runBoundedCommand("docker", ["exec", container, "pg_isready", "-h", "/var/run/postgresql"], {
      timeoutMs: 5000,
      maxOutputBytes: 64 * 1024
    });
    if (result.exitCode === 0) return;
    lastError = String(result.stderr || result.stdout || result.error || lastError).trim();
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 1000));
  }
  throw new Error(`restored PostgreSQL did not become ready: ${lastError}`);
}

async function liveRestoreProbe({ volume, image, expectedSystemIdentifier }) {
  const suffix = randomBytes(6).toString("hex");
  const container = `foundry-volume-restore-drill-${suffix}`;
  try {
    await checkedDocker([
      "run", "-d", "--name", container, "--network", "none",
      "--mount", `type=volume,src=${volume},dst=/var/lib/postgresql/data`,
      "-e", "POSTGRES_USER=foundry_gotham_gis",
      "-e", "POSTGRES_DB=foundry_gotham_gis",
      image
    ]);
    await waitForPostgres(container);
    const systemIdentifier = (await checkedDocker([
      "exec", container, "psql", "-U", "foundry_gotham_gis", "-d", "foundry_gotham_gis",
      "-Atqc", "select system_identifier from pg_control_system()"
    ])).trim();
    if (systemIdentifier !== expectedSystemIdentifier) {
      throw new Error(`live restore system identifier mismatch: ${systemIdentifier}`);
    }
    return { container, systemIdentifier, database: "foundry_gotham_gis", ready: true };
  } finally {
    await runBoundedCommand("docker", ["rm", "-f", container], { timeoutMs: COMMAND_TIMEOUT_MS }).catch(() => undefined);
  }
}

async function archiveRetiredVolume(options) {
  const root = resolveRepoRoot(process.cwd());
  const report = await runDockerVolumeAudit({ writeArtifacts: false }, { root });
  const source = assertRetiredVolumeArchiveCandidate(report.volumes.find((volume) => volume.name === options.volume));
  const sourcePgControl = await pgControl(source.name, options.image);
  const digest = await imageDigest(options.image);
  const outputDir = resolve(root, options.outputDir ?? "artifacts/db-volume-archives");
  const checkedAt = new Date().toISOString();
  const runName = archiveRunName(source.name, checkedAt);
  const archivePath = resolvedArchivePath(outputDir, runName);
  const plan = {
    mode: options.apply ? "apply" : "dry_run",
    source,
    sourcePgControl,
    image: options.image,
    imageDigest: digest,
    archivePath,
    sourceWillBeDeleted: false,
    restoreDrill: options.apply
  };
  if (!options.apply) return { kind: "foundry_retired_docker_volume_archive", status: "planned", plan };

  const environment = await keyEnvironment(options.keyFile);
  await mkdir(dirname(archivePath), { recursive: true });
  process.stderr.write(`${JSON.stringify({ phase: "archive", volume: source.name, archivePath })}\n`);
  const plaintext = await sourceArchive({ volume: source.name, image: options.image, archivePath, environment });
  const archiveStats = await stat(archivePath);
  const encryptedSha256 = await sha256File(archivePath);
  const restoreVolume = `foundry-platform-volume-restore-drill-${randomBytes(8).toString("hex")}`;
  let restoreVolumeCreated = false;
  let restoredPgControl;
  let liveProbe;
  try {
    await checkedDocker([
      "volume", "create",
      "--label", "foundry.platform.purpose=volume_restore_drill",
      "--label", `foundry.platform.source_volume=${source.name}`,
      restoreVolume
    ]);
    restoreVolumeCreated = true;
    process.stderr.write(`${JSON.stringify({ phase: "restore_drill", volume: restoreVolume })}\n`);
    const restored = await restoreArchive({ archivePath, volume: restoreVolume, image: options.image, environment });
    if (restored.bytes !== plaintext.bytes || restored.sha256 !== plaintext.sha256) {
      throw new Error("decrypted archive byte count or SHA-256 differs from the source stream");
    }
    restoredPgControl = await pgControl(restoreVolume, options.image);
    if (restoredPgControl.systemIdentifier !== sourcePgControl.systemIdentifier) {
      throw new Error("offline restored PostgreSQL system identifier differs from source");
    }
    liveProbe = await liveRestoreProbe({
      volume: restoreVolume,
      image: options.image,
      expectedSystemIdentifier: sourcePgControl.systemIdentifier
    });
  } finally {
    if (restoreVolumeCreated) await checkedDocker(["volume", "rm", restoreVolume]);
  }

  const manifest = buildDockerVolumeArchiveManifest({
    checkedAt,
    source,
    sourcePgControl,
    image: options.image,
    imageDigest: digest,
    archivePath,
    encryptedBytes: archiveStats.size,
    encryptedSha256,
    plaintextBytes: plaintext.bytes,
    plaintextSha256: plaintext.sha256,
    restoredPgControl,
    restoreDrillVolume: restoreVolume
  });
  manifest.verification.livePostgres = liveProbe;
  const manifestPath = join(dirname(archivePath), "manifest.json");
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { flag: "wx", mode: 0o600 });
  return {
    kind: "foundry_retired_docker_volume_archive",
    status: "verified",
    sourceVolumePreserved: true,
    archivePath,
    manifestPath,
    manifest
  };
}

async function main() {
  const options = parseDockerVolumeArchiveArgs(process.argv.slice(2));
  if (options.help) return printHelp();
  if (options.generateKey) {
    const keyPath = await generateKeyFile(options.keyFile);
    console.log(JSON.stringify({ kind: "foundry_backup_recovery_key", status: "created", keyPath }, null, 2));
    return;
  }
  console.log(JSON.stringify(await archiveRetiredVolume(options), null, 2));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
