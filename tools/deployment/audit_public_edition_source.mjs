import { readFileSync, existsSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import ts from "typescript";

const sourceExtension = /\.[cm]?[jt]sx?$/u;
const sourceCandidates = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];
const packageScope = "@foundry-platform/";
const sourceExtensionsByOutput = new Map([
  [".js", [".ts", ".tsx"]], [".jsx", [".tsx"]], [".mjs", [".mts"]], [".cjs", [".cts"]]
]);

function normalize(file) {
  return file.replaceAll("\\", "/");
}

function isWithin(name, prefix) {
  return name === prefix || name.startsWith(prefix + "/");
}

function sourceVariant(file) {
  return file.replace(/\/dist\//u, "/src/").replace(/\.d\.[cm]?ts$/u, ".ts");
}

function localSourcePath(target) {
  const candidate = normalize(target);
  const priority = candidate.includes("/dist/") ? [sourceVariant(candidate), candidate] : [candidate];
  return priority.flatMap(file => {
    const stem = file.replace(/\.[cm]?[jt]sx?$/u, "");
    const preferred = sourceExtensionsByOutput.get(path.extname(file)) ?? [];
    return [...preferred.map(extension => stem + extension), file, ...sourceCandidates.map(extension => stem + extension),
      ...sourceCandidates.map(extension => `${file}/index${extension}`)];
  })
    .find(file => existsSync(file) && statSync(file).isFile());
}

function aliasTargets(paths, specifier) {
  if (paths[specifier]) return paths[specifier];
  for (const [alias, targets] of Object.entries(paths)) {
    const wildcard = alias.indexOf("*");
    if (wildcard < 0) continue;
    const prefix = alias.slice(0, wildcard);
    const suffix = alias.slice(wildcard + 1);
    if (specifier.startsWith(prefix) && specifier.endsWith(suffix)) {
      const match = specifier.slice(prefix.length, specifier.length - suffix.length);
      return targets.map(target => target.replace("*", match));
    }
  }
  return undefined;
}

function packageTargets(root, specifier) {
  if (!specifier.startsWith(packageScope)) return undefined;
  const [name, ...segments] = specifier.slice(packageScope.length).split("/");
  const packageDir = path.join(root, "packages", name);
  const manifestFile = path.join(packageDir, "package.json");
  if (!existsSync(manifestFile)) return [];
  const manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
  const subpath = segments.length ? "./" + segments.join("/") : ".";
  const mapping = manifest.exports?.[subpath];
  const target = typeof mapping === "string" ? mapping : mapping?.types ?? mapping?.default ?? mapping?.import;
  const entry = target ?? (subpath === "." ? manifest.types ?? manifest.main : undefined);
  return entry ? [path.resolve(packageDir, entry)] : [];
}

function packageImportTargets(root, file, specifier, manifests) {
  if (!specifier.startsWith("#")) return undefined;
  let directory = path.dirname(file);
  while (isWithin(normalize(directory), normalize(root))) {
    if (!manifests.has(directory)) {
      const manifestFile = path.join(directory, "package.json");
      manifests.set(directory, existsSync(manifestFile) ? JSON.parse(readFileSync(manifestFile, "utf8")) : null);
    }
    const manifest = manifests.get(directory);
    if (manifest) {
      const mapping = manifest.imports?.[specifier];
      const target = typeof mapping === "string" ? mapping : mapping?.types ?? mapping?.default ?? mapping?.import;
      if (!target) return [];
      return target.startsWith(".") ? [path.resolve(directory, target)] : packageTargets(root, target);
    }
    const parent = path.dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  return undefined;
}

function sourceSpecifiers(file) {
  const text = readFileSync(file, "utf8");
  const parsed = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const specifiers = new Set();
  const computedImports = [];
  function visit(node) {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier
      && ts.isStringLiteralLike(node.moduleSpecifier)) {
      specifiers.add(node.moduleSpecifier.text);
    }
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)
      && ts.isStringLiteralLike(node.argument.literal)) {
      specifiers.add(node.argument.literal.text);
    }
    if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)
      && node.moduleReference.expression && ts.isStringLiteralLike(node.moduleReference.expression)) {
      specifiers.add(node.moduleReference.expression.text);
    }
    if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword
      || (ts.isIdentifier(node.expression) && node.expression.text === "require"))) {
      const [first] = node.arguments;
      if (first && ts.isStringLiteralLike(first)) specifiers.add(first.text);
      else computedImports.push(parsed.getLineAndCharacterOfPosition(node.getStart(parsed)).line + 1);
    }
    ts.forEachChild(node, visit);
  }
  visit(parsed);
  return { specifiers, computedImports };
}

export function auditPublicEditionSource({ root, project, entries, excluded, listFiles = false }) {
  const projectFile = path.resolve(root, project);
  const { config, error } = ts.readConfigFile(projectFile, ts.sys.readFile);
  if (error) throw new Error(ts.flattenDiagnosticMessageText(error.messageText, "\n"));
  const options = ts.parseJsonConfigFileContent(config, ts.sys, path.dirname(projectFile), undefined, projectFile).options;
  const excludes = excluded.map(prefix => normalize(prefix).replace(/\/$/u, ""));
  const visited = new Set();
  const importedExcluded = [];
  const unresolved = [];
  const computedImports = [];
  const manifests = new Map();
  const queue = entries.map(entry => ({ source: "<entry>", specifier: entry, targets: [path.resolve(root, entry)] }));

  for (let index = 0; index < queue.length; index++) {
    const { source, specifier, targets } = queue[index];
    const target = targets.map(localSourcePath).find(Boolean);
    const relativeTargets = (target ? [target] : targets).map(file => normalize(path.relative(root, file)));
    const denied = relativeTargets.find(file => file === ".." || file.startsWith("../")
      || excludes.some(prefix => isWithin(file, prefix)));
    if (denied) {
      importedExcluded.push({ source, specifier, target: denied });
      continue;
    }
    if (!target) {
      unresolved.push({ source, specifier });
      continue;
    }
    if (visited.has(target)) continue;
    visited.add(target);
    if (!sourceExtension.test(target)) continue;
    const { specifiers, computedImports: computed } = sourceSpecifiers(target);
    const relative = relativeTargets[0];
    computedImports.push(...computed.map(line => ({ source: relative, line })));
    for (const imported of specifiers) {
      const aliases = aliasTargets(options.paths ?? {}, imported);
      const candidates = imported.startsWith(".") ? [path.resolve(path.dirname(target), imported)]
        : aliases ? aliases.map(value => path.resolve(options.baseUrl ?? root, value))
        : packageImportTargets(root, target, imported, manifests) ?? packageTargets(root, imported);
      if (candidates || imported.startsWith("#")) {
        queue.push({ source: relative, specifier: imported, targets: candidates ?? [] });
      }
    }
  }

  return {
    entries, visited: visited.size, importedExcluded, unresolved, computedImports,
    ...(listFiles ? { files: [...visited].map(file => normalize(path.relative(root, file))).sort() } : {})
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: {
    root: { type: "string", default: "." },
    project: { type: "string" },
    entry: { type: "string", multiple: true, default: [] },
    exclude: { type: "string", multiple: true, default: [] },
    "list-files": { type: "boolean", default: false },
    "reject-computed-imports": { type: "boolean", default: false }
  } });
  if (!values.project || !values.entry.length) {
    throw new Error("Pass --project and one or more --entry paths from the repository root.");
  }
  const result = auditPublicEditionSource({
    root: path.resolve(values.root), project: values.project, entries: values.entry, excluded: values.exclude,
    listFiles: values["list-files"]
  });
  console.log(JSON.stringify(result, null, 2));
  if (result.importedExcluded.length || result.unresolved.length
    || (values["reject-computed-imports"] && result.computedImports.length)) process.exitCode = 1;
}
