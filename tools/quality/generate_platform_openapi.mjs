import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import process from "node:process";
import ts from "typescript";
import { fileURLToPath, pathToFileURL } from "node:url";

const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const routesRoot = resolve(workspaceRoot, "apps/api/src/routes");
const generatedFile = resolve(workspaceRoot, "apps/api/src/http/platform_openapi.generated.ts");
const HTTP_METHODS = new Set(["DELETE", "GET", "PATCH", "POST", "PUT"]);
export const MAX_SCHEMA_UNBOUND_MUTATION_OPERATIONS = 81;
export const MAX_UNRESOLVED_DYNAMIC_PREFIXES = 51;

export function extractRouteOperations(file, source) {
  const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const routeVariables = new Map();
  const operations = [];
  const dynamicPrefixes = [];

  function visitDeclarations(node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const templates = matchRoutePathTemplates(node.initializer);
      if (templates.length) routeVariables.set(node.name.text, templates);
    }
    const dynamicPrefix = dynamicApiPrefix(node);
    if (dynamicPrefix) dynamicPrefixes.push({ file, ...dynamicPrefix });
    ts.forEachChild(node, visitDeclarations);
  }
  visitDeclarations(sourceFile);

  function visitIfStatements(node) {
    if (ts.isIfStatement(node)) {
      const methods = conditionStringComparisons(node.expression, "request.method")
        .filter((method) => HTTP_METHODS.has(method));
      if (methods.length) {
        const requestBinding = requestSchemaBinding(node.thenStatement);
        const paths = new Set([
          ...conditionStringComparisons(node.expression, "url.pathname"),
          ...matchRoutePathTemplates(node.expression),
          ...referencedRouteVariableTemplates(node.expression, routeVariables)
        ]);
        for (const method of methods) {
          for (const path of paths) {
            if (path.startsWith("/api/")) operations.push({
              file,
              method,
              path: openApiPath(path),
              ...(requestBinding ?? {})
            });
          }
        }
      }
    }
    ts.forEachChild(node, visitIfStatements);
  }
  visitIfStatements(sourceFile);
  return { operations: uniqueOperations(operations), dynamicPrefixes: uniqueDynamicPrefixes(dynamicPrefixes) };

  function matchRoutePathTemplates(node) {
    const templates = [];
    function visit(current) {
      if (ts.isCallExpression(current)
        && current.expression.getText(sourceFile) === "matchRoutePath"
        && current.arguments.length >= 2
        && isStringNode(current.arguments[1])) {
        templates.push(current.arguments[1].text);
      }
      ts.forEachChild(current, visit);
    }
    visit(node);
    return templates;
  }

  function dynamicApiPrefix(node) {
    if (!ts.isCallExpression(node) || node.arguments.length < 1 || !isStringNode(node.arguments[0])) return false;
    const expression = node.expression.getText(sourceFile);
    if (!node.arguments[0].text.startsWith("/api/")
      || (!expression.endsWith(".startsWith") && !expression.endsWith(".includes"))) return null;
    return {
      matcher: expression.endsWith(".startsWith") ? "startsWith" : "includes",
      pathPrefix: openApiPath(node.arguments[0].text)
    };
  }

  function conditionStringComparisons(node, expressionText) {
    const values = [];
    function visit(current) {
      if (ts.isBinaryExpression(current)
        && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken].includes(current.operatorToken.kind)) {
        if (current.left.getText(sourceFile) === expressionText && isStringNode(current.right)) values.push(current.right.text);
        if (current.right.getText(sourceFile) === expressionText && isStringNode(current.left)) values.push(current.left.text);
      }
      ts.forEachChild(current, visit);
    }
    visit(node);
    return values;
  }

  function requestSchemaBinding(node) {
    let binding;
    let manualRequestBody = false;
    let boundedBinaryBody = false;
    function visit(current) {
      if (ts.isCallExpression(current)) {
        const name = current.expression.getText(sourceFile);
        if (name === "readJsonBodyWithSchema" && current.arguments.length >= 2) {
          binding = { requestSchema: current.arguments[1].getText(sourceFile) };
        } else if (name === "readJsonBodyWithLimitAndSchema" && current.arguments.length >= 3) {
          binding = {
            requestSchema: current.arguments[2].getText(sourceFile),
            requestBodyLimit: current.arguments[1].getText(sourceFile)
          };
        } else if (["readBody", "readJsonValue", "readJsonValueWithLimit"].includes(name)) {
          manualRequestBody = true;
        } else if (["readBoundedBinaryBody", "readBuffer", "requireMultipartFile"].includes(name)) {
          boundedBinaryBody = true;
        }
      }
      ts.forEachChild(current, visit);
    }
    visit(node);
    return binding
      ?? (boundedBinaryBody ? { boundedBinaryBody: true } : undefined)
      ?? (manualRequestBody ? { manualRequestBody: true } : undefined);
  }
}

export async function buildPlatformOpenApiDocument() {
  const routeFiles = await sourceFiles(routesRoot);
  const operations = [];
  const dynamicPrefixes = [];
  for (const file of routeFiles) {
    const source = await fs.readFile(file, "utf8");
    const extracted = extractRouteOperations(relative(workspaceRoot, file).replaceAll("\\", "/"), source);
    operations.push(...extracted.operations);
    dynamicPrefixes.push(...extracted.dynamicPrefixes);
  }
  operations.push({ file: "apps/api/src/http/platform_openapi.ts", method: "GET", path: "/api/v1/openapi.json" });
  const unique = uniqueOperations(operations).sort((left, right) =>
    left.path.localeCompare(right.path) || left.method.localeCompare(right.method));
  const mutationOperations = unique.filter((operation) => ["DELETE", "PATCH", "POST", "PUT"].includes(operation.method));
  const schemaBoundMutationOperations = mutationOperations.filter((operation) => operation.requestSchema);
  const manualParserMutationOperations = mutationOperations.filter((operation) => operation.manualRequestBody);
  const boundedBinaryMutationOperations = mutationOperations.filter((operation) => operation.boundedBinaryBody);
  const paths = {};
  for (const operation of unique) {
    const method = operation.method.toLowerCase();
    paths[operation.path] ??= {};
    paths[operation.path][method] = {
      operationId: operationId(operation.method, operation.path),
      summary: `${operation.method} ${operation.path}`,
      tags: [routeTag(operation.path)],
      parameters: pathParameters(operation.path),
      responses: {
        200: { description: "Successful response" },
        default: { $ref: "#/components/responses/Error" }
      },
      "x-foundry-source": operation.file,
      "x-foundry-schema-status": operation.requestSchema
        ? "route-and-request-schema"
        : operation.boundedBinaryBody
          ? "route-and-bounded-binary-body"
          : operation.manualRequestBody
            ? "route-and-manual-request-parser"
            : "route-only",
      ...(operation.requestSchema ? {
        "x-foundry-request-schema-binding": operation.requestSchema,
        ...(operation.requestBodyLimit ? { "x-foundry-request-byte-limit-binding": operation.requestBodyLimit } : {})
      } : {})
    };
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "Foundry Platform API",
      version: "v1",
      description: "Generated from executable route predicates. Only method, path, path parameters, and generic error envelopes are asserted; request and success schemas are not fabricated."
    },
    servers: [{ url: "/" }],
    paths,
    components: {
      schemas: {
        Error: {
          type: "object",
          required: ["error"],
          properties: {
            error: { type: "string" },
            code: { type: "string" }
          },
          additionalProperties: true
        }
      },
      responses: {
        Error: {
        description: "Error response",
        content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } }
        }
      }
    },
    "x-foundry-contract-level": "route-inventory",
    "x-foundry-generated-operation-count": unique.length,
    "x-foundry-mutation-operation-count": mutationOperations.length,
    "x-foundry-schema-bound-mutation-operation-count": schemaBoundMutationOperations.length,
    "x-foundry-schema-unbound-mutation-operation-count": mutationOperations.length - schemaBoundMutationOperations.length,
    "x-foundry-manual-request-parser-mutation-operation-count": manualParserMutationOperations.length,
    "x-foundry-bounded-binary-mutation-operation-count": boundedBinaryMutationOperations.length,
    "x-foundry-unresolved-dynamic-prefix-count": uniqueDynamicPrefixes(dynamicPrefixes).length,
    "x-foundry-unresolved-dynamic-prefixes": uniqueDynamicPrefixes(dynamicPrefixes)
  };
}

export function generatedModule(document) {
  const canonical = `${JSON.stringify(document, null, 2)}\n`;
  const digest = createHash("sha256").update(canonical).digest("hex");
  return `// Generated by tools/quality/generate_platform_openapi.mjs. Do not edit.\n`
    + `export const PLATFORM_OPENAPI_SHA256 = ${JSON.stringify(digest)} as const;\n`
    + `export const PLATFORM_OPENAPI_DOCUMENT = ${canonical.trimEnd()} as const;\n`;
}

export function openApiCoverageErrors(document) {
  const errors = [];
  const schemaUnbound = Number(document["x-foundry-schema-unbound-mutation-operation-count"]);
  const dynamicPrefixes = Number(document["x-foundry-unresolved-dynamic-prefix-count"]);
  if (!Number.isInteger(schemaUnbound) || schemaUnbound > MAX_SCHEMA_UNBOUND_MUTATION_OPERATIONS) {
    errors.push(`OpenAPI schema-unbound mutation operations must not exceed ${MAX_SCHEMA_UNBOUND_MUTATION_OPERATIONS}; received ${schemaUnbound}`);
  }
  if (!Number.isInteger(dynamicPrefixes) || dynamicPrefixes > MAX_UNRESOLVED_DYNAMIC_PREFIXES) {
    errors.push(`OpenAPI unresolved dynamic prefixes must not exceed ${MAX_UNRESOLVED_DYNAMIC_PREFIXES}; received ${dynamicPrefixes}`);
  }
  return errors;
}

async function sourceFiles(root) {
  const files = [];
  async function visit(directory) {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      const path = resolve(directory, entry.name);
      if (entry.isDirectory()) await visit(path);
      else if (entry.name.endsWith(".ts")
        && !entry.name.endsWith(".test.ts")
        && !entry.name.toLowerCase().includes("simulation")) files.push(path);
    }
  }
  await visit(root);
  return files.sort();
}

function referencedRouteVariableTemplates(condition, routeVariables) {
  const templates = [];
  function visit(node) {
    if (ts.isIdentifier(node) && routeVariables.has(node.text)) templates.push(...routeVariables.get(node.text));
    ts.forEachChild(node, visit);
  }
  visit(condition);
  return templates;
}

function isStringNode(node) {
  return ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);
}

function openApiPath(path) {
  return `/api/v1${path.slice(4)}`.replace(/:([A-Za-z_][A-Za-z0-9_]*)/gu, "{$1}");
}

function uniqueOperations(operations) {
  const unique = new Map();
  for (const operation of operations) {
    const key = `${operation.method} ${operation.path}`;
    const current = unique.get(key);
    if (!current || (!current.requestSchema && operation.requestSchema)) unique.set(key, operation);
  }
  return [...unique.values()];
}

function uniqueDynamicPrefixes(prefixes) {
  return [...new Map(prefixes.map((prefix) => [
    `${prefix.file} ${prefix.matcher} ${prefix.pathPrefix}`,
    prefix
  ])).values()].sort((left, right) =>
    left.pathPrefix.localeCompare(right.pathPrefix)
    || left.file.localeCompare(right.file)
    || left.matcher.localeCompare(right.matcher));
}

function routeTag(path) {
  return path.split("/").filter(Boolean)[2] ?? "platform";
}

function pathParameters(path) {
  return [...path.matchAll(/\{([^}]+)\}/gu)].map((match) => ({
    name: match[1],
    in: "path",
    required: true,
    schema: { type: "string" }
  }));
}

function operationId(method, path) {
  const stem = path.replace(/^\/api\/v1\/?/u, "").replace(/[^A-Za-z0-9]+/gu, "_").replace(/^_|_$/gu, "");
  return `${method.toLowerCase()}_${stem || "root"}`;
}

async function main() {
  const document = await buildPlatformOpenApiDocument();
  const coverageErrors = openApiCoverageErrors(document);
  if (coverageErrors.length) {
    console.error(coverageErrors.join("\n"));
    process.exitCode = 1;
    return;
  }
  const output = generatedModule(document);
  if (process.argv.includes("--check")) {
    const current = await fs.readFile(generatedFile, "utf8").catch(() => "");
    if (current !== output) {
      console.error("Generated OpenAPI route inventory is stale. Run: node tools/quality/generate_platform_openapi.mjs");
      process.exitCode = 1;
      return;
    }
    console.log(`OpenAPI route inventory is current (${document["x-foundry-generated-operation-count"]} operations, ${document["x-foundry-unresolved-dynamic-prefix-count"]} dynamic prefixes disclosed).`);
    return;
  }
  await fs.writeFile(generatedFile, output, "utf8");
  console.log(`Generated ${relative(workspaceRoot, generatedFile)} with ${document["x-foundry-generated-operation-count"]} operations.`);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) await main();
