import { extname } from "node:path";
import type { CodeChangeStatus } from "../core/domain.js";
import { CodeServiceError } from "../core/domain.js";

export const DEFAULT_REPO_ID = "runtime-config";
export const MAX_TEXT_FILE_BYTES = 1024 * 1024;
export const MAX_INLINE_DIFF_CHARS = 750_000;

export const TEXT_EXTENSIONS = new Set([
  ".css",
  ".csv",
  ".js",
  ".json",
  ".md",
  ".py",
  ".sql",
  ".ts",
  ".tsx",
  ".txt",
  ".yaml",
  ".yml"
]);

export function nowIso(): string {
  return new Date().toISOString();
}

export function languageForPath(path: string): string {
  const extension = extname(path).toLowerCase();
  if (extension === ".py") return "python";
  if (extension === ".json") return "json";
  if (extension === ".md") return "markdown";
  if (extension === ".sql") return "sql";
  if (extension === ".ts" || extension === ".tsx") return "typescript";
  if (extension === ".js") return "javascript";
  if (extension === ".yaml" || extension === ".yml") return "yaml";
  if (extension === ".css") return "css";
  return "text";
}

export function assertIdentifier(value: string, label: string): void {
  if (!/^[A-Za-z0-9_.-]+$/.test(value)) {
    throw new CodeServiceError(`invalid ${label}`, { status: 400 });
  }
}

export function slugifyIdentifier(value: string, fallback = "repository"): string {
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return slug || fallback;
}

export function normalizeRepoPath(input = ""): string {
  const normalized = input.replace(/\\/g, "/").trim();
  if (!normalized || normalized === ".") return "";
  if (normalized.includes("\0") || normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized)) {
    throw new CodeServiceError("invalid repository path", { status: 400 });
  }
  const segments = normalized.split("/").filter(Boolean);
  if (segments.some((segment) => segment === "." || segment === "..")) {
    throw new CodeServiceError("repository path cannot escape the repo root", { status: 400 });
  }
  return segments.join("/");
}

export function assertTextFilePath(path: string): void {
  if (!isTextFilePath(path)) {
    throw new CodeServiceError("unsupported file type for code workspace", { status: 415 });
  }
}

export function assertBranchName(name: string): void {
  if (!name || !/^[A-Za-z0-9._/-]+$/.test(name) || name.includes("..") || name.startsWith("/") || name.endsWith("/")) {
    throw new CodeServiceError("invalid branch name", { status: 400 });
  }
}

export function assertTagName(name: string): void {
  if (
    !name
    || !/^[A-Za-z0-9._/-]+$/.test(name)
    || name.includes("..")
    || name.includes("@{")
    || name.startsWith("/")
    || name.endsWith("/")
    || name.endsWith(".")
    || name.split("/").some((segment) => !segment || segment.startsWith("."))
  ) {
    throw new CodeServiceError("invalid tag name", { status: 400 });
  }
}

export function isTextFilePath(path: string): boolean {
  return /(?:^|\/)\.gitkeep$/u.test(path) || TEXT_EXTENSIONS.has(extname(path).toLowerCase());
}

export function joinDiffParts(parts: string[]): string {
  return parts.map((part) => part.trim()).filter(Boolean).join("\n\n");
}

export function limitInlineDiff(diff: string): { diff: string; truncated: boolean } {
  if (diff.length <= MAX_INLINE_DIFF_CHARS) return { diff, truncated: false };
  return {
    diff: `${diff.slice(0, MAX_INLINE_DIFF_CHARS)}\n\n--- Diff truncated by Foundry Code Service. Narrow the path or branch range to inspect the rest. ---`,
    truncated: true
  };
}

export function changeStatus(value: string): CodeChangeStatus {
  if (value === "??") return "untracked";
  if (value.includes("D")) return "deleted";
  if (value.includes("A")) return "added";
  if (value.includes("R")) return "renamed";
  return "modified";
}

export function nameStatusToChangeStatus(value: string): CodeChangeStatus {
  if (value.startsWith("D")) return "deleted";
  if (value.startsWith("A")) return "added";
  if (value.startsWith("R")) return "renamed";
  return "modified";
}
