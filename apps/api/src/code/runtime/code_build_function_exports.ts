import { extname, posix } from "node:path";
import ts from "typescript";
import type {
  CodeBuildFunctionExport,
  CodeBuildResourceImports,
  CodeDiagnostic,
  CodeFile
} from "#shared/code";
import type { LogicFunctionInterfaceDefinition } from "#shared/logic";

export function extractCodeBuildFunctionExports(
  files: readonly CodeFile[],
  resourceImports?: CodeBuildResourceImports,
  functionInterfaces?: readonly LogicFunctionInterfaceDefinition[]
): { functions: CodeBuildFunctionExport[]; diagnostics: CodeDiagnostic[] } {
  const functions: CodeBuildFunctionExport[] = [];
  const diagnostics: CodeDiagnostic[] = [];
  const typeScriptFiles = files.filter((file) =>
    [".ts", ".tsx"].includes(extname(file.path).toLowerCase())
  );
  const sources = new Map(typeScriptFiles.map((file) => [
    file.path,
    ts.createSourceFile(file.path, file.content, ts.ScriptTarget.Latest, true)
  ]));
  const reexportEntrypoints = typeScriptReexportEntrypoints(typeScriptFiles, sources);
  for (const file of typeScriptFiles) {
    const source = sources.get(file.path)!;
    for (const statement of source.statements) {
      if (
        !ts.isClassDeclaration(statement)
        || !statement.name
        || (!hasExport(statement) && !locallyExportsClass(source, statement.name.text))
      ) continue;
      for (const member of statement.members) {
        if (!ts.isMethodDeclaration(member) || !member.name || !ts.isIdentifier(member.name)) continue;
        const decorators = (ts.getDecorators(member) ?? [])
          .map(decoratorCall)
          .filter((value): value is DecoratorCall => Boolean(value));
        const primary = decorators.filter((decorator) =>
          ["Function", "OntologyEditFunction", "Query"].includes(decorator.name)
        );
        const interfaces = decorators.filter((decorator) =>
          !["Function", "OntologyEditFunction", "Query", "Edits", "ExternalSystems"].includes(decorator.name)
        );
        if (!primary.length && !interfaces.length) continue;
        if (isPrivate(member)) {
          diagnostics.push(error(file.path, `${statement.name.text}.${member.name.text} must be public to publish.`));
          continue;
        }
        if (primary.length > 1 || (!primary.length && interfaces.length !== 1)) {
          diagnostics.push(error(
            file.path,
            `${statement.name.text}.${member.name.text} must use exactly one publication decorator.`
          ));
          continue;
        }
        if (interfaces.length > 1) {
          diagnostics.push(error(
            file.path,
            `${statement.name.text}.${member.name.text} must implement at most one function interface.`
          ));
          continue;
        }
        const interfaceDecorator = interfaces[0];
        const importedInterfaces = resourceImports?.functionInterfaces ?? [];
        const importedSchemas = (functionInterfaces ?? []).filter((definition) =>
          importedInterfaces.some((entry) =>
            entry.rid === definition.rid && entry.version === definition.version
          )
        );
        const interfaceSchema = interfaceDecorator
          ? importedSchemas.find((definition) => definition.decorator === interfaceDecorator.name)
          : undefined;
        const importedInterface = interfaceSchema
          ? { rid: interfaceSchema.rid, version: interfaceSchema.version }
          : functionInterfaces === undefined && importedInterfaces.length === 1
            ? importedInterfaces[0]
            : undefined;
        if (interfaceDecorator && !importedInterface) {
          diagnostics.push(error(
            file.path,
            `${statement.name.text}.${member.name.text} function interface ${interfaceDecorator.name} requires its exact versioned schema import in resources.json.`
          ));
          continue;
        }
        const inputNames = member.parameters.map((parameter) =>
          ts.isIdentifier(parameter.name) ? parameter.name.text : ""
        );
        const outputType = member.type?.getText(source).trim() ?? "";
        if (interfaceDecorator && (inputNames.some((name) => !name) || !outputType)) {
          diagnostics.push(error(
            file.path,
            `${statement.name.text}.${member.name.text} function interface implementations require named inputs and an explicit output type.`
          ));
          continue;
        }
        const expectedInputNames = interfaceSchema?.inputs.map((input) => input.id)
          ?? (interfaceDecorator?.name === "ChatCompletion" ? ["messages", "params"] : []);
        if (
          interfaceDecorator
          && expectedInputNames.length
          && (
            inputNames.length !== expectedInputNames.length
            || inputNames.some((name, index) => name !== expectedInputNames[index])
          )
        ) {
          diagnostics.push(error(
            file.path,
            `${statement.name.text}.${member.name.text} ${interfaceDecorator.name} inputs must be named ${expectedInputNames.join(" and ")} in that order.`
          ));
          continue;
        }
        const decorator = primary[0];
        const edits = decorators.find((candidate) => candidate.name === "Edits");
        const inferredEdits = decorator?.name === "OntologyEditFunction" && !edits?.arguments.length
          ? inferEditedObjectTypes(member, source)
          : [];
        functions.push({
          kind: decorator?.name === "Query"
            ? "query"
            : decorator?.name === "OntologyEditFunction"
              ? "ontology_edit"
              : "function",
          entrypoint: (reexportEntrypoints.get(`${file.path}:${statement.name.text}`) ?? file.path)
            .replace(/\.tsx?$/i, ".js"),
          functionName: `${statement.name.text}.${member.name.text}`,
          runtime: "typescript_v1",
          ...(edits?.arguments.length || inferredEdits.length
            ? { editedObjectTypes: edits?.arguments.length ? edits.arguments : inferredEdits }
            : {}),
          ...(interfaceDecorator && importedInterface?.version ? {
            functionInterface: {
              rid: importedInterface.rid,
              version: importedInterface.version,
              decorator: interfaceDecorator.name,
              inputs: inputNames,
              outputType
            }
          } : {})
        });
      }
    }
  }
  functions.sort((left, right) =>
    left.functionName.localeCompare(right.functionName)
    || left.entrypoint.localeCompare(right.entrypoint)
  );
  return { functions, diagnostics };
}

function locallyExportsClass(source: ts.SourceFile, className: string): boolean {
  return source.statements.some((statement) =>
    ts.isExportDeclaration(statement)
    && !statement.moduleSpecifier
    && statement.exportClause
    && ts.isNamedExports(statement.exportClause)
    && statement.exportClause.elements.some((element) =>
      (element.propertyName ?? element.name).text === className
    )
  );
}

function typeScriptReexportEntrypoints(
  files: readonly CodeFile[],
  sources: ReadonlyMap<string, ts.SourceFile>
): Map<string, string> {
  const result = new Map<string, string>();
  const availablePaths = new Set(files.map((file) => file.path));
  for (const file of files) {
    const source = sources.get(file.path)!;
    for (const statement of source.statements) {
      if (
        !ts.isExportDeclaration(statement)
        || !statement.moduleSpecifier
        || !ts.isStringLiteral(statement.moduleSpecifier)
        || !statement.moduleSpecifier.text.startsWith(".")
      ) continue;
      const targetPath = resolveTypeScriptModule(file.path, statement.moduleSpecifier.text, availablePaths);
      if (!targetPath) continue;
      const target = sources.get(targetPath);
      if (!target) continue;
      const names = statement.exportClause && ts.isNamedExports(statement.exportClause)
        ? statement.exportClause.elements.map((element) => ({
            source: (element.propertyName ?? element.name).text,
            exported: element.name.text
          }))
        : target.statements.flatMap((candidate) =>
            ts.isClassDeclaration(candidate) && candidate.name && hasExport(candidate)
              ? [{ source: candidate.name.text, exported: candidate.name.text }]
              : []
          );
      for (const name of names) {
        if (name.source !== name.exported) continue;
        const key = `${targetPath}:${name.source}`;
        const current = result.get(key);
        if (!current || preferredEntrypoint(file.path, current)) result.set(key, file.path);
      }
    }
  }
  return result;
}

function resolveTypeScriptModule(
  importer: string,
  specifier: string,
  availablePaths: ReadonlySet<string>
): string | undefined {
  const base = posix.normalize(posix.join(posix.dirname(importer), specifier));
  return [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]
    .find((candidate) => availablePaths.has(candidate));
}

function preferredEntrypoint(candidate: string, current: string): boolean {
  const score = (path: string) => /(^|\/)index\.tsx?$/i.test(path) ? 0 : 1;
  return score(candidate) < score(current) || (score(candidate) === score(current) && candidate.localeCompare(current) < 0);
}

function inferEditedObjectTypes(member: ts.MethodDeclaration, source: ts.SourceFile): string[] {
  const inferred = new Set<string>();
  for (const parameter of member.parameters) {
    if (!parameter.type) continue;
    const visitType = (node: ts.Node): void => {
      if (ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName)) {
        const name = node.typeName.text;
        if (!["Array", "ObjectSet", "Promise", "ReadonlyArray"].includes(name)) inferred.add(name);
      }
      ts.forEachChild(node, visitType);
    };
    visitType(parameter.type);
  }
  const visitBody = (node: ts.Node): void => {
    if (
      ts.isPropertyAccessExpression(node)
      && ts.isCallExpression(node.expression)
      && ts.isPropertyAccessExpression(node.expression.expression)
      && ts.isIdentifier(node.expression.expression.expression)
      && node.expression.expression.expression.text === "Objects"
      && node.expression.expression.name.text === "create"
    ) {
      inferred.add(`${node.name.text.slice(0, 1).toUpperCase()}${node.name.text.slice(1)}`);
    }
    ts.forEachChild(node, visitBody);
  };
  if (member.body) visitBody(member.body);
  return [...inferred].sort();
}

interface DecoratorCall {
  name: string;
  arguments: string[];
}

function decoratorCall(decorator: ts.Decorator): DecoratorCall | undefined {
  if (!ts.isCallExpression(decorator.expression)) return undefined;
  const expression = decorator.expression.expression;
  const name = ts.isIdentifier(expression) ? expression.text : undefined;
  if (!name) return undefined;
  return {
    name,
    arguments: decorator.expression.arguments.flatMap((argument) =>
      ts.isIdentifier(argument)
        ? [argument.text]
        : ts.isPropertyAccessExpression(argument)
          ? [argument.getText()]
          : []
    )
  };
}

function hasExport(node: ts.ClassDeclaration): boolean {
  return Boolean(ts.getModifiers(node)?.some((modifier) =>
    modifier.kind === ts.SyntaxKind.ExportKeyword
  ));
}

function isPrivate(node: ts.MethodDeclaration): boolean {
  return Boolean(ts.getModifiers(node)?.some((modifier) =>
    modifier.kind === ts.SyntaxKind.PrivateKeyword
    || modifier.kind === ts.SyntaxKind.ProtectedKeyword
  ));
}

function error(path: string, message: string): CodeDiagnostic {
  return { severity: "error", path, message };
}
