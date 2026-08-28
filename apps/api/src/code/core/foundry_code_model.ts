import { extname, relative, resolve, sep } from "node:path";
import {
  persistenceNamespace
} from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type {
  FoundryCodeCheckStatus,
  FoundryCodeDiagnostic,
  FoundryCodeTransform
} from "#shared/code";

export type * from "#shared/code";

export class FoundryCodeError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export const DEFAULT_REPO_ID = "runtime-config";
export const MAX_TEXT_FILE_BYTES = 1024 * 1024;
export const METADATA_FILE = ".foundry-code.json";
export const IGNORED_TREE_NAMES = new Set([METADATA_FILE]);
export const CODE_AREA = "code";
export const CODE_BUILD_RECORD_TYPE = "build";
export const CODE_PROPOSAL_RECORD_TYPE = "proposal";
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

export function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function codePersistenceNamespace(storage: PlatformStorageOptions = {}): string {
  return persistenceNamespace(storage.namespace);
}

export function codeEventType(event: unknown): string {
  const value = stringValue(event);
  if (!value) return "code.audit";
  return value.startsWith("code.") ? value : `code.${value}`;
}

export function assertIdentifier(value: string, label: string): void {
  if (!/^[A-Za-z0-9_.-]+$/.test(value)) {
    throw new FoundryCodeError(`invalid ${label}`, 400);
  }
}

export function normalizeRepoPath(input = ""): string {
  const normalized = input.replace(/\\/g, "/").trim();
  if (!normalized || normalized === ".") return "";
  if (normalized.includes("\0") || normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized)) {
    throw new FoundryCodeError("invalid repository path", 400);
  }
  const segments = normalized.split("/").filter(Boolean);
  if (segments.some((segment) => segment === "." || segment === "..")) {
    throw new FoundryCodeError("repository path cannot escape the repo root", 400);
  }
  return segments.join("/");
}

export function resolveRepoPath(root: string, input = ""): string {
  const relativePath = normalizeRepoPath(input);
  const target = resolve(root, relativePath);
  const normalizedRoot = resolve(root);
  const rootWithSep = normalizedRoot.endsWith(sep) ? normalizedRoot : `${normalizedRoot}${sep}`;
  if (target !== normalizedRoot && !target.startsWith(rootWithSep)) {
    throw new FoundryCodeError("repository path cannot escape the repo root", 400);
  }
  return target;
}

export function toRepoPath(root: string, absolutePath: string): string {
  return relative(root, absolutePath).replace(/\\/g, "/");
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

export function assertTextFilePath(path: string): void {
  const extension = extname(path).toLowerCase();
  if (!TEXT_EXTENSIONS.has(extension)) {
    throw new FoundryCodeError("unsupported file type for code workspace", 415);
  }
}

export function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

export function lineForIndex(content: string, index: number): number {
  return content.slice(0, index).split(/\r?\n/).length;
}

export function collectStringMatches(content: string, pattern: RegExp): string[] {
  const values: string[] = [];
  for (const match of content.matchAll(pattern)) {
    if (match[1]) values.push(match[1]);
  }
  return unique(values);
}

export function transformIdForPath(path: string, functionName?: string): string {
  const id = path.replace(/\.[^.]+$/, "").replace(/[^A-Za-z0-9_.-]+/g, "_");
  return functionName ? `${id}#${functionName}` : id;
}

export function stringArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string" && item.length > 0);
  if (typeof value === "string" && value.length > 0) return [value];
  return [];
}

export function datasetNodeId(name: string): string {
  return `dataset:${name}`;
}

export function transformNodeId(transform: FoundryCodeTransform): string {
  return `transform:${transform.transformId}`;
}

export function checkStatus(diagnostics: FoundryCodeDiagnostic[]): FoundryCodeCheckStatus {
  if (diagnostics.some((diagnostic) => diagnostic.severity === "error")) return "failed";
  if (diagnostics.some((diagnostic) => diagnostic.severity === "warning")) return "warning";
  return "passing";
}

export function previewRowsForDataset(dataset: string): Array<Record<string, unknown>> {
  if (/plant|postgresql|secretplants/i.test(dataset)) {
    return [
      { plant_id: "PLANT-001", name: "Riverton Assembly", region: "North America", status: "Operational", operator_count: 84 },
      { plant_id: "PLANT-002", name: "Kobe Components", region: "APAC", status: "Operational", operator_count: 57 },
      { plant_id: "PLANT-003", name: "Hamburg Finishing", region: "EMEA", status: "Maintenance", operator_count: 42 },
      { plant_id: "PLANT-004", name: "Monterrey Packaging", region: "Latin America", status: "Operational", operator_count: 63 }
    ];
  }
  if (dataset.toLowerCase().includes("record") || dataset.toLowerCase().includes("source")) {
    return [
      { record_id: "SRC-10001", name: "Source record 1", status: "active", related_records: 4 },
      { record_id: "SRC-10002", name: "Source record 2", status: "active", related_records: 2 },
      { record_id: "SRC-10003", name: "Source record 3", status: "draft", related_records: 3 }
    ];
  }
  if (dataset.toLowerCase().includes("customer")) {
    return [
      { customer_id: "C-10001", segment: "gold", status: "active", risk_score: 12 },
      { customer_id: "C-10002", segment: "standard", status: "active", risk_score: 27 }
    ];
  }
  return [
    { id: "row-1", dataset, status: "sample", source: "foundry-code-preview" },
    { id: "row-2", dataset, status: "sample", source: "foundry-code-preview" }
  ];
}
