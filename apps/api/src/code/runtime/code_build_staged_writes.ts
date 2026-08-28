import { extname } from "node:path";
import ts from "typescript";
import type { CodeBuildStagedWriteExport, CodeDiagnostic, CodeFile } from "#shared/code";

export function extractCodeBuildStagedWrites(
  files: readonly CodeFile[]
): { stagedWrites: CodeBuildStagedWriteExport[]; diagnostics: CodeDiagnostic[] } {
  const stagedWrites: CodeBuildStagedWriteExport[] = [];
  const diagnostics: CodeDiagnostic[] = [];
  for (const file of files) {
    if (![".ts", ".tsx"].includes(extname(file.path).toLowerCase())) continue;
    const source = ts.createSourceFile(file.path, file.content, ts.ScriptTarget.Latest, true);
    const importsWritable = source.statements.some((statement) =>
      ts.isImportDeclaration(statement)
      && ts.isStringLiteral(statement.moduleSpecifier)
      && statement.moduleSpecifier.text === "@osdk/functions/experimental"
    );
    if (!importsWritable) continue;
    const declaration = defaultFunction(source);
    if (!declaration) {
      diagnostics.push(error(file.path, "A staged-write repository file must default-export one function."));
      continue;
    }
    const parameter = declaration.parameters[0];
    if (!isWriteableClient(parameter?.type)) {
      diagnostics.push(error(file.path, "A staged-write Function first parameter must be WriteableClient<T>."));
      continue;
    }
    if (!hasAsync(declaration)) {
      diagnostics.push(error(file.path, "A staged-write Function must be async."));
      continue;
    }
    const editedObjectTypes = collectEditedObjectTypes(source);
    if (!editedObjectTypes.length) {
      diagnostics.push(error(file.path, "A staged-write Function must declare Edits.Object or Edits.Link entity types."));
      continue;
    }
    stagedWrites.push({
      entrypoint: file.path.replace(/\.tsx?$/i, ".js"),
      functionName: declaration.name?.text ?? "default",
      runtime: "typescript_v2",
      editedObjectTypes
    });
  }
  return { stagedWrites, diagnostics };
}

function defaultFunction(source: ts.SourceFile): ts.FunctionDeclaration | undefined {
  const direct = source.statements.find((statement): statement is ts.FunctionDeclaration =>
    ts.isFunctionDeclaration(statement)
    && Boolean(ts.getModifiers(statement)?.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword))
  );
  if (direct) return direct;
  const assignment = source.statements.find((statement): statement is ts.ExportAssignment =>
    ts.isExportAssignment(statement) && !statement.isExportEquals && ts.isIdentifier(statement.expression)
  );
  if (!assignment || !ts.isIdentifier(assignment.expression)) return undefined;
  const exportedName = assignment.expression.text;
  return source.statements.find((statement): statement is ts.FunctionDeclaration =>
    ts.isFunctionDeclaration(statement) && statement.name?.text === exportedName
  );
}

function isWriteableClient(node: ts.TypeNode | undefined): boolean {
  return Boolean(
    node
    && ts.isTypeReferenceNode(node)
    && ts.isIdentifier(node.typeName)
    && node.typeName.text === "WriteableClient"
    && node.typeArguments?.length === 1
  );
}

function hasAsync(node: ts.FunctionDeclaration): boolean {
  return Boolean(ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword));
}

function collectEditedObjectTypes(source: ts.SourceFile): string[] {
  const values = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (
      ts.isTypeReferenceNode(node)
      && ts.isQualifiedName(node.typeName)
      && ts.isIdentifier(node.typeName.left)
      && node.typeName.left.text === "Edits"
      && ts.isIdentifier(node.typeName.right)
      && ["Object", "Link"].includes(node.typeName.right.text)
    ) {
      for (const argument of node.typeArguments ?? []) {
        if (ts.isTypeReferenceNode(argument) && ts.isIdentifier(argument.typeName)) {
          values.add(argument.typeName.text);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...values].sort();
}

function error(path: string, message: string): CodeDiagnostic {
  return { severity: "error", path, message };
}
