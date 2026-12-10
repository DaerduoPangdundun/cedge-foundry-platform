import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { extname } from "node:path";
import { gzip, gunzip } from "node:zlib";
import { promisify, isDeepStrictEqual } from "node:util";
import ts from "typescript";
import type {
  CodeBuildArtifact,
  CodeBuildFunctionExport,
  CodeBuildQueryExport,
  CodeDiagnostic,
  CodeFile
} from "#shared/code";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import type { LogicRegistryResponse } from "#shared/logic";
import {
  createPlatformBlobStore,
  type PlatformBlobStore
} from "../../core/persistence/platform_blob_store.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import { bundleNpmDependencies } from "./code_build_npm_dependencies.js";
import { codeBuildBuiltinPackageFiles } from "./code_build_builtin_packages.js";
import { extractCodeBuildQueryExports } from "../imports/code_build_query_exports.js";
import { extractCodeBuildResourceImports } from "../imports/code_build_resource_imports.js";
import { extractCodeBuildFunctionExports } from "../runtime/code_build_function_exports.js";
import { resolveCodeBuildOntologyImports } from "../imports/code_build_ontology_imports.js";
import { extractCodeBuildAliases } from "./code_build_aliases.js";
import { resolveCodeBuildSourceImports } from "../imports/code_build_source_imports.js";
import { extractCodeBuildStagedWrites } from "../runtime/code_build_staged_writes.js";
import { resolveCodeBuildQueryImports } from "../imports/code_build_query_imports.js";
import { codeSourceDigest } from "./code_source_digest.js";

const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);
const ARTIFACT_MEDIA_TYPE = "application/vnd.foundry.code-build.v1+json+gzip" as const;
const MAX_BUILD_SOURCE_BYTES = 16 * 1024 * 1024;
const MAX_ARTIFACT_BYTES = 32 * 1024 * 1024;
const PYTHON_COMMAND = process.env.FOUNDRY_PYTHON_COMMAND?.trim() || "python";

export interface CodeBuildBundleFile {
  path: string;
  language: "javascript" | "typescript" | "python" | "json" | "binary";
  content: string;
  sourceSha256: string;
  encoding?: "utf8" | "base64";
}

export interface CodeBuildBundleV1 {
  formatVersion: 1;
  repoId: string;
  branch: string;
  sourceDigest: string;
  files: CodeBuildBundleFile[];
  entrypoints: string[];
  queries?: CodeBuildQueryExport[];
  functions?: CodeBuildFunctionExport[];
  resourceImports?: CodeBuildArtifact["resourceImports"];
  ontologyImports?: CodeBuildArtifact["ontologyImports"];
  queryImports?: CodeBuildArtifact["queryImports"];
  aliases?: CodeBuildArtifact["aliases"];
  sourceImports?: CodeBuildArtifact["sourceImports"];
  stagedWrites?: CodeBuildArtifact["stagedWrites"];
  functionsConfiguration?: CodeBuildArtifact["functionsConfiguration"];
  npmDependencies?: {
    lockSha256: string;
    packageCount: number;
    files: number;
    bytes: number;
    registryOrigins: string[];
  };
}

export interface CodeBuildArtifactResult {
  artifact?: CodeBuildArtifact;
  diagnostics: CodeDiagnostic[];
  logs: string[];
}

function sha256(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

function diagnosticMessage(diagnostic: ts.Diagnostic): string {
  return ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n");
}

function compileJavaScript(file: CodeFile): { output?: CodeBuildBundleFile; diagnostics: CodeDiagnostic[] } {
  const result = ts.transpileModule(file.content, {
    fileName: file.path,
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      isolatedModules: true,
      experimentalDecorators: true,
      inlineSourceMap: true,
      inlineSources: true
    }
  });
  const diagnostics = (result.diagnostics ?? []).map((diagnostic): CodeDiagnostic => ({
    severity: diagnostic.category === ts.DiagnosticCategory.Error ? "error" : "warning",
    message: diagnosticMessage(diagnostic),
    path: file.path,
    ...(diagnostic.file && diagnostic.start !== undefined
      ? { line: diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start).line + 1 }
      : {})
  }));
  if (diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
    return { diagnostics };
  }
  return {
    diagnostics,
    output: {
      path: file.path.replace(/\.(tsx?|jsx?|mjs)$/i, ".js"),
      language: "javascript",
      content: result.outputText,
      sourceSha256: sha256(result.outputText)
    }
  };
}

function compileFile(file: CodeFile): { output?: CodeBuildBundleFile; diagnostics: CodeDiagnostic[] } {
  // Ambient declarations participate in source provenance but have no runtime
  // output. transpileModule throws for declaration-only source files.
  if (/\.d\.(?:ts|mts|cts)$/i.test(file.path)) return { diagnostics: [] };
  const extension = extname(file.path).toLowerCase();
  if (
    extension === ".ts"
    || extension === ".tsx"
    || extension === ".js"
    || extension === ".jsx"
    || extension === ".mjs"
    || extension === ".cjs"
  ) return compileJavaScript(file);
  if (extension === ".json") {
    try {
      JSON.parse(file.content);
      return {
        diagnostics: [],
        output: { path: file.path, language: "json", content: file.content, sourceSha256: sha256(file.content) }
      };
    } catch (error) {
      return {
        diagnostics: [{
          severity: "error",
          path: file.path,
          message: `Invalid JSON: ${error instanceof Error ? error.message : String(error)}`
        }]
      };
    }
  }
  if (extension === ".py") {
    return {
      diagnostics: [],
      output: { path: file.path, language: "python", content: file.content, sourceSha256: sha256(file.content) }
    };
  }
  // Repository documentation and configuration belong to source provenance,
  // but must never be transpiled into executable artifact entrypoints.
  return { diagnostics: [] };
}

function orderedEntrypoints(files: CodeBuildBundleFile[]): string[] {
  return files
    .filter((file) => file.language !== "json")
    .filter((file) => !/(^|\/)(__tests__|tests?)(\/|$)|\.(test|spec)\.(js|py)$/i.test(file.path))
    .map((file) => file.path)
    .sort((left, right) => {
      const leftPreferred = /(^|\/)(main|index)\.(js|py)$/i.test(left) ? 0 : 1;
      const rightPreferred = /(^|\/)(main|index)\.(js|py)$/i.test(right) ? 0 : 1;
      return leftPreferred - rightPreferred || left.localeCompare(right);
    });
}

async function validatePythonFiles(files: CodeBuildBundleFile[]): Promise<CodeDiagnostic[]> {
  const pythonFiles = files.filter((file) => file.language === "python");
  if (!pythonFiles.length) return [];
  const program = [
    "import json,sys",
    "rows=json.load(sys.stdin)",
    "result=[]",
    "for row in rows:",
    "  try: compile(row['content'],row['path'],'exec')",
    "  except SyntaxError as exc: result.append({'severity':'error','path':row['path'],'line':exc.lineno,'message':str(exc)})",
    "json.dump(result,sys.stdout)"
  ].join("\n");
  return new Promise((resolve) => {
    const child = spawn(PYTHON_COMMAND, ["-I", "-S", "-c", program], {
      shell: false,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill(), 15_000);
    child.stdout.on("data", (chunk) => { stdout += String(chunk); });
    child.stderr.on("data", (chunk) => { stderr += String(chunk); });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve([{ severity: "error", message: `Python compiler is unavailable: ${error.message}` }]);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        resolve([{ severity: "error", message: `Python compilation failed: ${stderr.trim() || `exit ${code}`}` }]);
        return;
      }
      try {
        resolve(JSON.parse(stdout) as CodeDiagnostic[]);
      } catch {
        resolve([{ severity: "error", message: "Python compiler returned an invalid response." }]);
      }
    });
    child.stdin.end(JSON.stringify(pythonFiles.map(({ path, content }) => ({ path, content }))));
  });
}

export async function publishCodeBuildArtifact(
  appRoot: string,
  storage: PlatformStorageOptions,
  repoId: string,
  branch: string,
  sourceFiles: CodeFile[],
  blobStore: PlatformBlobStore = createPlatformBlobStore(appRoot, storage),
  ontology?: OntologyRegistryResponse,
  dataConnections?: DataConnectionRegistryResponse,
  logic?: LogicRegistryResponse,
  authorize?: () => Promise<void>
): Promise<CodeBuildArtifactResult> {
  const files = [...sourceFiles].sort((left, right) => left.path.localeCompare(right.path));
  const sourceBytes = files.reduce((total, file) => total + Buffer.byteLength(file.content), 0);
  if (sourceBytes > MAX_BUILD_SOURCE_BYTES) {
    return {
      diagnostics: [{ severity: "error", message: `Build source exceeds ${MAX_BUILD_SOURCE_BYTES} bytes.` }],
      logs: ["Artifact publication skipped because the source size limit was exceeded."]
    };
  }

  const compiled = files.map(compileFile);
  const sourceOutputs = compiled.flatMap((result) => result.output ? [result.output] : []);
  const npmDependencies = await bundleNpmDependencies(files);
  const queryExports = await extractCodeBuildQueryExports(files);
  const resourceImports = extractCodeBuildResourceImports(files);
  const queryImports = resolveCodeBuildQueryImports(resourceImports.imports, logic);
  const aliases = extractCodeBuildAliases(files, resourceImports.imports);
  const sourceImports = resolveCodeBuildSourceImports(resourceImports.imports, dataConnections);
  const stagedWrites = extractCodeBuildStagedWrites(files);
  const ontologyImports = resolveCodeBuildOntologyImports(
    repoId,
    branch,
    resourceImports.imports,
    ontology,
    queryImports.imports
  );
  const functionExports = extractCodeBuildFunctionExports(
    files,
    resourceImports.imports,
    logic?.functionInterfaces
  );
  const builtinOutputs = codeBuildBuiltinPackageFiles(
    files,
    ontologyImports.imports,
    aliases.aliases,
    sourceImports.imports
  );
  const dependencyOutputs: CodeBuildBundleFile[] = (npmDependencies.bundle?.files ?? []).map((file) => ({
    path: file.path,
    language: "binary",
    content: file.contentBase64,
    sourceSha256: file.sha256,
    encoding: "base64"
  }));
  const outputs = [
    ...sourceOutputs,
    ...builtinOutputs,
    ...ontologyImports.files,
    ...dependencyOutputs
  ];
  const diagnostics = [
    ...compiled.flatMap((result) => result.diagnostics),
    ...await validatePythonFiles(sourceOutputs),
    ...queryExports.diagnostics,
    ...resourceImports.diagnostics,
    ...queryImports.diagnostics,
    ...aliases.diagnostics,
    ...sourceImports.diagnostics,
    ...stagedWrites.diagnostics,
    ...ontologyImports.diagnostics,
    ...functionExports.diagnostics,
    ...npmDependencies.diagnostics
  ];
  if (diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
    return { diagnostics, logs: ["Artifact publication skipped because compilation failed."] };
  }

  const sourceDigest = codeSourceDigest(files);
  const entrypoints = orderedEntrypoints(sourceOutputs);
  const bundle: CodeBuildBundleV1 = {
    formatVersion: 1,
    repoId,
    branch,
    sourceDigest,
    files: outputs,
    entrypoints,
    ...(queryExports.queries.length ? { queries: queryExports.queries } : {}),
    ...(functionExports.functions.length ? { functions: functionExports.functions } : {}),
    ...(resourceImports.imports ? { resourceImports: resourceImports.imports } : {}),
    ...(ontologyImports.imports ? { ontologyImports: ontologyImports.imports } : {}),
    ...(queryImports.imports ? { queryImports: queryImports.imports } : {}),
    ...(aliases.aliases ? { aliases: aliases.aliases } : {}),
    ...(sourceImports.imports ? { sourceImports: sourceImports.imports } : {}),
    ...(stagedWrites.stagedWrites.length ? { stagedWrites: stagedWrites.stagedWrites } : {}),
    ...(resourceImports.configuration ? {
      functionsConfiguration: resourceImports.configuration
    } : {}),
    ...(npmDependencies.bundle ? {
      npmDependencies: {
        lockSha256: npmDependencies.bundle.lockSha256,
        packageCount: npmDependencies.bundle.packageCount,
        files: npmDependencies.bundle.files.length,
        bytes: npmDependencies.bundle.bytes,
        registryOrigins: npmDependencies.bundle.registryOrigins
      }
    } : {})
  };
  const content = await gzipAsync(Buffer.from(JSON.stringify(bundle)), { level: 9 });
  if (content.length > MAX_ARTIFACT_BYTES) {
    return {
      diagnostics: [{ severity: "error", message: `Compiled artifact exceeds ${MAX_ARTIFACT_BYTES} bytes.` }],
      logs: ["Artifact publication skipped because the compiled size limit was exceeded."]
    };
  }
  const publishedAt = new Date().toISOString();
  const artifactInput = {
    collection: "code-build-artifacts",
    fileName: `${repoId}-${sourceDigest}.json.gz`,
    mediaType: ARTIFACT_MEDIA_TYPE,
    metadata: { repoId, branch, formatVersion: 1, sourceDigest }
  };
  if (authorize && !blobStore.writeStream) throw new Error("Fenced Code artifact publication requires native Blob streaming support");
  await authorize?.();
  const reference = authorize
    ? await blobStore.writeStream!({...artifactInput, content: (async function* () {yield content;})(), validateBeforePublish: authorize})
    : await blobStore.write({...artifactInput, content});
  await authorize?.();
  return {
    diagnostics,
    logs: [
      `Compiled ${sourceOutputs.length} files from ${files.length} source files.`,
      ...(builtinOutputs.length ? [`Attached ${builtinOutputs.length} Foundry Functions built-in packages.`] : []),
      ...npmDependencies.logs,
      `Published immutable artifact ${reference.sha256.slice(0, 12)} (${reference.sizeBytes} bytes).`
    ],
    artifact: {
      formatVersion: 1,
      artifactRef: reference.blobRef,
      sha256: reference.sha256,
      sourceDigest,
      sizeBytes: reference.sizeBytes,
      mediaType: ARTIFACT_MEDIA_TYPE,
      files: files.length,
      compiledFiles: sourceOutputs.length,
      entrypoints,
      languages: [...new Set(sourceOutputs.map((file) => file.language))].sort(),
      ...(queryExports.queries.length ? { queries: queryExports.queries } : {}),
      ...(functionExports.functions.length ? { functions: functionExports.functions } : {}),
      ...(resourceImports.imports ? { resourceImports: resourceImports.imports } : {}),
      ...(ontologyImports.imports ? { ontologyImports: ontologyImports.imports } : {}),
      ...(queryImports.imports ? { queryImports: queryImports.imports } : {}),
      ...(aliases.aliases ? { aliases: aliases.aliases } : {}),
      ...(sourceImports.imports ? { sourceImports: sourceImports.imports } : {}),
      ...(stagedWrites.stagedWrites.length ? { stagedWrites: stagedWrites.stagedWrites } : {}),
      ...(resourceImports.configuration ? {
        functionsConfiguration: resourceImports.configuration
      } : {}),
      ...(npmDependencies.bundle ? {
        npmDependencies: {
          lockSha256: npmDependencies.bundle.lockSha256,
          packageCount: npmDependencies.bundle.packageCount,
          files: npmDependencies.bundle.files.length,
          bytes: npmDependencies.bundle.bytes,
          registryOrigins: npmDependencies.bundle.registryOrigins,
          installScripts: false
        }
      } : {}),
      publishedAt
    }
  };
}

export async function readVerifiedCodeBuildBundle(
  artifact: CodeBuildArtifact,
  blobStore: PlatformBlobStore
): Promise<CodeBuildBundleV1> {
  const content = await blobStore.read(artifact.artifactRef);
  if (content.length !== artifact.sizeBytes || sha256(content) !== artifact.sha256) {
    throw new Error("code build artifact integrity verification failed");
  }
  const raw = await gunzipAsync(content);
  if (raw.length > MAX_ARTIFACT_BYTES) throw new Error("code build artifact expands beyond the permitted size");
  const bundle = JSON.parse(raw.toString("utf8")) as CodeBuildBundleV1;
  if (bundle.formatVersion !== 1 || bundle.sourceDigest !== artifact.sourceDigest || !Array.isArray(bundle.files)) {
    throw new Error("code build artifact manifest verification failed");
  }
  // JSONB may reorder object keys. Compare exact values and array order rather
  // than serialized key order; the artifact bytes remain independently sealed.
  if (!isDeepStrictEqual(bundle.queries ?? [], artifact.queries ?? [])) {
    throw new Error("code build artifact query manifest verification failed");
  }
  if(!isDeepStrictEqual(bundle.resourceImports??null,artifact.resourceImports??null)||!isDeepStrictEqual(bundle.functionsConfiguration??null,artifact.functionsConfiguration??null))throw new Error("code build artifact dependency declaration verification failed");
  if (!isDeepStrictEqual(bundle.functions ?? [], artifact.functions ?? [])) {
    throw new Error("code build artifact Function manifest verification failed");
  }
  if (!isDeepStrictEqual(bundle.ontologyImports ?? {}, artifact.ontologyImports ?? {})) {
    throw new Error("code build artifact Ontology import manifest verification failed");
  }
  if (!isDeepStrictEqual(bundle.queryImports ?? {}, artifact.queryImports ?? {})) {
    throw new Error("code build artifact query import manifest verification failed");
  }
  if (!isDeepStrictEqual(bundle.aliases ?? {}, artifact.aliases ?? {})) {
    throw new Error("code build artifact alias manifest verification failed");
  }
  if (!isDeepStrictEqual(bundle.sourceImports ?? {}, artifact.sourceImports ?? {})) {
    throw new Error("code build artifact source import manifest verification failed");
  }
  if (!isDeepStrictEqual(bundle.stagedWrites ?? [], artifact.stagedWrites ?? [])) {
    throw new Error("code build artifact staged-write manifest verification failed");
  }
  for (const file of bundle.files) {
    const content = file.encoding === "base64"
      ? Buffer.from(file.content, "base64")
      : Buffer.from(file.content);
    if (
      !file.path
      || !["javascript", "typescript", "python", "json", "binary"].includes(file.language)
      || (file.encoding !== undefined && file.encoding !== "utf8" && file.encoding !== "base64")
      || sha256(content) !== file.sourceSha256
    ) {
      throw new Error("code build artifact file verification failed");
    }
  }
  return bundle;
}
