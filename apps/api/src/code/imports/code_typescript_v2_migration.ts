import { createHash } from "node:crypto";
import { basename, extname } from "node:path";
import ts from "typescript";
import type {
  CodeFile,
  CodeTypescriptV2MigrationCandidate,
  CodeTypescriptV2MigrationIssue,
  CodeTypescriptV2MigrationPreview
} from "#shared/code";

const PRIMITIVES = new Set([
  "Boolean",
  "Double",
  "Float",
  "Integer",
  "Long",
  "Short",
  "String"
]);

export function previewTypescriptV2Migration(
  repoId: string,
  files: readonly Pick<CodeFile, "path" | "content">[]
): CodeTypescriptV2MigrationPreview {
  const candidates = files
    .filter((file) => [".ts", ".tsx"].includes(extname(file.path).toLowerCase()))
    .flatMap(migrateFile)
    .sort((left, right) =>
      left.sourcePath.localeCompare(right.sourcePath)
      || left.functionName.localeCompare(right.functionName)
    );
  return {
    repoId,
    sourceDigest: createHash("sha256")
      .update([...files]
        .sort((left, right) => left.path.localeCompare(right.path))
        .map((file) => `${file.path}\0${createHash("sha256").update(file.content).digest("hex")}`)
        .join("\n"))
      .digest("hex"),
    candidates,
    summary: {
      discovered: candidates.length,
      generated: candidates.filter((item) => item.status === "generated").length,
      manual: candidates.filter((item) => item.status === "manual").length
    }
  };
}

function migrateFile(file: Pick<CodeFile, "path" | "content">): CodeTypescriptV2MigrationCandidate[] {
  const source = ts.createSourceFile(file.path, file.content, ts.ScriptTarget.Latest, true);
  const results: CodeTypescriptV2MigrationCandidate[] = [];
  for (const statement of source.statements) {
    if (!ts.isClassDeclaration(statement) || !statement.name || !isExported(statement)) continue;
    for (const member of statement.members) {
      if (!ts.isMethodDeclaration(member) || !member.name || !ts.isIdentifier(member.name) || !member.body) continue;
      const decorators = (ts.getDecorators(member) ?? []).flatMap(decoratorName);
      const primary = decorators.find((name) =>
        name === "Function" || name === "Query" || name === "OntologyEditFunction"
      );
      if (!primary) continue;
      const kind = primary === "Query"
        ? "query" as const
        : primary === "OntologyEditFunction"
          ? "ontology_edit" as const
          : "function" as const;
      const functionName = `${statement.name.text}.${member.name.text}`;
      const issues = migrationIssues(file.content, member, kind);
      const status = issues.some((issue) => issue.severity === "error") ? "manual" as const : "generated" as const;
      const outputPath = `migration/typescript-v2/${safeName(statement.name.text)}-${safeName(member.name.text)}.ts`;
      results.push({
        sourcePath: file.path,
        functionName,
        kind,
        status,
        outputPath,
        ...(status === "generated" ? {
          generatedSource: generatedSource(source, member, kind)
        } : {}),
        issues
      });
    }
  }
  return results;
}

function migrationIssues(
  fileContent: string,
  method: ts.MethodDeclaration,
  kind: "function" | "query" | "ontology_edit"
): CodeTypescriptV2MigrationIssue[] {
  const body = method.body?.getText() ?? "";
  const issues: CodeTypescriptV2MigrationIssue[] = [];
  if (kind === "ontology_edit") {
    issues.push(issue(
      "ontology_edit_requires_explicit_batch",
      "TypeScript v2 Ontology edits require an explicit createEditBatch conversion and edit return type."
    ));
  }
  if (/\bObjects\s*\./.test(body) || fileContent.includes("@foundry/ontology-api")) {
    issues.push(issue(
      "ontology_sdk_client_conversion_required",
      "TypeScript v1 Objects access must be converted to a generated Ontology SDK Client."
    ));
  }
  if (/\bthis\s*\./.test(body)) {
    issues.push(issue(
      "class_helper_extraction_required",
      "Class helper calls must be extracted or imported before converting the method to a default export."
    ));
  }
  if (/\b(LocalDate|Timestamp)\b/.test(body) || /\b(LocalDate|Timestamp)\b/.test(method.getText())) {
    issues.push(issue(
      "temporal_conversion_required",
      "LocalDate and Timestamp operations require explicit ISO-string conversion."
    ));
  }
  if (method.typeParameters?.length) {
    issues.push(issue(
      "generic_signature_review_required",
      "Generic Function signatures require manual TypeScript v2 compatibility review."
    ));
  }
  return issues;
}

function generatedSource(
  source: ts.SourceFile,
  method: ts.MethodDeclaration,
  kind: "function" | "query" | "ontology_edit"
): string {
  const sourceText = source.getFullText();
  const preservedImports = source.statements
    .filter(ts.isImportDeclaration)
    .filter((item) => {
      const moduleName = ts.isStringLiteral(item.moduleSpecifier) ? item.moduleSpecifier.text : "";
      return !["@foundry/functions-api", "@foundry/functions-utils", "@foundry/ontology-api"].includes(moduleName);
    })
    .map((item) => item.getText(source))
    .join("\n");
  const primitiveImports = usedPrimitiveTypes(method)
    .sort()
    .join(", ");
  const usesUuid = /\bUuid\.random\(\)/.test(method.body?.getText(source) ?? "");
  const imports = [
    preservedImports,
    primitiveImports ? `import { ${primitiveImports} } from "@osdk/functions";` : "",
    usesUuid ? 'import { randomUUID } from "node:crypto";' : ""
  ].filter(Boolean).join("\n");
  const parameters = method.parameters.map((parameter) => parameter.getText(source)).join(", ");
  const returnType = method.type ? `: ${method.type.getText(source)}` : "";
  const asyncPrefix = hasModifier(method, ts.SyntaxKind.AsyncKeyword) ? "async " : "";
  const body = method.body!.getText(source).replace(/\bUuid\.random\(\)/g, "randomUUID()");
  const apiConfig = kind === "query"
    ? `export const config = { apiName: ${JSON.stringify((method.name as ts.Identifier).text)} } as const;\n\n`
    : "";
  return [
    imports,
    imports ? "" : undefined,
    apiConfig.trimEnd(),
    apiConfig ? "" : undefined,
    `export default ${asyncPrefix}function ${method.name.getText(source)}(${parameters})${returnType} ${body}`,
    ""
  ].filter((line): line is string => line !== undefined).join("\n");
}

function usedPrimitiveTypes(method: ts.MethodDeclaration): string[] {
  const used = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && PRIMITIVES.has(node.text)) used.add(node.text);
    ts.forEachChild(node, visit);
  };
  visit(method);
  return [...used];
}

function decoratorName(decorator: ts.Decorator): string[] {
  if (!ts.isCallExpression(decorator.expression)) return [];
  return ts.isIdentifier(decorator.expression.expression)
    ? [decorator.expression.expression.text]
    : [];
}

function isExported(node: ts.ClassDeclaration): boolean {
  return hasModifier(node, ts.SyntaxKind.ExportKeyword);
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  return Boolean(ts.getModifiers(node as ts.HasModifiers)?.some((modifier) => modifier.kind === kind));
}

function safeName(value: string): string {
  return basename(value)
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
}

function issue(code: string, message: string): CodeTypescriptV2MigrationIssue {
  return { code, severity: "error", message };
}
