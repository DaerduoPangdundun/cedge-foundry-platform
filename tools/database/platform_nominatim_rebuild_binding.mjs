import { readFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";

import { parse } from "yaml";

function comparable(path) {
  const resolved = resolve(path);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function imageRepository(reference) {
  const withoutDigest = String(reference ?? "").split("@")[0];
  const slash = withoutDigest.lastIndexOf("/");
  const colon = withoutDigest.lastIndexOf(":");
  return colon > slash ? withoutDigest.slice(0, colon) : withoutDigest;
}

function environmentValue(environment, name) {
  if (Array.isArray(environment)) {
    const entry = environment.find((item) => String(item).startsWith(`${name}=`));
    return entry ? String(entry).slice(name.length + 1) : undefined;
  }
  return environment && typeof environment === "object" ? environment[name] : undefined;
}

function volumeMount(entry) {
  if (entry && typeof entry === "object") {
    return { source: entry.source, target: entry.target, type: entry.type };
  }
  const match = /^(.*):(\/[^:]+)(?::[^:]+)?$/u.exec(String(entry ?? ""));
  return match ? { source: match[1], target: match[2] } : undefined;
}

export async function verifyNominatimRebuildBinding(options) {
  const body = await readFile(options.composePath, "utf8");
  const compose = parse(body);
  const service = compose?.services?.[options.serviceName];
  if (!service || typeof service !== "object") {
    throw new Error(`rebuild compose service '${options.serviceName}' does not exist`);
  }
  const composeProject = String(compose?.name ?? basename(dirname(options.composePath)));
  if (String(options.candidate.composeProject ?? "").toLowerCase() !== composeProject.toLowerCase()) {
    throw new Error("rebuild compose directory does not match the planned Compose project");
  }
  const mounts = (Array.isArray(service.volumes) ? service.volumes : []).map(volumeMount).filter(Boolean);
  const flatnode = mounts.find((mount) => mount.target === "/nominatim/flatnode");
  if (!flatnode || flatnode.source !== options.candidate.composeVolume) {
    throw new Error("rebuild compose service does not bind the planned flatnode volume at /nominatim/flatnode");
  }
  const pbfTarget = String(environmentValue(service.environment, "PBF_PATH") ?? "");
  if (!pbfTarget.startsWith("/nominatim/data/") || pbfTarget.endsWith("/")) {
    throw new Error("rebuild compose service lacks an exact PBF_PATH under /nominatim/data");
  }
  const pbfMount = mounts.find((mount) => mount.target === pbfTarget);
  if (!pbfMount || !pbfMount.source || pbfMount.type === "volume") {
    throw new Error("rebuild compose service does not bind the declared PBF_PATH to an owner file");
  }
  const composeSource = resolve(dirname(options.composePath), pbfMount.source);
  if (comparable(composeSource) !== comparable(options.sourcePath)) {
    throw new Error("rebuild source artifact does not match the PBF mounted by the planned Compose service");
  }
  if (imageRepository(service.image) !== imageRepository(options.imageDigest)) {
    throw new Error("rebuild image digest repository differs from the Compose service image repository");
  }
  return {
    serviceName: options.serviceName,
    composeProject: options.candidate.composeProject,
    composeVolume: options.candidate.composeVolume,
    sourceMount: pbfMount.source,
    pbfTarget,
    serviceImage: service.image,
    rebuildImageRepository: imageRepository(options.imageDigest)
  };
}
