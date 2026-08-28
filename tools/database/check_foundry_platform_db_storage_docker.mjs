const GIB = 1024 * 1024 * 1024;

export const defaultDockerStorageThresholds = {
  warningExternalDanglingBytes: 100 * GIB,
  criticalExternalDanglingBytes: 750 * GIB,
  warningExternalToAvailableRatio: 0.5,
  criticalExternalToAvailableRatio: 1.5,
  warningFoundryDanglingBytes: 5 * GIB,
  criticalFoundryDanglingBytes: 100 * GIB,
  warningReclaimableBuildCacheBytes: 50 * GIB,
  criticalReclaimableBuildCacheBytes: 200 * GIB,
  warningReclaimableBuildCacheToAvailableRatio: 0.15,
  criticalReclaimableBuildCacheToAvailableRatio: 0.5,
  warningReclaimableImageBytes: 50 * GIB,
  criticalReclaimableImageBytes: 200 * GIB,
  largestVolumeLimit: 20,
  maximumVolumeRecords: 2000
};

function finiteNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

export function parseDockerByteSize(value) {
  if (typeof value === "number") return finiteNumber(value);
  const match = String(value ?? "").trim().match(/^([0-9]+(?:\.[0-9]+)?)\s*([kmgtpe]?i?b)?/iu);
  if (!match) return 0;
  const amount = Number(match[1]);
  const unit = (match[2] ?? "B").toUpperCase();
  const decimalUnits = { B: 1, KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12, PB: 1e15, EB: 1e18 };
  const binaryUnits = { KIB: 2 ** 10, MIB: 2 ** 20, GIB: 2 ** 30, TIB: 2 ** 40, PIB: 2 ** 50 };
  return Math.round(amount * (binaryUnits[unit] ?? decimalUnits[unit] ?? 1));
}

function parseJsonLines(output, maximumRecords) {
  const rows = [];
  let parseErrors = 0;
  let truncated = false;
  for (const line of String(output ?? "").split(/\r?\n/u)) {
    if (!line.trim()) continue;
    if (rows.length >= maximumRecords) {
      truncated = true;
      break;
    }
    try {
      rows.push(JSON.parse(line));
    } catch {
      parseErrors += 1;
    }
  }
  return { rows, parseErrors, truncated };
}

function parseLabels(value) {
  const labels = {};
  for (const item of String(value ?? "").split(",")) {
    const separator = item.indexOf("=");
    if (separator < 0) continue;
    labels[item.slice(0, separator).trim()] = item.slice(separator + 1).trim();
  }
  return labels;
}

function normalizeSummaryRows(rows) {
  const result = {};
  for (const row of rows) {
    const type = String(row?.Type ?? "").toLowerCase();
    const key = type.includes("local volume") ? "volumes"
      : type.includes("build cache") ? "buildCache"
        : type.includes("image") ? "images"
          : type.includes("container") ? "containers"
            : undefined;
    if (!key) continue;
    result[key] = {
      totalCount: finiteNumber(row.TotalCount),
      activeCount: finiteNumber(row.Active),
      totalBytes: parseDockerByteSize(row.Size),
      reclaimableBytes: parseDockerByteSize(row.Reclaimable)
    };
  }
  return result;
}

function knownTestPurpose(name, labels) {
  const purpose = labels["foundry.platform.purpose"];
  if (purpose === "restore-verification" && name.startsWith("foundry-postgres-restore-verify-")) {
    return purpose;
  }
  if (purpose === "pitr-local-s3-integration" && name.startsWith("foundry-pitr-int-")) {
    return purpose;
  }
  if (purpose === "pitr-recovery-drill" && name.startsWith("foundry-pitr-recovery-")) {
    return purpose;
  }
  return undefined;
}

function classifyVolume(row, labels) {
  const name = String(row?.Name ?? "");
  const links = finiteNumber(row?.Links);
  const bytes = parseDockerByteSize(row?.Size);
  const purpose = knownTestPurpose(name, labels);
  const foundryProject = labels["com.docker.compose.project"] === "foundry_platform"
    || name.startsWith("foundry_platform_");
  const ownership = purpose ? "known_test_resource" : foundryProject ? "foundry_project" : "external_or_unknown";
  return {
    name,
    bytes,
    links,
    active: links > 0,
    ownership,
    purpose,
    manualReviewRequired: links === 0,
    autoRemovalAllowed: false
  };
}

function aggregateVolumes(volumes) {
  const sum = (rows) => rows.reduce((total, row) => total + row.bytes, 0);
  const active = volumes.filter((volume) => volume.active);
  const dangling = volumes.filter((volume) => !volume.active);
  const foundry = volumes.filter((volume) => volume.ownership === "foundry_project");
  const externalDangling = dangling.filter((volume) => volume.ownership === "external_or_unknown");
  const knownTestDangling = dangling.filter((volume) => volume.ownership === "known_test_resource");
  const foundryDangling = dangling.filter((volume) => volume.ownership === "foundry_project");
  return {
    activeCount: active.length,
    activeBytes: sum(active),
    danglingCount: dangling.length,
    danglingBytes: sum(dangling),
    foundryCount: foundry.length,
    foundryActiveCount: foundry.filter((volume) => volume.active).length,
    foundryDanglingCount: foundryDangling.length,
    foundryDanglingBytes: sum(foundryDangling),
    externalDanglingCount: externalDangling.length,
    externalDanglingBytes: sum(externalDangling),
    knownTestDanglingCount: knownTestDangling.length,
    knownTestDanglingBytes: sum(knownTestDangling)
  };
}

function storageStatus(aggregate, categories, backingAvailableBytes, thresholds) {
  const reasons = [];
  const externalRatio = backingAvailableBytes > 0
    ? aggregate.externalDanglingBytes / backingAvailableBytes
    : null;
  if (aggregate.externalDanglingBytes >= thresholds.criticalExternalDanglingBytes
    || (externalRatio !== null && externalRatio >= thresholds.criticalExternalToAvailableRatio)) {
    reasons.push("critical_external_dangling_volume_pressure");
  } else if (aggregate.externalDanglingBytes >= thresholds.warningExternalDanglingBytes
    || (externalRatio !== null && externalRatio >= thresholds.warningExternalToAvailableRatio)) {
    reasons.push("external_dangling_volume_pressure");
  }
  if (aggregate.foundryDanglingBytes >= thresholds.criticalFoundryDanglingBytes) {
    reasons.push("critical_foundry_project_dangling_volume_review_required");
  } else if (aggregate.foundryDanglingBytes >= thresholds.warningFoundryDanglingBytes) {
    reasons.push("foundry_project_dangling_volume_review_required");
  }
  const reclaimableBuildCacheBytes = categories.buildCache?.reclaimableBytes ?? 0;
  const reclaimableBuildCacheRatio = backingAvailableBytes > 0
    ? reclaimableBuildCacheBytes / backingAvailableBytes
    : null;
  if (reclaimableBuildCacheBytes >= thresholds.criticalReclaimableBuildCacheBytes
    || (reclaimableBuildCacheRatio !== null
      && reclaimableBuildCacheRatio >= thresholds.criticalReclaimableBuildCacheToAvailableRatio)) {
    reasons.push("critical_reclaimable_build_cache_pressure");
  } else if (reclaimableBuildCacheBytes >= thresholds.warningReclaimableBuildCacheBytes
    || (reclaimableBuildCacheRatio !== null
      && reclaimableBuildCacheRatio >= thresholds.warningReclaimableBuildCacheToAvailableRatio)) {
    reasons.push("reclaimable_build_cache_pressure");
  }
  const reclaimableImageBytes = categories.images?.reclaimableBytes ?? 0;
  if (reclaimableImageBytes >= thresholds.criticalReclaimableImageBytes) {
    reasons.push("critical_reclaimable_image_pressure");
  } else if (reclaimableImageBytes >= thresholds.warningReclaimableImageBytes) {
    reasons.push("reclaimable_image_pressure");
  }
  return {
    status: reasons.some((reason) => reason.startsWith("critical_")) ? "critical" : reasons.length ? "attention" : "ok",
    reasons,
    externalDanglingToBackingAvailableRatio: externalRatio,
    reclaimableBuildCacheToBackingAvailableRatio: reclaimableBuildCacheRatio
  };
}

export function summarizeDockerStorageEvidence({ summaryOutput, detailOutput, volumeOutput }, options = {}) {
  const thresholds = { ...defaultDockerStorageThresholds, ...(options.thresholds ?? {}) };
  const summaryRows = parseJsonLines(summaryOutput, 20);
  const volumeRows = parseJsonLines(volumeOutput, thresholds.maximumVolumeRecords);
  let detail;
  try {
    detail = JSON.parse(String(detailOutput ?? ""));
  } catch {
    detail = undefined;
  }
  if (!detail || summaryRows.parseErrors || !summaryRows.rows.length) {
    return { status: "unavailable", available: false, reason: "docker_storage_evidence_unparseable" };
  }
  const labelsByName = new Map(volumeRows.rows.map((row) => [String(row.Name ?? ""), parseLabels(row.Labels)]));
  const sourceVolumes = Array.isArray(detail.Volumes) ? detail.Volumes.slice(0, thresholds.maximumVolumeRecords) : [];
  const volumes = sourceVolumes.map((row) => classifyVolume(row, labelsByName.get(String(row.Name ?? "")) ?? {}));
  const aggregate = aggregateVolumes(volumes);
  const categories = normalizeSummaryRows(summaryRows.rows);
  const evaluated = storageStatus(aggregate, categories, finiteNumber(options.backingAvailableBytes), thresholds);
  const limit = Math.max(1, Math.min(finiteNumber(thresholds.largestVolumeLimit, 20), 100));
  return {
    status: evaluated.status,
    available: true,
    reasons: evaluated.reasons,
    thresholds,
    ...aggregate,
    externalDanglingToBackingAvailableRatio: evaluated.externalDanglingToBackingAvailableRatio,
    reclaimableBuildCacheToBackingAvailableRatio: evaluated.reclaimableBuildCacheToBackingAvailableRatio,
    imageBytes: categories.images?.totalBytes ?? 0,
    reclaimableImageBytes: categories.images?.reclaimableBytes ?? 0,
    volumeBytes: categories.volumes?.totalBytes ?? aggregate.activeBytes + aggregate.danglingBytes,
    reclaimableVolumeBytes: categories.volumes?.reclaimableBytes ?? aggregate.danglingBytes,
    buildCacheBytes: categories.buildCache?.totalBytes ?? 0,
    reclaimableBuildCacheBytes: categories.buildCache?.reclaimableBytes ?? 0,
    largestDanglingVolumes: volumes.filter((volume) => !volume.active)
      .sort((left, right) => right.bytes - left.bytes || left.name.localeCompare(right.name))
      .slice(0, limit),
    foundryVolumes: volumes.filter((volume) => volume.ownership === "foundry_project")
      .sort((left, right) => right.bytes - left.bytes || left.name.localeCompare(right.name)),
    evidence: {
      summaryRows: summaryRows.rows.length,
      volumeLabelRows: volumeRows.rows.length,
      volumeLabelParseErrors: volumeRows.parseErrors,
      sourceVolumeRecords: Array.isArray(detail.Volumes) ? detail.Volumes.length : 0,
      recordsTruncated: sourceVolumes.length < (detail.Volumes?.length ?? 0) || volumeRows.truncated
    }
  };
}

export async function readDockerStorageInventory(options = {}) {
  const runCommand = options.runCommand;
  if (typeof runCommand !== "function") {
    return { status: "unavailable", available: false, reason: "docker_command_runner_unavailable" };
  }
  const commandOptions = { timeoutMs: 10_000, maxOutputBytes: 2 * 1024 * 1024 };
  const [summary, detail, volumes] = await Promise.all([
    runCommand("docker", ["system", "df", "--format", "{{json .}}"], commandOptions),
    runCommand("docker", ["system", "df", "-v", "--format", "{{json .}}"], commandOptions),
    runCommand("docker", ["volume", "ls", "--format", "{{json .}}"], commandOptions)
  ]);
  if ([summary, detail, volumes].some((result) => result.exitCode !== 0 || result.overflow)) {
    return { status: "unavailable", available: false, reason: "docker_storage_command_failed_or_overflowed" };
  }
  return summarizeDockerStorageEvidence({
    summaryOutput: summary.stdout,
    detailOutput: detail.stdout,
    volumeOutput: volumes.stdout
  }, options);
}
