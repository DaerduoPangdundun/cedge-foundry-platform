import type {
  MarketplaceCodeTemplatePackage,
  MarketplaceProductContent
} from "#shared/marketplace";
import type { CodeRepository, CodeTreeItem } from "#shared/code";
import { createHash } from "node:crypto";
import { normalizeRepoPath } from "../../code/providers/postgres_code_model.js";
import type { RepositoryProvider } from "../../code/repositories/repository_provider.js";

const CODE_REPOSITORY_KINDS = new Set([
  "pipeline",
  "function",
  "analysis",
  "model",
  "application",
  "general"
]);
const FORBIDDEN_KEY_RE = /^(project|resource|organization|space|credential|secret|password|token|api[_-]?key|private[_-]?key|access[_-]?key)/iu;
export const MARKETPLACE_CODE_TEMPLATE_SOURCE_VERSION = "code-repository-source-package-v1";
export const MARKETPLACE_CODE_TEMPLATE_REGISTRY_VERSION = "code-repository-template-package-v1";
export const MARKETPLACE_CODE_RESERVED_PARAMETERS = new Set([
  "FOUNDRY_HOSTNAME",
  "APPLICATION_CLIENT_ID",
  "APPLICATION_PACKAGE_NAME",
  "APPLICATION_RID",
  "REPOSITORY_RID",
  "ONTOLOGY_RID"
]);
const TEMPLATE_TOKEN_RE = /\{\{([^{}]*)\}\}/gu;
const TEMPLATE_PARAMETER_RE = /^[A-Za-z_][A-Za-z0-9_]*$/u;
const SHA256_RE = /^[a-f0-9]{64}$/u;
const MAX_SOURCE_FILES = 2_000;
const MAX_SOURCE_BYTES = 10 * 1024 * 1024;

export function marketplaceCodeTemplatePackageIssues(
  packaged: MarketplaceCodeTemplatePackage
): string[] {
  const issues: string[] = [];
  const templateId = stringValue(packaged?.templateId);
  const name = stringValue(packaged?.name);
  const description = stringValue(packaged?.description);
  const defaultName = stringValue(packaged?.defaultName);
  if (!templateId) issues.push("templateId is required");
  if (!name) issues.push("name is required");
  if (!description) issues.push("description is required");
  if (!defaultName) issues.push("defaultName is required");
  if (!CODE_REPOSITORY_KINDS.has(packaged?.kind)) {
    issues.push("kind is not a supported Code repository kind");
  }
  for (const [field, value] of [
    ["languages", packaged?.languages],
    ["capabilities", packaged?.capabilities],
    ["tags", packaged?.tags]
  ] as const) {
    if (!Array.isArray(value)) {
      issues.push(`${field} must be an array`);
    } else if (value.some((item) => !stringValue(item))) {
      issues.push(`${field} must contain only non-empty strings`);
    }
  }
  if (packaged?.entrypoint !== undefined && !stringValue(packaged.entrypoint)) {
    issues.push("entrypoint must be a non-empty string when provided");
  }
  const source = packaged?.source;
  if (source !== undefined) {
    if (source?.schemaVersion !== 1) issues.push("source.schemaVersion must be 1");
    if (!Array.isArray(source?.files) || source.files.length === 0) {
      issues.push("source.files must contain at least one text file");
    } else {
      if (source.files.length > MAX_SOURCE_FILES) issues.push(`source.files exceeds ${MAX_SOURCE_FILES} files`);
      const paths = new Set<string>();
      let totalBytes = 0;
      const referencedParameters = new Set<string>();
      for (const file of source.files) {
        const path = normalizedPortablePath(file?.path);
        if (!path) issues.push("source file path is invalid or unsafe");
        else if (paths.has(path)) issues.push(`source file path '${path}' is duplicated`);
        else paths.add(path);
        if (typeof file?.content !== "string") {
          issues.push(`source file '${path || "unknown"}' content must be text`);
          continue;
        }
        totalBytes += Buffer.byteLength(file.content, "utf8");
        const sha256 = stringValue(file.sha256).toLowerCase();
        if (!SHA256_RE.test(sha256) || sha256 !== createHash("sha256").update(file.content, "utf8").digest("hex")) {
          issues.push(`source file '${path || "unknown"}' sha256 does not match its content`);
        }
        if (source.templating?.enabled) {
          for (const match of file.content.matchAll(TEMPLATE_TOKEN_RE)) {
            const parameter = match[1]?.trim() ?? "";
            if (!TEMPLATE_PARAMETER_RE.test(parameter)) {
              issues.push(`source file '${path || "unknown"}' contains invalid template expression '{{${match[1] ?? ""}}}'`);
            } else {
              referencedParameters.add(parameter);
            }
          }
          if (file.content.includes("{{") && ![...file.content.matchAll(TEMPLATE_TOKEN_RE)].length) {
            issues.push(`source file '${path || "unknown"}' contains an unclosed or nested template expression`);
          }
        }
      }
      if (totalBytes > MAX_SOURCE_BYTES) issues.push("source files exceed the 10 MiB package limit");
      const parameters = source.templating?.parameters ?? {};
      for (const [parameter, inputId] of Object.entries(parameters)) {
        if (!TEMPLATE_PARAMETER_RE.test(parameter)) issues.push(`template parameter '${parameter}' has an invalid name`);
        if (!stringValue(inputId)) issues.push(`template parameter '${parameter}' must map to a product input id`);
        if (MARKETPLACE_CODE_RESERVED_PARAMETERS.has(parameter)) {
          issues.push(`reserved template parameter '${parameter}' cannot be mapped to a custom input`);
        }
      }
      for (const parameter of referencedParameters) {
        if (!MARKETPLACE_CODE_RESERVED_PARAMETERS.has(parameter) && !stringValue(parameters[parameter])) {
          issues.push(`template parameter '${parameter}' is not mapped to a product input`);
        }
      }
    }
  }
  const candidate = packaged as unknown as Record<string, unknown>;
  for (const key of Object.keys(candidate)) {
    if (FORBIDDEN_KEY_RE.test(key)) {
      issues.push(`field '${key}' is a project binding or credential-like field and is not portable`);
    }
  }
  return [...new Set(issues)];
}

export function marketplaceCodeTemplateParameters(packaged: MarketplaceCodeTemplatePackage): string[] {
  if (!packaged.source?.templating?.enabled) return [];
  return [...new Set(packaged.source.files.flatMap((file) =>
    [...file.content.matchAll(TEMPLATE_TOKEN_RE)].map((match) => match[1]?.trim() ?? "")
  ).filter(Boolean))];
}

function normalizedPortablePath(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const normalized = normalizeRepoPath(value);
    return normalized && normalized === value.replaceAll("\\", "/").replace(/^\.\//u, "") ? normalized : "";
  } catch {
    return "";
  }
}

export function marketplaceCodeTemplatePackages(
  content: MarketplaceProductContent
): MarketplaceCodeTemplatePackage[] {
  return content.codeTemplatePackages ?? [];
}

/** Captures selected project repositories into immutable portable text snapshots. */
export async function marketplaceCodeSourcePackagesForRepositories(
  repositories: Pick<RepositoryProvider, "getTree" | "readFile">,
  selected: CodeRepository[]
): Promise<MarketplaceCodeTemplatePackage[]> {
  const packages: MarketplaceCodeTemplatePackage[] = [];
  for (const repository of selected) {
    const tree = await repositories.getTree(repository.repoId, "", true);
    if (tree.root.truncated) {
      throw new Error(`Code repository '${repository.repoId}' is too large to package from a bounded tree view.`);
    }
    const paths = codeTreeFilePaths(tree.root);
    if (!paths.length) throw new Error(`Code repository '${repository.repoId}' has no packageable text files.`);
    const files: NonNullable<MarketplaceCodeTemplatePackage["source"]>["files"] = [];
    for (let offset = 0; offset < paths.length; offset += 20) {
      const page = await Promise.all(paths.slice(offset, offset + 20).map((path) =>
        repositories.readFile(repository.repoId, path)
      ));
      files.push(...page.map((file) => ({
        path: file.path,
        content: file.content,
        sha256: createHash("sha256").update(file.content, "utf8").digest("hex")
      })));
    }
    const packaged: MarketplaceCodeTemplatePackage = {
      templateId: repository.repoId,
      kind: repository.kind ?? "general",
      name: repository.name,
      description: repository.description?.trim() || `Source snapshot of ${repository.name}`,
      defaultName: repository.name,
      languages: [...repository.languages],
      capabilities: [...repository.capabilities],
      tags: [...(repository.tags ?? [])],
      ...(repository.entrypoint ? { entrypoint: repository.entrypoint } : {}),
      source: { schemaVersion: 1, files }
    };
    const issues = marketplaceCodeTemplatePackageIssues(packaged);
    if (issues.length) {
      throw new Error(`Code repository '${repository.repoId}' is not packageable: ${issues.join("; ")}`);
    }
    packages.push(packaged);
  }
  return packages;
}

function codeTreeFilePaths(node: CodeTreeItem): string[] {
  if (node.kind === "file") return [node.path];
  return (node.children ?? []).flatMap(codeTreeFilePaths);
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
