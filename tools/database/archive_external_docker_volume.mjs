import { createHash, randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { lstat, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { pathToFileURL } from "node:url";

import { runDockerVolumeAudit } from "./audit_foundry_platform_docker_volumes.mjs";
import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import { runBoundedCommand } from "./check_foundry_platform_db_storage_host.mjs";
import {
  assertExternalVolumeArchiveCandidate,
  buildExternalDockerVolumeArchiveManifest,
  externalVolumeArchiveRestoreArgs,
  externalVolumeArchiveRunName,
  externalVolumeArchiveSourceArgs,
  parseExternalDockerVolumeArchiveArgs,
  resolvedExternalVolumeArchivePath
} from "./platform_external_docker_volume_archive_contract.mjs";
import {
  decryptPlatformBackupToWritable,
  encryptPlatformBackupStream
} from "./platform_backup_crypto.mjs";

const COMMAND_TIMEOUT_MS = 60_000;
const MAX_COMMAND_OUTPUT_BYTES = 256 * 1024;

function printHelp() {
  console.log([
    "External Docker volume encrypted archive and restore drill",
    "",
    "Usage:",
    "  npm run db:storage:volumes:archive-external -- --volume EXACT_NAME",
    "  npm run db:storage:volumes:archive-external -- --volume EXACT_NAME --key-file PATH --apply",
    "  npm run db:storage:volumes:archive-external -- --generate-key --key-file PATH",
    "",
    "Safety:",
    "  Dry-run is the default and never mounts the volume.",
    "  Apply accepts only an inactive, unreferenced, non-Foundry, non-Compose-declared exact volume.",
    "  The source is mounted read-only and streamed directly into authenticated AES-256-GCM encryption.",
    "  Verification decrypts into a new disposable volume with no network, proves stream identity and extraction,",
    "  removes the disposable volume, and never deletes the source volume.",
    "",
    "Options:",
    "  --volume NAME       Exact external Docker volume name.",
    "  --output-dir PATH   Archive root below the repository (default artifacts/db-external-volume-archives).",
    "  --key-file PATH     File containing at least 32 bytes of encryption key material.",
    "  --image IMAGE       Local tar-capable image; defaults to a pinned PostGIS image.",
    "  --apply             Create and restore-verify the encrypted archive.",
    "  --generate-key      Create a new 48-byte recovery key; requires --key-file."
  ].join("\n"));
}

function insideRoot(root, path) {
  const rel = relative(root, path);
  return rel && !rel.startsWith("..") && resolve(root, rel) === path;
}

async function checkedDocker(args, options = {}) {
  const result = await runBoundedCommand("docker", args, {
    timeoutMs: options.timeoutMs ?? COMMAND_TIMEOUT_MS,
    maxOutputBytes: options.maxOutputBytes ?? MAX_COMMAND_OUTPUT_BYTES
  });
  if (result.exitCode !== 0 || result.timedOut || result.overflow) {
    throw new Error(`docker ${args.join(" ")} failed: ${String(result.stderr || result.stdout || result.error || "unknown error").trim()}`);
  }
  return String(result.stdout ?? "").trim();
}

function streamingDocker(args) {
  const child = spawn("docker", args, { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  let stderr = "";
  child.stderr.on("data", (chunk) => {
    if (Buffer.byteLength(stderr, "utf8") < MAX_COMMAND_OUTPUT_BYTES) stderr += chunk.toString("utf8");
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
  const keyPath = resolve(keyFile);
  const metadata = await lstat(keyPath);
  if (metadata.isSymbolicLink() || !metadata.isFile() || metadata.size <= 0 || metadata.size > 64 * 1024) {
    throw new Error("key file must be a non-empty bounded regular non-symbolic-link file");
  }
  const key = (await readFile(keyPath, "utf8")).trim();
  if (Buffer.byteLength(key, "utf8") < 32 || /[\0\r\n]/u.test(key)) {
    throw new Error("key file must contain at least 32 bytes on one line");
  }
  return { ...process.env, PLATFORM_BACKUP_ENCRYPTION_KEY: key };
}

async function generateKeyFile(keyFile) {
  const keyPath = resolve(keyFile);
  await mkdir(dirname(keyPath), { recursive: true });
  await writeFile(keyPath, `${randomBytes(48).toString("base64url")}\n`, { flag: "wx", mode: 0o600 });
  return keyPath;
}

async function imageDigest(image) {
  const output = await checkedDocker(["image", "inspect", image, "--format", "{{json .RepoDigests}}"]);
  const digests = JSON.parse(output);
  return Array.isArray(digests) && digests[0] ? digests[0] : image;
}

async function sourceArchive({ volume, image, archivePath, environment }) {
  const source = streamingDocker(externalVolumeArchiveSourceArgs(volume, image));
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
  const extractor = streamingDocker(externalVolumeArchiveRestoreArgs(volume, image));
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

export async function archiveExternalDockerVolume(options) {
  const root = resolveRepoRoot(process.cwd());
  const report = await runDockerVolumeAudit({ writeArtifacts: false }, { root });
  const source = assertExternalVolumeArchiveCandidate(
    report.volumes.find((volume) => volume.name === options.volume)
  );
  const outputDir = resolve(root, options.outputDir ?? "artifacts/db-external-volume-archives");
  if (!insideRoot(root, outputDir)) throw new Error("output directory must resolve below the repository root");
  const checkedAt = new Date().toISOString();
  const runName = externalVolumeArchiveRunName(source.name, checkedAt);
  const archivePath = resolvedExternalVolumeArchivePath(outputDir, runName);
  const digest = await imageDigest(options.image);
  const plan = {
    mode: options.apply ? "apply" : "dry_run",
    source,
    image: options.image,
    imageDigest: digest,
    archivePath,
    sourceMountedReadOnly: options.apply,
    sourceWillBeDeleted: false,
    restoreDrill: options.apply
  };
  if (!options.apply) return { kind: "external_docker_volume_archive", status: "planned", plan };

  const environment = await keyEnvironment(options.keyFile);
  await mkdir(dirname(archivePath), { recursive: true });
  process.stderr.write(`${JSON.stringify({ phase: "archive", volume: source.name, archivePath })}\n`);
  const plaintext = await sourceArchive({ volume: source.name, image: options.image, archivePath, environment });
  const archiveStats = await stat(archivePath);
  const encryptedSha256 = await sha256File(archivePath);
  const restoreVolume = `foundry-platform-external-volume-restore-${randomBytes(8).toString("hex")}`;
  let restoreVolumeCreated = false;
  let restored;
  try {
    await checkedDocker([
      "volume", "create",
      "--label", "foundry.platform.purpose=external_volume_restore_drill",
      "--label", `foundry.platform.source_volume=${source.name}`,
      restoreVolume
    ]);
    restoreVolumeCreated = true;
    process.stderr.write(`${JSON.stringify({ phase: "restore_drill", volume: restoreVolume })}\n`);
    restored = await restoreArchive({ archivePath, volume: restoreVolume, image: options.image, environment });
    if (restored.bytes !== plaintext.bytes || restored.sha256 !== plaintext.sha256) {
      throw new Error("decrypted archive byte count or SHA-256 differs from the source stream");
    }
  } finally {
    if (restoreVolumeCreated) await checkedDocker(["volume", "rm", restoreVolume]);
  }

  const manifest = buildExternalDockerVolumeArchiveManifest({
    checkedAt,
    source,
    image: options.image,
    imageDigest: digest,
    archivePath,
    encryptedBytes: archiveStats.size,
    encryptedSha256,
    plaintextBytes: plaintext.bytes,
    plaintextSha256: plaintext.sha256,
    restoredBytes: restored.bytes,
    restoredSha256: restored.sha256,
    restoreDrillVolume: restoreVolume
  });
  const manifestPath = join(dirname(archivePath), "manifest.json");
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { flag: "wx", mode: 0o600 });
  return {
    kind: "external_docker_volume_archive",
    status: "verified",
    sourceVolumePreserved: true,
    archivePath,
    manifestPath,
    manifest
  };
}

async function main() {
  const options = parseExternalDockerVolumeArchiveArgs(process.argv.slice(2));
  if (options.help) return printHelp();
  if (options.generateKey) {
    const keyPath = await generateKeyFile(options.keyFile);
    console.log(JSON.stringify({ kind: "foundry_backup_recovery_key", status: "created", keyPath }, null, 2));
    return;
  }
  console.log(JSON.stringify(await archiveExternalDockerVolume(options), null, 2));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
