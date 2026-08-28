import { basename, resolve } from "node:path";

import {
  assertExternalRetirementCandidate,
  classifyExternalRetirementCandidate
} from "./platform_docker_volume_retirement_contract.mjs";

export const EXTERNAL_DOCKER_VOLUME_ARCHIVE_SCHEMA = "foundry-platform-external-docker-volume-archive/v1";
export const DEFAULT_EXTERNAL_VOLUME_ARCHIVE_IMAGE = "postgis/postgis:18-3.6-alpine@sha256:4f8df0958dd321f520f917be5d0b338802928e4e1ebc4720f774168f4bbc2836";

const VOLUME_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,254}$/u;

function stringArg(args, name) {
  const index = args.indexOf(name);
  if (index < 0) return undefined;
  const value = args[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`${name} requires a value`);
  return value;
}

export function parseExternalDockerVolumeArchiveArgs(args, environment = process.env) {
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
  for (const flag of flags) if (!known.has(flag)) throw new Error(`unknown argument: ${flag}`);
  const options = {
    apply: args.includes("--apply"),
    generateKey: args.includes("--generate-key"),
    help: args.includes("--help") || args.includes("-h"),
    volume: stringArg(args, "--volume"),
    outputDir: stringArg(args, "--output-dir"),
    keyFile: stringArg(args, "--key-file"),
    image: stringArg(args, "--image") ?? DEFAULT_EXTERNAL_VOLUME_ARCHIVE_IMAGE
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
  if (options.apply && !options.keyFile && !environment.PLATFORM_BACKUP_ENCRYPTION_KEY) {
    throw new Error("apply mode requires --key-file or PLATFORM_BACKUP_ENCRYPTION_KEY");
  }
  return options;
}

export function assertExternalVolumeArchiveCandidate(volume) {
  const candidate = assertExternalRetirementCandidate(volume);
  const classification = classifyExternalRetirementCandidate(candidate);
  if (!classification.requiredEvidenceModes.includes("verified_archive")) {
    throw new Error(`volume '${candidate.name}' does not allow verified-archive retirement evidence`);
  }
  return { ...candidate, ...classification };
}

export function externalVolumeArchiveRunName(volume, checkedAt = new Date().toISOString()) {
  const timestamp = new Date(checkedAt).toISOString().replace(/[:.]/gu, "-");
  return `${timestamp}-${volume.replace(/[^A-Za-z0-9_.-]/gu, "-")}`;
}

export function resolvedExternalVolumeArchivePath(outputDir, runName) {
  return resolve(outputDir, runName, "volume.tar.gz.enc");
}

export function externalVolumeArchiveSourceArgs(volume, image) {
  return [
    "run", "--rm", "--network", "none",
    "--mount", `type=volume,src=${volume},dst=/source,readonly`,
    "--entrypoint", "tar", image, "-czf", "-", "-C", "/source", "."
  ];
}

export function externalVolumeArchiveRestoreArgs(volume, image) {
  return [
    "run", "--rm", "-i", "--network", "none",
    "--mount", `type=volume,src=${volume},dst=/restore`,
    "--entrypoint", "tar", image, "-xzf", "-", "-C", "/restore"
  ];
}

export function buildExternalDockerVolumeArchiveManifest({
  checkedAt,
  source,
  image,
  imageDigest,
  archivePath,
  encryptedBytes,
  encryptedSha256,
  plaintextBytes,
  plaintextSha256,
  restoredBytes,
  restoredSha256,
  restoreDrillVolume
}) {
  if (restoredBytes !== plaintextBytes || restoredSha256 !== plaintextSha256) {
    throw new Error("restored archive stream does not match the source archive stream");
  }
  return {
    schema: EXTERNAL_DOCKER_VOLUME_ARCHIVE_SCHEMA,
    checkedAt: new Date(checkedAt).toISOString(),
    source: {
      volume: source.name,
      bytes: source.bytes,
      createdAt: source.createdAt,
      driver: source.driver,
      composeProject: source.composeProject,
      composeVolume: source.composeVolume,
      ownership: source.ownership,
      active: false,
      declaredByCompose: false,
      mountedReadOnly: true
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
    runtime: { image, imageDigest, network: "none" },
    verification: {
      status: "restorable",
      archiveAuthentication: "passed",
      extraction: "passed",
      sourceStreamBytes: plaintextBytes,
      sourceStreamSha256: plaintextSha256,
      restoredStreamBytes: restoredBytes,
      restoredStreamSha256: restoredSha256,
      temporaryRestoreVolume: restoreDrillVolume,
      temporaryRestoreVolumeRemoved: true
    }
  };
}
