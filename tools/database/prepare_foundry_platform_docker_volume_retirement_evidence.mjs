import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { pathToFileURL } from "node:url";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import {
  buildDockerVolumeRetirementEvidence,
  verifyDockerVolumeRetirementEvidence,
  verifyDockerVolumeRetirementPlanIntegrity
} from "./execute_foundry_platform_docker_volume_retirement_contract.mjs";
import { verifyDockerVolumeRetirementRecoveryArtifacts } from "./execute_foundry_platform_docker_volume_retirement.mjs";
import {
  rebuildArtifactReference,
  resolveExternalRebuildRoot,
  resolveRegularRebuildArtifact
} from "./platform_external_rebuild_artifact_contract.mjs";
import { verifyNominatimRebuildBinding } from "./platform_nominatim_rebuild_binding.mjs";

const VOLUME_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,254}$/u;
const IMMUTABLE_IMAGE_DIGEST = /^[^\s@]+@sha256:[a-f0-9]{64}$/u;

function nextValue(args, index, name) {
  const value = args[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`${name} requires a value`);
  return value;
}

export function parseDockerVolumeRetirementEvidenceArgs(args) {
  const options = { writeArtifact: true };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--plan") {
      options.planPath = nextValue(args, index, arg);
      index += 1;
    } else if (arg === "--volume") {
      options.volume = nextValue(args, index, arg);
      index += 1;
    } else if (arg === "--archive-manifest") {
      options.archiveManifestPath = nextValue(args, index, arg);
      index += 1;
    } else if (arg === "--rebuild-source") {
      options.rebuildSourcePath = nextValue(args, index, arg);
      index += 1;
    } else if (arg === "--rebuild-root") {
      options.rebuildRoot = nextValue(args, index, arg);
      index += 1;
    } else if (arg === "--rebuild-runbook") {
      options.rebuildRunbookPath = nextValue(args, index, arg);
      index += 1;
    } else if (arg === "--rebuild-compose") {
      options.rebuildComposePath = nextValue(args, index, arg);
      index += 1;
    } else if (arg === "--rebuild-service") {
      options.rebuildService = nextValue(args, index, arg);
      index += 1;
    } else if (arg === "--rebuild-image-digest") {
      options.rebuildImageDigest = nextValue(args, index, arg);
      index += 1;
    } else if (arg === "--rebuild-owner") {
      options.rebuildOwner = nextValue(args, index, arg);
      index += 1;
    } else if (arg === "--approved-by") {
      options.approvedBy = nextValue(args, index, arg);
      index += 1;
    } else if (arg === "--approved-at") {
      options.approvedAt = nextValue(args, index, arg);
      index += 1;
    } else if (arg === "--reason") {
      options.reason = nextValue(args, index, arg);
      index += 1;
    } else if (arg === "--expect-plan-sha256") {
      options.expectedPlanSha256 = nextValue(args, index, arg).toLowerCase();
      index += 1;
    } else if (arg === "--output-dir") {
      options.outputDir = nextValue(args, index, arg);
      index += 1;
    } else if (arg === "--no-write") {
      options.writeArtifact = false;
    } else if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  if (options.help) return options;
  const required = new Map([
    ["planPath", "--plan"],
    ["volume", "--volume"],
    ["approvedBy", "--approved-by"],
    ["reason", "--reason"],
    ["expectedPlanSha256", "--expect-plan-sha256"]
  ]);
  for (const [key, flag] of required) {
    if (!options[key]) throw new Error(`${flag} is required`);
  }
  if (!VOLUME_NAME.test(options.volume)) throw new Error("--volume contains unsupported characters");
  if (!/^[a-f0-9]{64}$/u.test(options.expectedPlanSha256)) {
    throw new Error("--expect-plan-sha256 must be a SHA-256 digest");
  }
  const rebuildKeys = [
    "rebuildRoot", "rebuildSourcePath", "rebuildRunbookPath", "rebuildComposePath",
    "rebuildService", "rebuildImageDigest", "rebuildOwner"
  ];
  const rebuildValues = rebuildKeys.filter((key) => Boolean(options[key]));
  if (options.archiveManifestPath && rebuildValues.length) {
    throw new Error("choose exactly one recovery mode: --archive-manifest or the complete rebuild bundle");
  }
  if (!options.archiveManifestPath && rebuildValues.length !== rebuildKeys.length) {
    throw new Error("rebuild evidence requires --rebuild-root, --rebuild-source, --rebuild-runbook, --rebuild-compose, --rebuild-service, --rebuild-image-digest, and --rebuild-owner");
  }
  if (!options.archiveManifestPath && rebuildValues.length === 0) {
    throw new Error("--archive-manifest or a complete rebuild bundle is required");
  }
  if (options.rebuildImageDigest && !IMMUTABLE_IMAGE_DIGEST.test(options.rebuildImageDigest)) {
    throw new Error("--rebuild-image-digest must be an immutable image@sha256 digest");
  }
  return options;
}

function insideRoot(root, path) {
  const rel = relative(root, path);
  return rel && !rel.startsWith("..") && resolve(root, rel) === path;
}

async function regularArtifact(root, inputPath, label) {
  const path = resolve(root, inputPath);
  if (!insideRoot(root, path)) throw new Error(`${label} must resolve below the repository root`);
  const metadata = await lstat(path);
  if (metadata.isSymbolicLink() || !metadata.isFile()) {
    throw new Error(`${label} must be a regular non-symbolic-link file`);
  }
  return { path, metadata };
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

function artifactReference(root, path) {
  return relative(root, path).replaceAll("\\", "/");
}

export function archiveRecoveryFromManifest(root, manifestPath, manifest, archivePath, archiveMetadata, hashes) {
  return {
    mode: "verified_archive",
    archiveArtifact: artifactReference(root, archivePath),
    archiveSha256: hashes.archiveSha256,
    archiveSizeBytes: archiveMetadata.size,
    restoreVerifiedAt: manifest.checkedAt,
    restoredStreamSha256: manifest.verification?.restoredStreamSha256 ?? manifest.archive?.plaintextSha256,
    restoreManifestArtifact: artifactReference(root, manifestPath),
    restoreManifestSha256: hashes.manifestSha256
  };
}

export function rebuildRecoveryFromArtifacts(rebuildRoot, sourceArtifact, runbookArtifact, options) {
  return {
    mode: "verified_rebuild_contract",
    rebuildRoot,
    sourceArtifact: rebuildArtifactReference(rebuildRoot, sourceArtifact.path),
    sourceArtifactBytes: sourceArtifact.metadata.size,
    sourceArtifactSha256: options.sourceSha256,
    expectedSourceSha256: options.sourceSha256,
    runbookArtifact: rebuildArtifactReference(rebuildRoot, runbookArtifact.path),
    runbookArtifactBytes: runbookArtifact.metadata.size,
    runbookSha256: options.runbookSha256,
    composeArtifact: rebuildArtifactReference(rebuildRoot, options.composeArtifact.path),
    composeArtifactBytes: options.composeArtifact.metadata.size,
    composeArtifactSha256: options.composeSha256,
    composeService: options.composeService,
    composeBinding: options.composeBinding,
    rebuildImageDigest: options.rebuildImageDigest,
    owner: options.owner,
    lastVerifiedAt: options.verifiedAt
  };
}

async function atomicWriteJson(path, value) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.tmp-${process.pid}`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { flag: "wx", mode: 0o600 });
  await rename(temporary, path);
}

export async function prepareDockerVolumeRetirementEvidence(options, dependencies = {}) {
  const root = resolve(dependencies.root ?? resolveRepoRoot(process.cwd()));
  const now = dependencies.now?.() ?? new Date();
  const planArtifact = await regularArtifact(root, options.planPath, "retirement plan");
  const plan = verifyDockerVolumeRetirementPlanIntegrity(
    JSON.parse(await readFile(planArtifact.path, "utf8")),
    { expectedPlanSha256: options.expectedPlanSha256, now }
  );
  const candidate = plan.selection.candidates.find((item) => item.name === options.volume);
  if (!candidate) throw new Error(`volume '${options.volume}' is not present in the retirement plan`);

  const issuedAt = new Date(now).toISOString();
  let recovery;
  let primaryArtifactPath;
  if (options.archiveManifestPath) {
    const manifestArtifact = await regularArtifact(root, options.archiveManifestPath, "archive manifest");
    const manifest = JSON.parse(await readFile(manifestArtifact.path, "utf8"));
    if (!manifest.archive?.fileName || basename(manifest.archive.fileName) !== manifest.archive.fileName) {
      throw new Error("archive manifest fileName must be a basename");
    }
    const archiveArtifact = await regularArtifact(
      root,
      join(dirname(artifactReference(root, manifestArtifact.path)), manifest.archive.fileName),
      "encrypted volume archive"
    );
    recovery = archiveRecoveryFromManifest(
      root,
      manifestArtifact.path,
      manifest,
      archiveArtifact.path,
      archiveArtifact.metadata,
      {
        archiveSha256: await sha256File(archiveArtifact.path),
        manifestSha256: await sha256File(manifestArtifact.path)
      }
    );
    primaryArtifactPath = manifestArtifact.path;
  } else {
    if (candidate.contentClass !== "nominatim_flatnode_candidate") {
      throw new Error("rebuild evidence is allowed only for Nominatim flatnode retirement candidates");
    }
    const rebuildRoot = await resolveExternalRebuildRoot(root, options.rebuildRoot);
    const sourceArtifact = await resolveRegularRebuildArtifact(rebuildRoot, options.rebuildSourcePath, "rebuild source artifact");
    const runbookArtifact = await resolveRegularRebuildArtifact(rebuildRoot, options.rebuildRunbookPath, "rebuild runbook artifact");
    const composeArtifact = await resolveRegularRebuildArtifact(rebuildRoot, options.rebuildComposePath, "rebuild compose artifact");
    const composeBinding = await verifyNominatimRebuildBinding({
      candidate,
      composePath: composeArtifact.path,
      serviceName: options.rebuildService,
      sourcePath: sourceArtifact.path,
      imageDigest: options.rebuildImageDigest
    });
    recovery = rebuildRecoveryFromArtifacts(rebuildRoot, sourceArtifact, runbookArtifact, {
      sourceSha256: await sha256File(sourceArtifact.path),
      runbookSha256: await sha256File(runbookArtifact.path),
      composeArtifact,
      composeSha256: await sha256File(composeArtifact.path),
      composeService: options.rebuildService,
      composeBinding,
      rebuildImageDigest: options.rebuildImageDigest,
      owner: options.rebuildOwner,
      verifiedAt: issuedAt
    });
    primaryArtifactPath = sourceArtifact.path;
  }
  const evidence = buildDockerVolumeRetirementEvidence(plan, options.volume, recovery, {
    approvedBy: options.approvedBy,
    approvedAt: options.approvedAt ?? issuedAt,
    reason: options.reason
  }, { issuedAt });
  verifyDockerVolumeRetirementEvidence(plan, evidence, { now });
  await verifyDockerVolumeRetirementRecoveryArtifacts(
    root,
    plan,
    [{ path: primaryArtifactPath, evidence }],
    dependencies
  );

  const outputDir = resolve(root, options.outputDir ?? "artifacts/db-volume-retirement-evidence");
  if (!insideRoot(root, outputDir)) throw new Error("output directory must resolve below the repository root");
  const outputPath = join(outputDir, `${options.volume}-${plan.planSha256.slice(0, 12)}-evidence.json`);
  if (options.writeArtifact) await atomicWriteJson(outputPath, evidence);
  return {
    kind: "foundry_docker_volume_retirement_evidence",
    status: options.writeArtifact ? "written" : "validated",
    volume: options.volume,
    planSha256: plan.planSha256,
    evidenceSha256: evidence.evidenceSha256,
    outputPath: options.writeArtifact ? outputPath : undefined,
    evidence
  };
}

function printHelp() {
  console.log([
    "Prepare verified Docker volume retirement evidence",
    "",
    "Usage:",
    "  npm run db:storage:volumes:retirement-evidence -- --plan PATH --expect-plan-sha256 SHA256",
    "    --volume EXACT_NAME --archive-manifest PATH --approved-by OWNER --reason TEXT [--approved-at ISO]",
    "  npm run db:storage:volumes:retirement-evidence -- --plan PATH --expect-plan-sha256 SHA256",
    "    --volume EXACT_NAME --rebuild-root ABSOLUTE_EXTERNAL_OWNER_ROOT",
    "    --rebuild-source PATH_BELOW_ROOT --rebuild-runbook PATH_BELOW_ROOT",
    "    --rebuild-compose PATH_BELOW_ROOT --rebuild-service EXACT_SERVICE",
    "    --rebuild-image-digest IMAGE@sha256:SHA256 --rebuild-owner OWNER",
    "    --approved-by OWNER --reason TEXT [--approved-at ISO]",
    "",
    "Behavior:",
    "  Reads a fresh v2 retirement plan. Archive recovery remains inside this repository.",
    "  Rebuild recovery requires a narrow external owner root that is disjoint from this repository;",
    "  source, runbook, and Compose paths are stored relative to that exact canonical root.",
    "  Archive mode rehashes the encrypted archive and restore manifest. Nominatim rebuild mode rehashes",
    "  the actual source, runbook, and Compose definition; it proves that the exact service mounts the",
    "  planned flatnode volume and PBF, then verifies the immutable rebuild image is locally present.",
    "  It then writes plan-bound, volume-bound v4 evidence. It never mounts or removes a Docker volume.",
    "  Operator attestation records an explicit local approval; final retirement still requires the exact",
    "  plan hash, evidence file, and --confirm-volume for every target.",
    "",
    "Options:",
    "  --no-write          Validate and print evidence without writing an artifact.",
    "  --output-dir PATH   Evidence directory below the repository root."
  ].join("\n"));
}

async function main() {
  const options = parseDockerVolumeRetirementEvidenceArgs(process.argv.slice(2));
  if (options.help) return printHelp();
  console.log(JSON.stringify(await prepareDockerVolumeRetirementEvidence(options), null, 2));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
