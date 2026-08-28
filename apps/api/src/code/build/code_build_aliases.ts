import type {
  CodeBuildAliases,
  CodeBuildCustomAlias,
  CodeBuildResourceAlias,
  CodeBuildResourceImports,
  CodeDiagnostic,
  CodeFile
} from "#shared/code";

const KEY_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,127}$/;

export function extractCodeBuildAliases(
  files: readonly CodeFile[],
  imports?: CodeBuildResourceImports
): { aliases?: CodeBuildAliases; diagnostics: CodeDiagnostic[] } {
  const manifests = files.filter((file) =>
    file.path.replaceAll("\\", "/").toLowerCase() === "aliases.json"
  );
  if (!manifests.length) return { diagnostics: [] };
  if (manifests.length !== 1) return failure("aliases.json must exist exactly once at the repository root.");
  let raw: unknown;
  try {
    raw = JSON.parse(manifests[0]!.content);
  } catch {
    return failure("aliases.json must contain valid JSON.");
  }
  if (!record(raw) || raw.version !== 1) {
    return failure("aliases.json must be an object with version: 1.");
  }
  const diagnostics: CodeDiagnostic[] = [];
  const seen = new Set<string>();
  const custom = parseCustom(raw.custom ?? [], seen, diagnostics);
  const models = parseResources("models", raw.models ?? [], seen, diagnostics);
  const sources = parseResources("sources", raw.sources ?? [], seen, diagnostics);
  const importedSources = new Set((imports?.sources ?? []).map((item) => item.rid));
  for (const alias of sources) {
    if (!importedSources.has(alias.rid)) {
      diagnostics.push(error(`Source alias ${alias.key} must reference a RID imported in resources.json sources.`));
    }
  }
  return diagnostics.length
    ? { diagnostics }
    : { aliases: { formatVersion: 1, custom, models, sources }, diagnostics };
}

function parseCustom(
  value: unknown,
  seen: Set<string>,
  diagnostics: CodeDiagnostic[]
): CodeBuildCustomAlias[] {
  if (!Array.isArray(value)) {
    diagnostics.push(error("aliases.json custom must be an array."));
    return [];
  }
  return value.flatMap((item, index) => {
    if (!record(item) || typeof item.value !== "string") {
      diagnostics.push(error(`aliases.json custom[${index}] must contain key and string value.`));
      return [];
    }
    const common = commonAlias("custom", item, index, seen, diagnostics);
    if (!common) return [];
    const presets = item.presets;
    if (presets !== undefined && (!Array.isArray(presets) || !presets.every((entry) => typeof entry === "string"))) {
      diagnostics.push(error(`aliases.json custom[${index}].presets must be an array of strings.`));
      return [];
    }
    return [{
      ...common,
      value: item.value,
      ...(presets ? { presets: [...new Set(presets)] } : {})
    }];
  });
}

function parseResources(
  kind: "models" | "sources",
  value: unknown,
  seen: Set<string>,
  diagnostics: CodeDiagnostic[]
): CodeBuildResourceAlias[] {
  if (!Array.isArray(value)) {
    diagnostics.push(error(`aliases.json ${kind} must be an array.`));
    return [];
  }
  return value.flatMap((item, index) => {
    if (!record(item) || typeof item.rid !== "string" || !item.rid.trim()) {
      diagnostics.push(error(`aliases.json ${kind}[${index}] must contain key and non-empty rid.`));
      return [];
    }
    const common = commonAlias(kind, item, index, seen, diagnostics);
    return common ? [{ ...common, rid: item.rid.trim() }] : [];
  });
}

function commonAlias(
  kind: string,
  item: Record<string, unknown>,
  index: number,
  seen: Set<string>,
  diagnostics: CodeDiagnostic[]
): { key: string; description?: string } | undefined {
  const key = typeof item.key === "string" ? item.key.trim() : "";
  if (!KEY_PATTERN.test(key)) {
    diagnostics.push(error(`aliases.json ${kind}[${index}].key must be a portable identifier.`));
    return undefined;
  }
  if (seen.has(key)) {
    diagnostics.push(error(`Alias key ${key} must be unique within the repository.`));
    return undefined;
  }
  seen.add(key);
  if (item.description !== undefined && typeof item.description !== "string") {
    diagnostics.push(error(`aliases.json ${kind}[${index}].description must be a string.`));
    return undefined;
  }
  return {
    key,
    ...(typeof item.description === "string" && item.description.trim()
      ? { description: item.description.trim() }
      : {})
  };
}

function failure(message: string): { diagnostics: CodeDiagnostic[] } {
  return { diagnostics: [error(message)] };
}

function error(message: string): CodeDiagnostic {
  return { severity: "error", path: "aliases.json", message };
}

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
