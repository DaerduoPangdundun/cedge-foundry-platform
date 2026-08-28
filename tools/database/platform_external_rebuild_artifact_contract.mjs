import { lstat, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, parse, relative, resolve, sep } from "node:path";

function comparable(path) {
  return process.platform === "win32" ? path.toLowerCase() : path;
}

function samePath(left, right) {
  return comparable(resolve(left)) === comparable(resolve(right));
}

function insideOrEqual(root, path) {
  const rel = relative(root, path);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

async function assertNoSymbolicLinkComponents(root, path, label) {
  const rel = relative(root, path);
  let cursor = root;
  for (const part of rel.split(sep).filter(Boolean)) {
    cursor = resolve(cursor, part);
    const metadata = await lstat(cursor);
    if (metadata.isSymbolicLink()) {
      throw new Error(`${label} must not traverse symbolic links or junctions`);
    }
  }
}

export async function resolveExternalRebuildRoot(repositoryRoot, inputPath) {
  if (!isAbsolute(String(inputPath ?? ""))) {
    throw new Error("rebuild root must be an explicit absolute path");
  }
  const repo = resolve(repositoryRoot);
  const requested = resolve(inputPath);
  const metadata = await lstat(requested);
  if (!metadata.isDirectory() || metadata.isSymbolicLink()) {
    throw new Error("rebuild root must be a real non-symbolic-link directory");
  }
  const canonical = resolve(await realpath(requested));
  if (!samePath(requested, canonical)) {
    throw new Error("rebuild root must not resolve through a symbolic link or junction");
  }
  if (samePath(canonical, parse(canonical).root)
    || insideOrEqual(canonical, resolve(homedir()))) {
    throw new Error("rebuild root is too broad; choose the exact external owner project or data directory");
  }
  if (insideOrEqual(repo, canonical) || insideOrEqual(canonical, repo)) {
    throw new Error("rebuild root must be external to and disjoint from the Foundry repository");
  }
  return canonical;
}

export async function resolveRegularRebuildArtifact(rebuildRoot, inputPath, label, options = {}) {
  if (options.requireRelative && isAbsolute(String(inputPath ?? ""))) {
    throw new Error(`${label} reference must be relative to the rebuild root`);
  }
  const root = resolve(rebuildRoot);
  const path = resolve(root, inputPath);
  const rel = relative(root, path);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
    throw new Error(`${label} must resolve below the rebuild root`);
  }
  await assertNoSymbolicLinkComponents(root, path, label);
  const metadata = await lstat(path);
  if (!metadata.isFile() || metadata.isSymbolicLink()) {
    throw new Error(`${label} must be a regular non-symbolic-link file`);
  }
  const canonical = resolve(await realpath(path));
  if (!insideOrEqual(root, canonical)) {
    throw new Error(`${label} resolves outside the rebuild root`);
  }
  return { path: canonical, metadata, size: metadata.size };
}

export function rebuildArtifactReference(rebuildRoot, artifactPath) {
  const reference = relative(rebuildRoot, artifactPath);
  if (!reference || reference.startsWith("..") || isAbsolute(reference)) {
    throw new Error("rebuild artifact reference must remain below the rebuild root");
  }
  return reference.replaceAll("\\", "/");
}
