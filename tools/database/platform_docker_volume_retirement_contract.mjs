import { createHash } from "node:crypto";

export const DOCKER_VOLUME_RETIREMENT_PLAN_SCHEMA = "foundry-platform-docker-volume-retirement-plan/v2";

export const PROTECTED_FOUNDRY_VOLUME_NAMES = new Set([
  "foundry_platform_foundry_platform_postgres_data",
  "foundry_platform_map_postgis_data_v2",
  "foundry_platform_nominatim_data_v1"
]);

const VOLUME_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,254}$/u;
const SHA256 = /^[a-f0-9]{64}$/u;

function nextValue(args, index, name) {
  const value = args[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`${name} requires a value`);
  return value;
}

export function parseDockerVolumeRetirementPlanArgs(args) {
  const options = {
    volumes: [],
    outputDir: "artifacts/db-volume-retirement-plans",
    writeArtifacts: true,
    help: false
  };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--volume") {
      options.volumes.push(nextValue(args, index, arg));
      index += 1;
    } else if (arg === "--output-dir") {
      options.outputDir = nextValue(args, index, arg);
      index += 1;
    } else if (arg === "--expect-inventory-sha256") {
      options.expectedInventorySha256 = nextValue(args, index, arg).toLowerCase();
      index += 1;
    } else if (arg === "--no-write") {
      options.writeArtifacts = false;
    } else if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  if (options.help) return options;
  if (options.volumes.length === 0) throw new Error("at least one exact --volume is required");
  if (new Set(options.volumes).size !== options.volumes.length) throw new Error("duplicate --volume values are not allowed");
  for (const volume of options.volumes) {
    if (!VOLUME_NAME.test(volume)) throw new Error(`unsupported Docker volume name: ${volume}`);
  }
  if (options.expectedInventorySha256 && !SHA256.test(options.expectedInventorySha256)) {
    throw new Error("--expect-inventory-sha256 must be a lowercase or uppercase SHA-256 digest");
  }
  return options;
}

function protectedReason(volume) {
  if (PROTECTED_FOUNDRY_VOLUME_NAMES.has(volume.name)) return "protected_foundry_volume_name";
  if (volume.currentFoundryPostgresData) return "current_foundry_postgres_data";
  if (volume.active || Number(volume.referenceCount ?? 0) > 0) return "active_container_reference";
  if (volume.declaredByCompose) return "current_compose_declaration";
  if (volume.ownership === "foundry_project") return "foundry_project_owned";
  if (volume.ownership === "known_test_resource") return "known_test_resource";
  return undefined;
}

export function assertExternalRetirementCandidate(volume) {
  if (!volume) throw new Error("requested Docker volume was not found in the live audit");
  const reason = protectedReason(volume);
  if (reason) throw new Error(`volume '${volume.name}' is blocked: ${reason}`);
  if (!["external_compose_project", "external_or_unknown"].includes(volume.ownership)) {
    throw new Error(`volume '${volume.name}' has unsupported ownership '${volume.ownership ?? "unknown"}'`);
  }
  if (!Number.isFinite(volume.bytes) || volume.bytes <= 0) {
    throw new Error(`volume '${volume.name}' has no positive size evidence`);
  }
  return volume;
}

export function classifyExternalRetirementCandidate(volume) {
  const volumeName = String(volume.name ?? "").toLowerCase();
  const composeVolume = String(volume.composeVolume ?? "").toLowerCase();
  const composeProject = String(volume.composeProject ?? "").toLowerCase();
  const isFlatnode = /(?:^|[-_])flatnode$/u.test(volumeName)
    || /^(?:.*[-_])?flatnode$/u.test(composeVolume);
  if (composeProject === "nominatim" && isFlatnode) {
    return {
      contentClass: "nominatim_flatnode_candidate",
      disposition: "verified_recovery_evidence_required",
      requiredEvidenceModes: ["verified_archive", "verified_rebuild_contract"],
      requiredEvidence: "provide a verified archive or a current owner-approved OSM rebuild contract bound to this exact volume fingerprint"
    };
  }
  if (/postgres|postgis|pg[_-]?data/u.test(`${volumeName} ${composeVolume}`)
    || ["critical", "high", "medium"].includes(volume.dataRisk)) {
    return {
      contentClass: "database_or_state_volume",
      disposition: "verified_recovery_evidence_required",
      requiredEvidenceModes: ["verified_archive"],
      requiredEvidence: "provide a verified archive and restore proof bound to this exact volume fingerprint"
    };
  }
  return {
    contentClass: "unclassified_external_volume",
    disposition: "verified_recovery_evidence_required",
    requiredEvidenceModes: ["verified_archive"],
    requiredEvidence: "identify the owning workload and provide a verified archive and restore proof bound to this exact volume fingerprint"
  };
}

export function dockerVolumeRetirementSha256(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function dockerVolumeCandidateFingerprint(volume) {
  return {
    name: volume.name,
    bytes: volume.bytes,
    createdAt: volume.createdAt,
    driver: volume.driver,
    scope: volume.scope,
    composeProject: volume.composeProject,
    composeVolume: volume.composeVolume,
    ownership: volume.ownership,
    dataRisk: volume.dataRisk,
    active: volume.active,
    referenceCount: volume.referenceCount,
    declaredByCompose: volume.declaredByCompose,
    currentFoundryPostgresData: volume.currentFoundryPostgresData
  };
}

export function buildDockerVolumeRetirementPlan(report, requestedVolumes, options = {}) {
  if (report?.kind !== "foundry_docker_volume_ownership_audit") {
    throw new Error("live Docker volume audit has an unsupported kind");
  }
  const inventorySha256 = report?.summary?.inventorySha256;
  if (!SHA256.test(String(inventorySha256 ?? ""))) throw new Error("live audit inventory SHA-256 is missing or invalid");
  if (options.expectedInventorySha256 && options.expectedInventorySha256 !== inventorySha256) {
    throw new Error(`live Docker volume inventory changed: expected ${options.expectedInventorySha256}, received ${inventorySha256}`);
  }
  const byName = new Map((report.volumes ?? []).map((volume) => [volume.name, volume]));
  const candidates = [...requestedVolumes].sort().map((name) => {
    const volume = assertExternalRetirementCandidate(byName.get(name));
    return {
      ...dockerVolumeCandidateFingerprint(volume),
      ...classifyExternalRetirementCandidate(volume),
      deletionAuthorized: false
    };
  });
  const selectionSha256 = dockerVolumeRetirementSha256(candidates.map(dockerVolumeCandidateFingerprint));
  const plannedBytes = candidates.reduce((total, candidate) => total + candidate.bytes, 0);
  const planWithoutHash = {
    schema: DOCKER_VOLUME_RETIREMENT_PLAN_SCHEMA,
    generatedAt: new Date(options.generatedAt ?? new Date()).toISOString(),
    status: "recovery_evidence_required",
    audit: {
      checkedAt: report.checkedAt,
      inventorySha256,
      sizeInventorySha256: report.summary.sizeInventorySha256,
      volumeCount: report.summary.volumeCount
    },
    selection: {
      exactNamesOnly: true,
      selectionSha256,
      volumeCount: candidates.length,
      plannedBytes,
      candidates
    },
    execution: {
      deletionSupportedByThisTool: true,
      deletionAuthorized: false,
      requiresRecoveryEvidence: true,
      permitsNoRecoveryAcknowledgement: false,
      requiresFreshAuditBeforeAnyFutureAction: true,
      requiresExactInventorySha256Match: true,
      requiresExactSelectionSha256Match: true,
      requiresPerVolumeOwnerDecision: true,
      protectedFoundryVolumes: [...PROTECTED_FOUNDRY_VOLUME_NAMES].sort()
    }
  };
  return { ...planWithoutHash, planSha256: dockerVolumeRetirementSha256(planWithoutHash) };
}
