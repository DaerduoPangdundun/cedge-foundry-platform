import { basename, resolve } from "node:path";

export const DOCKER_VOLUME_ARCHIVE_SCHEMA = "foundry-platform-docker-volume-archive/v1";
export const DEFAULT_VOLUME_ARCHIVE_IMAGE = "postgis/postgis:15-3.5-alpine";

const VOLUME_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,254}$/u;

function stringArg(args, name) {
  const index = args.indexOf(name);
  if (index < 0) return undefined;
  const value = args[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`${name} requires a value`);
  return value;
}

export function parseDockerVolumeArchiveArgs(args) {
  const flags = new Set(args.filter((value) => value.startsWith("--")));
  const known = new Set([
    "--apply",
    "--generate-key",
    "--help",
    "-h",
    "--volume",
    "--output-dir",
    "--key-file",
    "--image"
  ]);
  for (const flag of flags) {
    if (!known.has(flag)) throw new Error(`unknown argument: ${flag}`);
  }
  const options = {
    apply: args.includes("--apply"),
    generateKey: args.includes("--generate-key"),
    help: args.includes("--help") || args.includes("-h"),
    volume: stringArg(args, "--volume"),
    outputDir: stringArg(args, "--output-dir"),
    keyFile: stringArg(args, "--key-file"),
    image: stringArg(args, "--image") ?? DEFAULT_VOLUME_ARCHIVE_IMAGE
  };
  if (options.help) return options;
  if (options.generateKey) {
    if (!options.keyFile) throw new Error("--generate-key requires --key-file");
    if (options.volume || options.outputDir || options.apply) {
      throw new Error("--generate-key cannot be combined with archive options");
    }
    return options;
  }
  if (!options.volume) throw new Error("--volume is required");
  if (!VOLUME_NAME.test(options.volume)) throw new Error("--volume contains unsupported characters");
  if (options.apply && !options.keyFile && !process.env.PLATFORM_BACKUP_ENCRYPTION_KEY) {
    throw new Error("apply mode requires --key-file or PLATFORM_BACKUP_ENCRYPTION_KEY");
  }
  return options;
}

export function assertRetiredVolumeArchiveCandidate(volume) {
  if (!volume) throw new Error("source Docker volume was not found");
  if (volume.ownership !== "foundry_project") {
    throw new Error(`volume '${volume.name}' is not owned by the Foundry project`);
  }
  if (volume.active || volume.referenceCount > 0) {
    throw new Error(`volume '${volume.name}' still has container references`);
  }
  if (volume.declaredByCompose) {
    throw new Error(`volume '${volume.name}' is still declared by the current Compose configuration`);
  }
  if (volume.recoveryDisposition !== "archive_before_retire") {
    throw new Error(`volume '${volume.name}' is not classified as archive-before-retire`);
  }
  if (!Number.isFinite(volume.bytes) || volume.bytes <= 0) {
    throw new Error(`volume '${volume.name}' has no positive size evidence`);
  }
  return volume;
}

export function parsePgControlEvidence(output) {
  const fields = new Map();
  for (const line of String(output ?? "").split(/\r?\n/u)) {
    const separator = line.indexOf(":");
    if (separator <= 0) continue;
    fields.set(line.slice(0, separator).trim(), line.slice(separator + 1).trim());
  }
  const systemIdentifier = fields.get("Database system identifier");
  const clusterState = fields.get("Database cluster state");
  if (!/^\d{10,}$/u.test(systemIdentifier ?? "")) {
    throw new Error("pg_controldata did not return a valid database system identifier");
  }
  if (!clusterState) throw new Error("pg_controldata did not return database cluster state");
  return {
    systemIdentifier,
    clusterState,
    blockSize: Number(fields.get("Database block size")),
    walSegmentBytes: Number(fields.get("Bytes per WAL segment"))
  };
}

export function archiveRunName(volume, checkedAt = new Date().toISOString()) {
  const timestamp = new Date(checkedAt).toISOString().replace(/[:.]/gu, "-");
  return `${timestamp}-${volume.replace(/[^A-Za-z0-9_.-]/gu, "-")}`;
}

export function buildDockerVolumeArchiveManifest({
  checkedAt,
  source,
  sourcePgControl,
  image,
  imageDigest,
  archivePath,
  encryptedBytes,
  encryptedSha256,
  plaintextBytes,
  plaintextSha256,
  restoredPgControl,
  restoreDrillVolume
}) {
  if (sourcePgControl.systemIdentifier !== restoredPgControl.systemIdentifier) {
    throw new Error("restore drill PostgreSQL system identifier does not match the source volume");
  }
  return {
    schema: DOCKER_VOLUME_ARCHIVE_SCHEMA,
    checkedAt: new Date(checkedAt).toISOString(),
    source: {
      volume: source.name,
      bytes: source.bytes,
      createdAt: source.createdAt,
      driver: source.driver,
      composeProject: source.composeProject,
      composeVolume: source.composeVolume,
      active: false,
      declaredByCompose: false,
      mountedReadOnly: true,
      pgControl: sourcePgControl
    },
    archive: {
      fileName: basename(archivePath),
      encryptedBytes,
      encryptedSha256,
      plaintextFormat: "tar+gzip",
      plaintextBytes,
      plaintextSha256,
      encryptionFormat: "foundry-platform-backup-v1"
    },
    runtime: { image, imageDigest },
    verification: {
      status: "restorable",
      archiveAuthentication: "passed",
      extraction: "passed",
      sourceSystemIdentifier: sourcePgControl.systemIdentifier,
      restoredSystemIdentifier: restoredPgControl.systemIdentifier,
      restoredClusterState: restoredPgControl.clusterState,
      temporaryRestoreVolume: restoreDrillVolume,
      temporaryRestoreVolumeRemoved: true
    }
  };
}

export function resolvedArchivePath(outputDir, runName) {
  return resolve(outputDir, runName, "volume.tar.gz.enc");
}

export function dockerVolumeArchiveSourceArgs(volume, image) {
  return [
    "run", "--rm", "--network", "none",
    "--mount", `type=volume,src=${volume},dst=/source,readonly`,
    "--entrypoint", "tar", image, "-czf", "-", "-C", "/source", "."
  ];
}

export function dockerVolumeArchiveRestoreArgs(volume, image) {
  return [
    "run", "--rm", "-i", "--network", "none",
    "--mount", `type=volume,src=${volume},dst=/restore`,
    "--entrypoint", "tar", image, "-xzf", "-", "-C", "/restore"
  ];
}
