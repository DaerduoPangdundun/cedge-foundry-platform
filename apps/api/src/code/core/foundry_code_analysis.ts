import { basename, extname } from "node:path";
import {
  collectStringMatches,
  datasetNodeId,
  languageForPath,
  lineForIndex,
  MAX_TEXT_FILE_BYTES,
  stringArray,
  transformIdForPath,
  transformNodeId,
  type FoundryCodeFile,
  type FoundryCodeDiagnostic,
  type FoundryCodeLineage,
  type FoundryCodeLineageEdge,
  type FoundryCodeLineageNode,
  type FoundryCodeTransform
} from "./foundry_code_model.js";

export interface FoundryCodeAnalysis {
  files: string[];
  transforms: FoundryCodeTransform[];
  diagnostics: FoundryCodeDiagnostic[];
}

export function analyzeFoundryCodeFiles(files: readonly FoundryCodeFile[]): FoundryCodeAnalysis {
  const transforms: FoundryCodeTransform[] = [];
  const diagnostics: FoundryCodeDiagnostic[] = [];
  const paths: string[] = [];
  for (const file of [...files].sort((left, right) => left.path.localeCompare(right.path))) {
    const extension = extname(file.path).toLowerCase();
    paths.push(file.path);
    if (file.size > MAX_TEXT_FILE_BYTES) {
      diagnostics.push({ severity: "warning", message: "skipped large file", path: file.path });
      continue;
    }
    if (extension === ".py") {
      const transform = parsePythonTransform(file.path, file.content);
      if (transform) {
        transforms.push(transform);
        diagnostics.push(...transform.diagnostics);
      }
    } else if (extension === ".json") {
      const parsed = parseJsonTransform(file.path, file.content);
      if (parsed.transform) transforms.push(parsed.transform);
      diagnostics.push(...parsed.diagnostics);
    }
  }
  return { files: paths, transforms, diagnostics };
}

export function createFoundryCodeLineage(
  repoId: string,
  transforms: FoundryCodeTransform[],
  diagnostics: FoundryCodeDiagnostic[]
): FoundryCodeLineage {
  const nodes = new Map<string, FoundryCodeLineageNode>();
  const edges: FoundryCodeLineageEdge[] = [];
  for (const transform of transforms) {
    const transformNode = transformNodeId(transform);
    nodes.set(transformNode, {
      id: transformNode,
      kind: "transform",
      label: transform.name,
      path: transform.path
    });
    for (const input of transform.inputs) {
      const inputNode = datasetNodeId(input);
      nodes.set(inputNode, { id: inputNode, kind: "dataset", label: input });
      edges.push({ id: `${inputNode}->${transformNode}`, from: inputNode, to: transformNode, label: "input" });
    }
    for (const output of transform.outputs) {
      const outputNode = datasetNodeId(output);
      nodes.set(outputNode, { id: outputNode, kind: "dataset", label: output });
      edges.push({ id: `${transformNode}->${outputNode}`, from: transformNode, to: outputNode, label: "output" });
    }
  }
  return {
    repoId,
    generatedAt: new Date().toISOString(),
    transforms,
    nodes: [...nodes.values()],
    edges,
    diagnostics
  };
}

function parsePythonTransform(path: string, content: string): FoundryCodeTransform | null {
  const decoratorMatch = /@(transform_df|transform)\b/.exec(content);
  const inputs = collectStringMatches(content, /\bInput\s*\(\s*["']([^"']+)["']/g);
  const outputs = collectStringMatches(content, /\bOutput\s*\(\s*["']([^"']+)["']/g);
  if (!decoratorMatch && !inputs.length && !outputs.length) return null;
  const functionName = /\bdef\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/.exec(content)?.[1];
  const diagnostics: FoundryCodeDiagnostic[] = [];
  if (!outputs.length) {
    diagnostics.push({
      severity: "error",
      message: "transform is missing an Output declaration",
      path,
      line: decoratorMatch ? lineForIndex(content, decoratorMatch.index) : 1
    });
  }
  if (!inputs.length) {
    diagnostics.push({
      severity: "warning",
      message: "transform has no Input declaration",
      path,
      line: decoratorMatch ? lineForIndex(content, decoratorMatch.index) : 1
    });
  }
  return {
    transformId: transformIdForPath(path, functionName),
    name: basename(path, extname(path)),
    path,
    language: languageForPath(path),
    functionName,
    inputs,
    outputs,
    diagnostics
  };
}

function parseJsonTransform(path: string, content: string): { transform?: FoundryCodeTransform; diagnostics: FoundryCodeDiagnostic[] } {
  const diagnostics: FoundryCodeDiagnostic[] = [];
  let value: unknown;
  try {
    value = JSON.parse(content);
  } catch (error) {
    diagnostics.push({
      severity: "error",
      message: `invalid JSON: ${error instanceof Error ? error.message : String(error)}`,
      path,
      line: 1
    });
    return { diagnostics };
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return { diagnostics };
  const record = value as Record<string, unknown>;
  const inputs = stringArray(record.inputs ?? record.inputDatasets);
  const outputs = stringArray(record.outputs ?? record.outputDatasets);
  if (!inputs.length && !outputs.length) return { diagnostics };
  return {
    transform: {
      transformId: transformIdForPath(path),
      name: typeof record.name === "string" ? record.name : basename(path, extname(path)),
      path,
      language: languageForPath(path),
      inputs,
      outputs,
      diagnostics
    },
    diagnostics
  };
}
