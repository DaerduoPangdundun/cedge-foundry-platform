import { spawn } from "node:child_process";
import { extname } from "node:path";
import ts from "typescript";
import type {
  CodeBuildFunctionErrorType,
  CodeBuildQueryExport,
  CodeDiagnostic,
  CodeFile
} from "#shared/code";

const PYTHON_COMMAND = process.env.FOUNDRY_PYTHON_COMMAND?.trim() || "python";
const API_NAME_PATTERN = /^[a-z][A-Za-z0-9]{0,98}$/;

export interface CodeBuildQueryExportResult {
  queries: CodeBuildQueryExport[];
  diagnostics: CodeDiagnostic[];
}

export async function extractCodeBuildQueryExports(files: readonly CodeFile[]): Promise<CodeBuildQueryExportResult> {
  const typescriptResults = files.flatMap(extractTypeScriptQueries);
  const typescript: CodeBuildQueryExportResult = {
    queries: typescriptResults.flatMap((result) => result.queries),
    diagnostics: typescriptResults.flatMap((result) => result.diagnostics)
  };
  const python = await extractPythonQueries(files.filter((file) => extname(file.path).toLowerCase() === ".py"));
  const queries = [...typescript.queries, ...python.queries]
    .sort((left, right) => left.apiName.localeCompare(right.apiName) || left.entrypoint.localeCompare(right.entrypoint));
  const diagnostics = [...typescript.diagnostics, ...python.diagnostics];
  const firstByApiName = new Map<string, CodeBuildQueryExport>();
  for (const query of queries) {
    const first = firstByApiName.get(query.apiName);
    if (first) {
      diagnostics.push({
        severity: "error",
        path: query.entrypoint,
        message: `Ontology query apiName '${query.apiName}' is declared more than once (${first.entrypoint}, ${query.entrypoint}).`
      });
    } else {
      firstByApiName.set(query.apiName, query);
    }
  }
  return { queries, diagnostics };
}

function extractTypeScriptQueries(file: CodeFile): CodeBuildQueryExportResult[] {
  const extension = extname(file.path).toLowerCase();
  if (![".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"].includes(extension)) return [];
  const source = ts.createSourceFile(
    file.path,
    file.content,
    ts.ScriptTarget.Latest,
    true,
    extension === ".tsx" || extension === ".jsx" ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  const queries: CodeBuildQueryExport[] = [];
  const diagnostics: CodeDiagnostic[] = [];
  const entrypoint = compiledEntrypoint(file.path);
  const typeAliases = new Map(
    source.statements
      .filter(ts.isTypeAliasDeclaration)
      .map((declaration) => [declaration.name.text, declaration.type] as const)
  );

  for (const statement of source.statements) {
    if (
      ts.isVariableStatement(statement)
      && hasExportModifier(statement)
      && statement.declarationList.declarations.some((declaration) =>
        ts.isIdentifier(declaration.name)
        && declaration.name.text === "config"
        && declaration.initializer !== undefined
        && ts.isObjectLiteralExpression(declaration.initializer)
      )
    ) {
      const declaration = statement.declarationList.declarations.find((candidate) =>
        ts.isIdentifier(candidate.name) && candidate.name.text === "config"
      )!;
      const apiName = objectLiteralStringProperty(declaration.initializer as ts.ObjectLiteralExpression, "apiName");
      if (apiName) {
        addQuery(queries, diagnostics, {
          apiName,
          entrypoint,
          functionName: defaultExportName(source),
          runtime: "typescript_v2",
          ...(defaultExportIsStreaming(source) ? { streaming: true } : {}),
          ...(defaultExportUsesPlatformSdk(source) ? { platformSdk: true } : {})
        });
      }
    }
  }

  const visit = (node: ts.Node, owner?: string): void => {
    const nextOwner = ts.isClassDeclaration(node) && node.name ? node.name.text : owner;
    for (const decorator of ts.canHaveDecorators(node) ? ts.getDecorators(node) ?? [] : []) {
      if (!ts.isCallExpression(decorator.expression)) continue;
      const call = decorator.expression;
      if (!ts.isIdentifier(call.expression) || call.expression.text !== "Query") continue;
      const configuration = call.arguments[0];
      if (!configuration || !ts.isObjectLiteralExpression(configuration)) continue;
      const apiName = objectLiteralStringProperty(configuration, "apiName");
      if (!apiName) continue;
      const localName = declarationName(node);
      if (isStreamingTypeScriptDeclaration(node)) {
        diagnostics.push({
          severity: "error",
          path: file.path,
          message: "Streaming Functions are supported only for TypeScript v2 and Python runtimes."
        });
        continue;
      }
      const resultContract = extractFunctionsResultContract(node, typeAliases);
      if (resultContract.error) {
        diagnostics.push({
          severity: "error",
          path: file.path,
          message: resultContract.error
        });
        continue;
      }
      addQuery(queries, diagnostics, {
        apiName,
        entrypoint,
        functionName: owner && localName ? `${owner}.${localName}` : localName || "default",
        runtime: "typescript_v1",
        ...(resultContract.returnsResult ? {
          returnsResult: true,
          errorTypes: resultContract.errorTypes
        } : {})
      });
    }
    ts.forEachChild(node, (child) => visit(child, nextOwner));
  };
  visit(source);
  return [{ queries, diagnostics }];
}

interface FunctionsResultContract {
  returnsResult: boolean;
  errorTypes: CodeBuildFunctionErrorType[];
  error?: string;
}

function extractFunctionsResultContract(
  node: ts.Node,
  aliases: ReadonlyMap<string, ts.TypeNode>
): FunctionsResultContract {
  if (!ts.isMethodDeclaration(node) && !ts.isFunctionDeclaration(node)) {
    return { returnsResult: false, errorTypes: [] };
  }
  let returnType = node.type;
  if (
    returnType
    && ts.isTypeReferenceNode(returnType)
    && ts.isIdentifier(returnType.typeName)
    && returnType.typeName.text === "Promise"
  ) {
    returnType = returnType.typeArguments?.[0];
  }
  if (
    !returnType
    || !ts.isTypeReferenceNode(returnType)
    || !ts.isIdentifier(returnType.typeName)
    || returnType.typeName.text !== "FunctionsResult"
  ) {
    return { returnsResult: false, errorTypes: [] };
  }
  const errorNode = returnType.typeArguments?.[1];
  if (!errorNode) {
    return {
      returnsResult: true,
      errorTypes: [],
      error: "FunctionsResult query returns must declare an explicit FunctionsError type or union."
    };
  }
  const extracted = extractFunctionsErrors(errorNode, aliases, new Set());
  if (!extracted.length) {
    return {
      returnsResult: true,
      errorTypes: [],
      error: "FunctionsResult query error type must resolve to FunctionsError<\"Name\", Value> variants."
    };
  }
  const byName = new Map<string, CodeBuildFunctionErrorType>();
  for (const errorType of extracted) {
    const prior = byName.get(errorType.name);
    if (prior && prior.valueType !== errorType.valueType) {
      return {
        returnsResult: true,
        errorTypes: [],
        error: `FunctionsError '${errorType.name}' is declared with conflicting value types.`
      };
    }
    byName.set(errorType.name, errorType);
  }
  return {
    returnsResult: true,
    errorTypes: [...byName.values()].sort((left, right) => left.name.localeCompare(right.name))
  };
}

function extractFunctionsErrors(
  node: ts.TypeNode,
  aliases: ReadonlyMap<string, ts.TypeNode>,
  resolving: Set<string>
): CodeBuildFunctionErrorType[] {
  if (ts.isUnionTypeNode(node)) {
    return node.types.flatMap((member) => extractFunctionsErrors(member, aliases, new Set(resolving)));
  }
  if (!ts.isTypeReferenceNode(node) || !ts.isIdentifier(node.typeName)) return [];
  if (node.typeName.text === "FunctionsError") {
    const name = node.typeArguments?.[0];
    if (!name || !ts.isLiteralTypeNode(name) || !ts.isStringLiteral(name.literal) || !name.literal.text.trim()) {
      return [];
    }
    return [{
      name: name.literal.text,
      valueType: portableType(node.typeArguments?.[1])
    }];
  }
  const alias = aliases.get(node.typeName.text);
  if (!alias || resolving.has(node.typeName.text)) return [];
  resolving.add(node.typeName.text);
  return extractFunctionsErrors(alias, aliases, resolving);
}

function portableType(node: ts.TypeNode | undefined): string {
  if (!node) return "{}";
  switch (node.kind) {
    case ts.SyntaxKind.StringKeyword: return "string";
    case ts.SyntaxKind.NumberKeyword: return "number";
    case ts.SyntaxKind.BooleanKeyword: return "boolean";
    case ts.SyntaxKind.UnknownKeyword:
    case ts.SyntaxKind.AnyKeyword: return "unknown";
    case ts.SyntaxKind.VoidKeyword: return "void";
    case ts.SyntaxKind.UndefinedKeyword: return "undefined";
    case ts.SyntaxKind.NeverKeyword: return "never";
  }
  if (ts.isLiteralTypeNode(node)) {
    if (ts.isStringLiteral(node.literal)) return JSON.stringify(node.literal.text);
    if (ts.isNumericLiteral(node.literal)) return node.literal.text;
    if (node.literal.kind === ts.SyntaxKind.TrueKeyword) return "true";
    if (node.literal.kind === ts.SyntaxKind.FalseKeyword) return "false";
    if (node.literal.kind === ts.SyntaxKind.NullKeyword) return "null";
    return "unknown";
  }
  if (ts.isUnionTypeNode(node)) {
    return node.types.map(portableType).join(" | ");
  }
  if (ts.isArrayTypeNode(node)) return `Array<${portableType(node.elementType)}>`;
  if (ts.isTupleTypeNode(node)) return `[${node.elements.map(portableType).join(", ")}]`;
  if (ts.isParenthesizedTypeNode(node)) return `(${portableType(node.type)})`;
  if (ts.isTypeLiteralNode(node)) {
    const properties = node.members.flatMap((member) => {
      if (!ts.isPropertySignature(member) || !member.name) return [];
      const name = ts.isIdentifier(member.name) || ts.isStringLiteral(member.name)
        ? JSON.stringify(member.name.text)
        : undefined;
      if (!name) return [];
      return [`readonly ${name}${member.questionToken ? "?" : ""}: ${portableType(member.type)};`];
    });
    return `{ ${properties.join(" ")} }`;
  }
  if (ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName)) {
    if (["Array", "ReadonlyArray"].includes(node.typeName.text) && node.typeArguments?.length === 1) {
      return `ReadonlyArray<${portableType(node.typeArguments[0])}>`;
    }
    if (
      node.typeName.text === "Record"
      && node.typeArguments?.length === 2
      && portableType(node.typeArguments[0]) === "string"
    ) {
      return `Record<string, ${portableType(node.typeArguments[1])}>`;
    }
    if (node.typeName.text === "ObjectSet" && node.typeArguments?.length === 1) {
      return `ObjectSet<${portableType(node.typeArguments[0])}>`;
    }
    if (["Date", "Timestamp", "LocalDate"].includes(node.typeName.text)) return "IsoDateTime";
    if (!node.typeArguments?.length) {
      return `__ontology(${JSON.stringify(node.typeName.text)})`;
    }
  }
  return "unknown";
}

function addQuery(
  queries: CodeBuildQueryExport[],
  diagnostics: CodeDiagnostic[],
  query: CodeBuildQueryExport
): void {
  if (!API_NAME_PATTERN.test(query.apiName)) {
    diagnostics.push({
      severity: "error",
      path: query.entrypoint,
      message: `Ontology query apiName '${query.apiName}' must be lowerCamelCase and under 100 characters.`
    });
    return;
  }
  queries.push(query);
}

function hasExportModifier(node: ts.Node): boolean {
  return ts.canHaveModifiers(node)
    && Boolean(ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword));
}

function objectLiteralStringProperty(object: ts.ObjectLiteralExpression, propertyName: string): string | undefined {
  const property = object.properties.find((candidate) =>
    ts.isPropertyAssignment(candidate)
    && ((ts.isIdentifier(candidate.name) && candidate.name.text === propertyName)
      || (ts.isStringLiteral(candidate.name) && candidate.name.text === propertyName))
  );
  return property
    && ts.isPropertyAssignment(property)
    && ts.isStringLiteralLike(property.initializer)
    ? property.initializer.text
    : undefined;
}

function defaultExportName(source: ts.SourceFile): string {
  for (const statement of source.statements) {
    if (
      (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement))
      && ts.getModifiers(statement)?.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword)
    ) {
      return statement.name?.text ?? "default";
    }
    if (ts.isExportAssignment(statement) && !statement.isExportEquals) {
      return ts.isIdentifier(statement.expression) ? statement.expression.text : "default";
    }
  }
  return "default";
}

function defaultExportIsStreaming(source: ts.SourceFile): boolean {
  return source.statements.some((statement) =>
    ts.isFunctionDeclaration(statement)
    && Boolean(statement.asteriskToken)
    && Boolean(ts.getModifiers(statement)?.some((modifier) =>
      modifier.kind === ts.SyntaxKind.DefaultKeyword
    ))
  );
}

function defaultExportUsesPlatformSdk(source: ts.SourceFile): boolean {
  const importsClient = source.statements.some((statement) =>
    ts.isImportDeclaration(statement)
    && ts.isStringLiteral(statement.moduleSpecifier)
    && statement.moduleSpecifier.text === "@osdk/client"
  );
  if (!importsClient) return false;
  const declaration = source.statements.find((statement): statement is ts.FunctionDeclaration =>
    ts.isFunctionDeclaration(statement)
    && Boolean(ts.getModifiers(statement)?.some((modifier) =>
      modifier.kind === ts.SyntaxKind.DefaultKeyword
    ))
  );
  const parameter = declaration?.parameters[0];
  return Boolean(
    parameter?.type
    && ts.isTypeReferenceNode(parameter.type)
    && ts.isIdentifier(parameter.type.typeName)
    && ["Client", "PlatformClient"].includes(parameter.type.typeName.text)
  );
}

function isStreamingTypeScriptDeclaration(node: ts.Node): boolean {
  return (ts.isMethodDeclaration(node) || ts.isFunctionDeclaration(node))
    && Boolean(node.asteriskToken);
}

function declarationName(node: ts.Node): string | undefined {
  if (
    (ts.isMethodDeclaration(node) || ts.isFunctionDeclaration(node))
    && node.name
    && ts.isIdentifier(node.name)
  ) return node.name.text;
  return undefined;
}

function compiledEntrypoint(path: string): string {
  return path.replace(/\.(tsx?|jsx?|mjs)$/i, ".js");
}

async function extractPythonQueries(files: readonly CodeFile[]): Promise<CodeBuildQueryExportResult> {
  if (!files.length) return { queries: [], diagnostics: [] };
  const program = [
    "import ast,json,sys",
    "rows=json.load(sys.stdin)",
    "queries=[]",
    "diagnostics=[]",
    "for row in rows:",
    "  try: tree=ast.parse(row['content'],filename=row['path'])",
    "  except SyntaxError: continue",
    "  for node in ast.walk(tree):",
    "    if not isinstance(node,(ast.FunctionDef,ast.AsyncFunctionDef)): continue",
    "    for decorator in node.decorator_list:",
    "      if not isinstance(decorator,ast.Call): continue",
    "      name=decorator.func.id if isinstance(decorator.func,ast.Name) else (decorator.func.attr if isinstance(decorator.func,ast.Attribute) else '')",
    "      if name != 'function': continue",
    "      for keyword in decorator.keywords:",
    "        if keyword.arg == 'api_name' and isinstance(keyword.value,ast.Constant) and isinstance(keyword.value.value,str):",
    "          streaming=any(isinstance(child,(ast.Yield,ast.YieldFrom)) for child in ast.walk(node))",
    "          query={'apiName':keyword.value.value,'entrypoint':row['path'],'functionName':node.name,'runtime':'python'}",
    "          if streaming: query['streaming']=True",
    "          if any(isinstance(child,ast.Call) and ((isinstance(child.func,ast.Name) and child.func.id=='FoundryClient') or (isinstance(child.func,ast.Attribute) and child.func.attr=='FoundryClient')) for child in ast.walk(node)): query['platformSdk']=True",
    "          queries.append(query)",
    "json.dump({'queries':queries,'diagnostics':diagnostics},sys.stdout)"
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
      resolve({
        queries: [],
        diagnostics: [{ severity: "error", message: `Python query discovery is unavailable: ${error.message}` }]
      });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        resolve({
          queries: [],
          diagnostics: [{ severity: "error", message: `Python query discovery failed: ${stderr.trim() || `exit ${code}`}` }]
        });
        return;
      }
      try {
        const result = JSON.parse(stdout) as CodeBuildQueryExportResult;
        for (const query of result.queries) addQuery([], result.diagnostics, query);
        const valid = result.queries.filter((query) => API_NAME_PATTERN.test(query.apiName));
        resolve({ queries: valid, diagnostics: result.diagnostics });
      } catch {
        resolve({
          queries: [],
          diagnostics: [{ severity: "error", message: "Python query discovery returned an invalid response." }]
        });
      }
    });
    child.stdin.end(JSON.stringify(files.map(({ path, content }) => ({ path, content }))));
  });
}
