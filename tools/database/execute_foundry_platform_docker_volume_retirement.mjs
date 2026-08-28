import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readFile, mkdir, rename, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";

import { runDockerVolumeAudit } from "./audit_foundry_platform_docker_volumes.mjs";
import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import { runBoundedCommand } from "./check_foundry_platform_db_storage_host.mjs";
import {
  assertCurrentFoundryVolumesProtected,
  assertExactVolumeConfirmations,
  parseDockerVolumeRetirementExecutionArgs,
  verifyExactDockerVolumeRetirementEvidence,
  verifyDockerVolumeRetirementPlanAgainstAudit,
  verifyDockerVolumeRetirementPlanIntegrity,
  verifyDockerVolumeRetirementTarget
} from "./execute_foundry_platform_docker_volume_retirement_contract.mjs";
import { dockerVolumeRetirementSha256 } from "./platform_docker_volume_retirement_contract.mjs";
import { DOCKER_VOLUME_ARCHIVE_SCHEMA } from "./platform_docker_volume_archive_contract.mjs";
import { EXTERNAL_DOCKER_VOLUME_ARCHIVE_SCHEMA } from "./platform_external_docker_volume_archive_contract.mjs";
import { externalVolumeArchiveSourceArgs } from "./platform_external_docker_volume_archive_contract.mjs";
import {
  resolveExternalRebuildRoot,
  resolveRegularRebuildArtifact
} from "./platform_external_rebuild_artifact_contract.mjs";
import { verifyNominatimRebuildBinding } from "./platform_nominatim_rebuild_binding.mjs";

const IMMUTABLE_IMAGE_DIGEST = /@sha256:[a-f0-9]{64}$/u;
const SOURCE_RECHECK_TIMEOUT_MS = 12 * 60 * 60 * 1000;

function printHelp() {
  console.log([
    "External Docker volume retirement executor",
    "",
    "Usage:",
    "  npm run db:storage:volumes:retire -- --plan PATH",
    "  npm run db:storage:volumes:retire -- --plan PATH --expect-plan-sha256 SHA256 --apply",
    "    --evidence PATH --confirm-volume EXACT_NAME [--evidence PATH --confirm-volume EXACT_NAME]",
    "",
    "Safety:",
    "  Dry-run is the default. Apply requires the exact plan hash, one verified recovery-evidence file,",
    "  and one exact confirmation for every candidate. No no-recovery bypass exists. The complete live inventory must match before",
    "  the first deletion. Archive, manifest, rebuild source, runbook, and Compose files are rehashed immediately before each target;",
    "  rebuild images must exist locally under the exact approved digest. Archived live sources are also streamed again",
    "  read-only with the immutable archive image and must match the restored archive hash. Each exact target and all",
    "  protected Foundry volumes are then re-audited before",
    "  deletion. Docker volume removal never uses force.",
    "",
    "This command is destructive only with --apply and all required acknowledgements."
  ].join("\n"));
}

function insideRoot(root, path) {
  const rel = relative(root, path);
  return rel && !rel.startsWith("..") && resolve(root, rel) === path;
}

async function readPlan(root, planPath) {
  const resolved = resolve(root, planPath);
  if (!insideRoot(root, resolved)) throw new Error("plan path must resolve below the repository root");
  return { path: resolved, plan: JSON.parse(await readFile(resolved, "utf8")) };
}

async function readEvidenceFiles(root, evidencePaths = []) {
  const results = [];
  for (const evidencePath of evidencePaths) {
    const resolved = resolve(root, evidencePath);
    if (!insideRoot(root, resolved)) throw new Error("evidence paths must resolve below the repository root");
    results.push({ path: resolved, evidence: JSON.parse(await readFile(resolved, "utf8")) });
  }
  return results;
}

async function verifiedRepositoryArtifactPath(root, artifactPath, label) {
  const resolved = resolve(root, artifactPath);
  if (!insideRoot(root, resolved)) throw new Error(`${label} must resolve below the repository root`);
  const metadata = await lstat(resolved);
  if (metadata.isSymbolicLink() || !metadata.isFile()) {
    throw new Error(`${label} must be a regular non-symbolic-link file`);
  }
  return { path: resolved, size: metadata.size };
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

export async function verifyDockerVolumeRetirementRecoveryArtifacts(root, plan, evidenceFiles, dependencies = {}) {
  const candidates = new Map(plan.selection.candidates.map((candidate) => [candidate.name, candidate]));
  const summaries = [];
  for (const item of evidenceFiles) {
    const recovery = item.evidence.recovery;
    const candidate = candidates.get(item.evidence.volume?.name);
    if (!candidate) throw new Error("recovery artifact evidence names an unplanned volume");
    if (recovery.mode === "verified_rebuild_contract") {
      const rebuildRoot = await resolveExternalRebuildRoot(root, recovery.rebuildRoot);
      const sourceArtifact = await resolveRegularRebuildArtifact(
        rebuildRoot, recovery.sourceArtifact, "rebuild source artifact", { requireRelative: true }
      );
      if (sourceArtifact.size !== recovery.sourceArtifactBytes
        || await sha256File(sourceArtifact.path) !== recovery.sourceArtifactSha256
        || recovery.expectedSourceSha256 !== recovery.sourceArtifactSha256) {
        throw new Error(`rebuild source artifact differs from verified evidence for '${candidate.name}'`);
      }
      const runbookArtifact = await resolveRegularRebuildArtifact(
        rebuildRoot, recovery.runbookArtifact, "rebuild runbook artifact", { requireRelative: true }
      );
      if (runbookArtifact.size !== recovery.runbookArtifactBytes
        || await sha256File(runbookArtifact.path) !== recovery.runbookSha256) {
        throw new Error(`rebuild runbook artifact differs from verified evidence for '${candidate.name}'`);
      }
      const composeArtifact = await resolveRegularRebuildArtifact(
        rebuildRoot, recovery.composeArtifact, "rebuild compose artifact", { requireRelative: true }
      );
      if (composeArtifact.size !== recovery.composeArtifactBytes
        || await sha256File(composeArtifact.path) !== recovery.composeArtifactSha256) {
        throw new Error(`rebuild Compose artifact differs from verified evidence for '${candidate.name}'`);
      }
      const composeBinding = await verifyNominatimRebuildBinding({
        candidate,
        composePath: composeArtifact.path,
        serviceName: recovery.composeService,
        sourcePath: sourceArtifact.path,
        imageDigest: recovery.rebuildImageDigest
      });
      if (JSON.stringify(composeBinding) !== JSON.stringify(recovery.composeBinding)) {
        throw new Error(`rebuild Compose binding differs from verified evidence for '${candidate.name}'`);
      }
      await (dependencies.inspectRebuildImageDigest ?? inspectImmutableDockerImageDigest)(recovery.rebuildImageDigest);
      summaries.push({
        volumeName: candidate.name,
        mode: recovery.mode,
        artifactVerification: "source_runbook_and_image_verified",
        rebuildRoot,
        sourceArtifact: recovery.sourceArtifact,
        sourceArtifactBytes: recovery.sourceArtifactBytes,
        sourceArtifactSha256: recovery.sourceArtifactSha256,
        runbookArtifact: recovery.runbookArtifact,
        runbookArtifactBytes: recovery.runbookArtifactBytes,
        runbookSha256: recovery.runbookSha256,
        composeArtifact: recovery.composeArtifact,
        composeArtifactBytes: recovery.composeArtifactBytes,
        composeArtifactSha256: recovery.composeArtifactSha256,
        composeService: recovery.composeService,
        composeBinding,
        rebuildImageDigest: recovery.rebuildImageDigest
      });
      continue;
    }
    const manifestArtifact = await verifiedRepositoryArtifactPath(root, recovery.restoreManifestArtifact, "archive restore manifest");
    const manifestSha256 = await sha256File(manifestArtifact.path);
    if (manifestSha256 !== recovery.restoreManifestSha256) {
      throw new Error(`archive restore manifest SHA-256 differs for '${candidate.name}'`);
    }
    const manifest = JSON.parse(await readFile(manifestArtifact.path, "utf8"));
    if (![DOCKER_VOLUME_ARCHIVE_SCHEMA, EXTERNAL_DOCKER_VOLUME_ARCHIVE_SCHEMA].includes(manifest.schema)
      || manifest.source?.volume !== candidate.name
      || manifest.source?.bytes !== candidate.bytes
      || manifest.source?.createdAt !== candidate.createdAt
      || manifest.source?.active !== false
      || manifest.source?.declaredByCompose !== false
      || manifest.source?.mountedReadOnly !== true
      || manifest.archive?.encryptedSha256 !== recovery.archiveSha256
      || manifest.archive?.encryptedBytes !== recovery.archiveSizeBytes
      || manifest.archive?.plaintextSha256 !== recovery.restoredStreamSha256
      || manifest.checkedAt !== recovery.restoreVerifiedAt
      || manifest.verification?.status !== "restorable"
      || manifest.verification?.archiveAuthentication !== "passed"
      || manifest.verification?.extraction !== "passed"
      || manifest.verification?.temporaryRestoreVolumeRemoved !== true) {
      throw new Error(`archive restore manifest is not exact or verified for '${candidate.name}'`);
    }
    if (!Number.isSafeInteger(manifest.archive?.plaintextBytes)
      || manifest.archive.plaintextBytes <= 0
      || !IMMUTABLE_IMAGE_DIGEST.test(String(manifest.runtime?.imageDigest ?? ""))) {
      throw new Error(`archive restore manifest lacks a bounded source stream or immutable runtime for '${candidate.name}'`);
    }
    const archiveArtifact = await verifiedRepositoryArtifactPath(root, recovery.archiveArtifact, "encrypted volume archive");
    if (basename(archiveArtifact.path) !== manifest.archive.fileName
      || archiveArtifact.size !== recovery.archiveSizeBytes
      || await sha256File(archiveArtifact.path) !== recovery.archiveSha256) {
      throw new Error(`encrypted archive file differs from verified manifest for '${candidate.name}'`);
    }
    summaries.push({
      volumeName: candidate.name,
      mode: recovery.mode,
      artifactVerification: "archive_and_restore_manifest_verified",
      archiveSha256: recovery.archiveSha256,
      restoreManifestSha256: recovery.restoreManifestSha256,
      sourceStreamBytes: manifest.archive.plaintextBytes,
      sourceStreamSha256: manifest.archive.plaintextSha256,
      archiveImageDigest: manifest.runtime.imageDigest
    });
  }
  return summaries.sort((left, right) => left.volumeName.localeCompare(right.volumeName));
}

export async function inspectImmutableDockerImageDigest(imageDigest, runCommand = runBoundedCommand) {
  if (!IMMUTABLE_IMAGE_DIGEST.test(String(imageDigest ?? ""))) {
    throw new Error("rebuild verification requires an immutable image digest");
  }
  const result = await runCommand("docker", [
    "image", "inspect", imageDigest, "--format", "{{json .RepoDigests}}"
  ], {
    timeoutMs: 30_000,
    maxOutputBytes: 256 * 1024
  });
  if (result.exitCode !== 0 || result.timedOut || result.overflow) {
    throw new Error(`immutable rebuild image is not locally inspectable: ${String(result.stderr || result.stdout || result.error || "unknown error").trim()}`);
  }
  let repoDigests;
  try {
    repoDigests = JSON.parse(String(result.stdout ?? "").trim());
  } catch {
    throw new Error("immutable rebuild image inspection returned invalid RepoDigests JSON");
  }
  if (!Array.isArray(repoDigests) || !repoDigests.includes(imageDigest)) {
    throw new Error("local rebuild image RepoDigests do not contain the exact approved digest");
  }
  return imageDigest;
}

async function atomicWriteJson(path, value) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.tmp-${process.pid}`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { flag: "wx", mode: 0o600 });
  await rename(temporary, path);
}

function journalValue(body) {
  return { ...body, journalSha256: dockerVolumeRetirementSha256(body) };
}

async function removeExactVolume(runCommand, name) {
  const result = await runCommand("docker", ["volume", "rm", name], {
    timeoutMs: 30_000,
    maxOutputBytes: 256 * 1024
  });
  if (result.exitCode !== 0 || result.timedOut || result.overflow) {
    throw new Error(`docker volume rm '${name}' failed: ${String(result.stderr || result.stdout || result.error || "unknown error").trim()}`);
  }
  return String(result.stdout ?? "").trim();
}

export function hashDockerVolumeArchiveStream(name, imageDigest, options = {}) {
  if (!IMMUTABLE_IMAGE_DIGEST.test(String(imageDigest ?? ""))) {
    throw new Error("source content recheck requires an immutable image digest");
  }
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn("docker", externalVolumeArchiveSourceArgs(name, imageDigest), {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true
    });
    const hash = createHash("sha256");
    let bytes = 0;
    let stderr = "";
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) rejectPromise(error);
      else resolvePromise(value);
    };
    const timer = setTimeout(() => {
      child.kill();
      finish(new Error(`source content recheck timed out for '${name}'`));
    }, options.timeoutMs ?? SOURCE_RECHECK_TIMEOUT_MS);
    timer.unref?.();
    child.stdout.on("data", (chunk) => {
      bytes += chunk.length;
      hash.update(chunk);
    });
    child.stderr.on("data", (chunk) => {
      if (Buffer.byteLength(stderr, "utf8") < 256 * 1024) stderr += chunk.toString("utf8");
    });
    child.once("error", (error) => finish(error));
    child.once("close", (code, signal) => {
      if (code !== 0) {
        finish(new Error(`source content recheck failed for '${name}' (${code ?? signal}): ${stderr.trim()}`));
        return;
      }
      finish(undefined, { bytes, sha256: hash.digest("hex") });
    });
  });
}

function assertCurrentContentMatchesArchive(name, expected, actual) {
  if (actual?.bytes !== expected.sourceStreamBytes || actual?.sha256 !== expected.sourceStreamSha256) {
    throw new Error(`live volume '${name}' content differs from its verified archive; retirement refused`);
  }
}

export async function runDockerVolumeRetirementExecution(options, dependencies = {}) {
  const root = resolve(dependencies.root ?? resolveRepoRoot(process.cwd()));
  const { path: planPath, plan: rawPlan } = await readPlan(root, options.planPath);
  const now = dependencies.now?.() ?? new Date();
  const plan = verifyDockerVolumeRetirementPlanIntegrity(rawPlan, {
    expectedPlanSha256: options.expectedPlanSha256,
    now
  });
  const evidenceFiles = await readEvidenceFiles(root, options.evidencePaths ?? []);
  if (options.apply && evidenceFiles.length === 0) {
    throw new Error("apply requires one verified recovery-evidence file for every planned volume");
  }
  const evidence = evidenceFiles.length
    ? verifyExactDockerVolumeRetirementEvidence(
        plan,
        evidenceFiles.map((item) => item.evidence),
        { now }
      )
    : [];
  const recoveryArtifacts = evidenceFiles.length
    ? await verifyDockerVolumeRetirementRecoveryArtifacts(root, plan, evidenceFiles, dependencies)
    : [];
  const recoveryArtifactsByVolume = new Map(recoveryArtifacts.map((item) => [item.volumeName, item]));
  const evidenceFilesByVolume = new Map(evidenceFiles.map((item) => [item.evidence.volume?.name, item]));
  const runAudit = dependencies.runAudit ?? runDockerVolumeAudit;
  const initialAudit = await runAudit({ writeArtifacts: false }, { root });
  verifyDockerVolumeRetirementPlanAgainstAudit(plan, initialAudit);
  const base = {
    kind: "foundry_docker_volume_retirement_execution",
    checkedAt: new Date(now).toISOString(),
    mode: options.apply ? "apply" : "dry_run",
    planPath,
    planSha256: plan.planSha256,
    inventorySha256: initialAudit.summary.inventorySha256,
    selectionSha256: plan.selection.selectionSha256,
    candidateCount: plan.selection.volumeCount,
    plannedBytes: plan.selection.plannedBytes,
    recoveryEvidence: evidence,
    recoveryArtifacts,
    destructiveActionTaken: false
  };
  if (!options.apply) return {
    ...base,
    status: evidence.length ? "validated_with_recovery_evidence" : "recovery_evidence_required",
    deletionAuthorized: false
  };

  assertExactVolumeConfirmations(plan, options.confirmedVolumes);
  const outputDir = resolve(root, options.outputDir ?? "artifacts/db-volume-retirement-executions");
  if (!insideRoot(root, outputDir)) throw new Error("outputDir must resolve below the repository root");
  const timestamp = new Date(now).toISOString().replace(/[:.]/gu, "-");
  const journalPath = join(outputDir, `${timestamp}-${plan.planSha256.slice(0, 12)}-retirement-execution.json`);
  const operations = [];
  let body = { ...base, status: "started", destructiveActionTaken: false, operations };
  await atomicWriteJson(journalPath, journalValue(body));
  try {
    for (let index = 0; index < plan.selection.candidates.length; index += 1) {
      const candidate = plan.selection.candidates[index];
      const liveAudit = index === 0 ? initialAudit : await runAudit({ writeArtifacts: false }, { root });
      verifyDockerVolumeRetirementTarget(candidate, liveAudit);
      const evidenceFile = evidenceFilesByVolume.get(candidate.name);
      const recoveryArtifact = evidenceFile
        ? (await verifyDockerVolumeRetirementRecoveryArtifacts(root, plan, [evidenceFile], dependencies))[0]
        : recoveryArtifactsByVolume.get(candidate.name);
      if (evidenceFile) {
        const postArtifactAudit = await runAudit({ writeArtifacts: false }, { root });
        verifyDockerVolumeRetirementTarget(candidate, postArtifactAudit);
      }
      if (recoveryArtifact?.mode === "verified_archive") {
        const currentContent = await (dependencies.hashVolumeArchiveStream ?? hashDockerVolumeArchiveStream)(
          candidate.name,
          recoveryArtifact.archiveImageDigest
        );
        assertCurrentContentMatchesArchive(candidate.name, recoveryArtifact, currentContent);
        const postHashAudit = await runAudit({ writeArtifacts: false }, { root });
        verifyDockerVolumeRetirementTarget(candidate, postHashAudit);
      }
      const output = await removeExactVolume(dependencies.runCommand ?? runBoundedCommand, candidate.name);
      operations.push({ name: candidate.name, bytes: candidate.bytes, status: "removed", dockerOutput: output });
      body = { ...base, status: "in_progress", destructiveActionTaken: true, operations };
      await atomicWriteJson(journalPath, journalValue(body));
    }
    const finalAudit = await runAudit({ writeArtifacts: false }, { root });
    assertCurrentFoundryVolumesProtected(finalAudit);
    const remaining = new Set(finalAudit.volumes.map((volume) => volume.name));
    const notRemoved = plan.selection.candidates.filter((candidate) => remaining.has(candidate.name)).map((candidate) => candidate.name);
    if (notRemoved.length) throw new Error(`retired volumes remain after execution: ${notRemoved.join(", ")}`);
    body = {
      ...base,
      status: "completed",
      completedAt: new Date(dependencies.now?.() ?? new Date()).toISOString(),
      destructiveActionTaken: true,
      removedCount: operations.length,
      removedBytes: operations.reduce((sum, operation) => sum + operation.bytes, 0),
      finalInventorySha256: finalAudit.summary.inventorySha256,
      operations
    };
    const receipt = journalValue(body);
    await atomicWriteJson(journalPath, receipt);
    return { ...receipt, journalPath };
  } catch (error) {
    body = {
      ...base,
      status: "failed",
      failedAt: new Date(dependencies.now?.() ?? new Date()).toISOString(),
      destructiveActionTaken: operations.length > 0,
      operations,
      error: error instanceof Error ? error.message : String(error)
    };
    await atomicWriteJson(journalPath, journalValue(body)).catch(() => undefined);
    throw error;
  }
}

async function main() {
  const options = parseDockerVolumeRetirementExecutionArgs(process.argv.slice(2));
  if (options.help) return printHelp();
  console.log(JSON.stringify(await runDockerVolumeRetirementExecution(options), null, 2));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
