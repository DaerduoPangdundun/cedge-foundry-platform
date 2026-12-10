import {createHash} from "node:crypto";
import {mkdir, readFile, readdir, lstat, realpath, writeFile} from "node:fs/promises";
import {dirname, relative, resolve, sep, isAbsolute} from "node:path";
import {fileURLToPath, pathToFileURL} from "node:url";
import {createRequire} from "node:module";
import {builtinModules} from "node:module";
import ts from "typescript";

const aliases = new Map([
  ["#shared/http-response", "packages/shared/src/http_response.js"],
  ["#shared/cad-drawing-repair-limits", "packages/shared/src/cad_drawing_repair_limits.js"],
  ["#shared/cad-imported-step-frame", "packages/shared/src/cad_imported_step_frame.js"],
  ["#shared/cad-model-preview", "packages/shared/src/cad_model_preview.js"],
  ["#shared/cad-profile", "packages/shared/src/cad_profile.js"],
  ["#shared/cad-revolution", "packages/shared/src/cad_revolution.js"],
  ["#shared/projects", "packages/shared/src/projects.js"],
  ["#shared/data-connection", "packages/shared/src/data_connection.js"],
  ["#connectors", "packages/connectors/src/index.js"],
  ["#drawing-document-engine", "packages/drawing-document-engine/src/index.js"]
]);
const enginePrefix = "packages/drawing-document-engine/src/";
const nativeEngineAssetNames = ["drawing_document_worker.py", "drawing_document_region_worker.py",
  "drawing_document_page_display_worker.py", "drawing_document_comparison_display_worker.py", "drawing_document_comparison_batch_display_worker.py",
  "drawing_document_visual_compare_worker.py", "drawing_document_index_worker.py", "drawing_document_index_geometry.py"];
const commercialEngineAssetNames = [...nativeEngineAssetNames, "drawing_document_ocr_worker.py",
  "drawing_document_ocr_models.json", "drawing_document_ocr_language_qualification.json"];
const privatePdfMember = /(?:\/pdf\/(?:commercial_ocr|workbench)\.js$|\/drawing-document-engine\/src\/(?:index|engine|runtime|ocr_\w+)\.js$)/u;
const MAX_PACKAGE_FILES = 4096, MAX_PACKAGE_BYTES = 32 * 1024 * 1024;
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const require = createRequire(import.meta.url);
// Only the CAD service's reviewed runtime dependencies may enter a release.
// Ranges in npm metadata do not widen this exact installed-version contract.
export const CAD_RUNTIME_DEPENDENCIES=Object.freeze({
  zod:"4.4.3",three:"0.184.0",
  "@modelcontextprotocol/server":"2.4.0","@modelcontextprotocol/node":"2.1.2","@modelcontextprotocol/core":"2.4.0",
  hono:"4.13.16","@hono/node-server":"2.1.6",busboy:"1.6.0",streamsearch:"1.1.0"
});
const builtins=new Set(builtinModules.flatMap(name=>[name,name.startsWith("node:")?name:`node:${name}`]));
const threeFiles=["package.json","LICENSE","build/three.module.js","build/three.core.js","build/three.cjs","examples/jsm/controls/OrbitControls.js"];

/** Packages generated distribution files into a fresh immutable directory.
 * It never removes an existing release or builds/mutates the source tree. */
export async function packageCadRuntime(options = {}) {
  const edition = options.edition ?? "commercial";
  if (edition !== "commercial" && edition !== "public") throw new Error("The CAD runtime edition must be commercial or public.");
  const publicEdition = edition === "public";
  const engineAssetNames = publicEdition ? nativeEngineAssetNames : commercialEngineAssetNames;
  const engineEntry = publicEdition ? "native_exports.js" : "index.js";
  const runtimeAliases = new Map(aliases).set("#drawing-document-engine", enginePrefix + engineEntry);
  const sourceRoot = resolve(options.sourceRoot ?? "dist"), outputRoot = resolve(options.outputRoot ?? "dist-cad-runtime");
  const runtimeRoot = resolve(outputRoot, "apps/connectors/dist");
  const entry = publicEdition ? "apps/connectors/src/vendors/cad_takeoff/server_native.js" : "apps/connectors/src/vendors/cad_takeoff/server.js";
  const packageJsonPath = resolve(options.packageJsonPath ?? "package.json");
  if (sourceRoot === outputRoot || !outputRoot.endsWith(`${sep}dist-cad-runtime`)
    || isInside(sourceRoot, outputRoot) || isInside(outputRoot, sourceRoot))
    throw new Error("CAD runtime output must be a fresh, distinct dist-cad-runtime directory outside the compiler tree.");
  try {await lstat(outputRoot); throw new Error("CAD runtime output already exists; use a new immutable release directory.");}
  catch (error) {if (error.code !== "ENOENT") throw error;}
  const sourcePackageJson = await regularBytes(packageJsonPath);
  const packageJson = JSON.parse(sourcePackageJson.toString("utf8"));
  if (packageJson.type !== "module") throw new Error("CAD runtime requires an explicit ESM package boundary.");
  if (publicEdition) {
    packageJson.imports = {...packageJson.imports, "#drawing-document-engine": "./dist/" + enginePrefix + engineEntry};
    packageJson.scripts = {...packageJson.scripts, "start:cad-takeoff": "node dist/" + entry};
  }
  const packageJsonBytes = publicEdition ? Buffer.from(JSON.stringify(packageJson, null, 2) + "\n") : sourcePackageJson;
  const overrides=options.dependencyRoots??{};
  if(!overrides||typeof overrides!=="object"||Array.isArray(overrides)||Object.keys(overrides).some(name=>!Object.hasOwn(CAD_RUNTIME_DEPENDENCIES,name)))
    throw new Error("CAD dependency roots must name only exact approved runtime packages.");
  const applicationRequire=createRequire(pathToFileURL(packageJsonPath));
  await mkdir(dirname(outputRoot), {recursive: true}); await mkdir(outputRoot);
  const queued = [entry], visited = new Set(), packaged = [], outputs = new Set();
  let packageBytes = 0, needsEngine = false, needsZod = false;
  const externalRequests=[],dependencies=new Map(),dependencyQueue=[],dependencyFiles=new Set();
  async function put(path, bytes) {
    if (outputs.has(path)) throw new Error(`Duplicate CAD runtime output ${path}.`);
    if (packaged.length + 1 > MAX_PACKAGE_FILES || packageBytes + bytes.length > MAX_PACKAGE_BYTES)
      throw new Error("CAD runtime package exceeds its fixed file/byte budget.");
    const output = resolveInside(runtimeRoot, path);
    await mkdir(dirname(output), {recursive: true}); await writeFile(output, bytes, {flag: "wx"});
    outputs.add(path); packageBytes += bytes.length;
    packaged.push({path: path.replaceAll("\\", "/"), bytes: bytes.length, sha256: hash(bytes)});
  }
  while (queued.length) {
    const path = queued.shift(); if (!path || visited.has(path)) continue; visited.add(path);
    if (publicEdition && privatePdfMember.test(path.replaceAll("\\", "/"))) {
      throw new Error(`Private PDF module cannot be included in a public CAD runtime: ${path}.`);
    }
    const original = await regularBytes(resolveInside(sourceRoot, path));
    if (!/\.(?:js|json)$/u.test(path)) throw new Error(`Unsupported generated runtime member ${path}.`);
    const source = original.toString("utf8").replace(/^\/\/# sourceMappingURL=.*(?:\r?\n)?$/gmu, "");
    await put(path, Buffer.from(source));
    if (path.replaceAll("\\", "/").startsWith(enginePrefix)) needsEngine = true;
    for (const specifier of path.endsWith(".js")?moduleSpecifiers(source,path):[]) {
      if(approvedPackageName(specifier)){externalRequests.push({specifier});continue;}
      const dependency = resolveDependency(sourceRoot, path, specifier, runtimeAliases);
      if (dependency && !visited.has(dependency)) queued.push(dependency);
    }
  }
  if (needsEngine) {
    // This portable module declares a bundle; it never initializes an API,
    // service, PDF document or native child when imported by the packager.
    const bundleEntry = publicEdition ? "native_runtime.js" : "runtime.js";
    const {DRAWING_DOCUMENT_ENGINE_BUNDLE: bundle} = await import(pathToFileURL(resolveInside(sourceRoot, enginePrefix + bundleEntry)).href);
    if (bundle?.schemaVersion !== "drawing-document-engine-bundle.v1" || !bundle.assets
      || Object.keys(bundle.assets).length !== engineAssetNames.length
      || Object.keys(bundle.assets).some(name => !engineAssetNames.includes(name)))
      throw new Error("The shared PDF engine omitted its exact fixed asset bundle.");
    const assetRoot = resolve(options.engineAssetRoot ?? fileURLToPath(new URL("../../../packages/drawing-document-engine/src/assets/", import.meta.url)));
    for (const name of engineAssetNames) {
      const expected = bundle.assets[name], bytes = await regularBytes(resolveInside(assetRoot, name));
      if (!expected || !/^[a-f0-9]{64}$/u.test(expected.sha256) || expected.sizeBytes !== bytes.length || hash(bytes) !== expected.sha256)
        throw new Error(`The shared PDF engine asset failed its bundle seal: ${name}.`);
      await put(enginePrefix + "assets/" + name, bytes);
    }
    await put(enginePrefix + "assets/bundle.json", Buffer.from(JSON.stringify(bundle, null, 2) + "\n"));
  }
  async function dependencyFile(dependency,path){
    const key=`${dependency.name}/${path}`;if(dependencyFiles.has(key))return;
    const full=resolveInside(dependency.root,path),actual=await realpath(full);
    if(!isInside(dependency.root,actual))throw new Error("Runtime dependency member escapes its reviewed package root.");
    const bytes=await regularBytes(full);await put(`node_modules/${dependency.name}/${path}`,bytes);dependencyFiles.add(key);
    dependency.fileCount++;dependency.bytes+=bytes.length;
    if(/\.(?:mjs|cjs|js)$/u.test(path))for(const specifier of moduleSpecifiers(bytes.toString("utf8"),`${dependency.name}/${path}`))dependencyQueue.push({specifier,importer:dependency,path});
  }
  async function loadDependency(name,importer){
    const selected=overrides[name]??(name==="zod"?options.zodRoot:undefined);
    const root=await realpath(resolve(selected??await installedPackageRoot(name,importer?createRequire(pathToFileURL(resolve(importer.root,"package.json"))):applicationRequire)));
    const metadataBytes=await regularBytes(resolveInside(root,"package.json")),metadata=JSON.parse(metadataBytes.toString("utf8"));
    if(metadata.name!==name||metadata.version!==CAD_RUNTIME_DEPENDENCIES[name])throw new Error(name==="zod"?"The PDF runtime requires the fixed Zod 4.4.3 dependency.":`CAD runtime requires fixed ${name} ${CAD_RUNTIME_DEPENDENCIES[name]}.`);
    const old=dependencies.get(name);
    if(old){if(old.root!==root||old.packageJsonSha256!==hash(metadataBytes))throw new Error(`Conflicting installed runtime dependency ${name}.`);return old;}
    for(const child of Object.keys(metadata.dependencies??{}))if(!Object.hasOwn(CAD_RUNTIME_DEPENDENCIES,child))throw new Error(`Unreviewed runtime dependency ${child} declared by ${name}.`);
    const dependency={name,version:metadata.version,root,metadata,packageJsonSha256:hash(metadataBytes),fileCount:0,bytes:0,entries:new Set()};dependencies.set(name,dependency);
    await dependencyFile(dependency,"package.json");
    if(name==="three")for(const path of threeFiles.filter(path=>path!=="package.json"))await dependencyFile(dependency,path);
    else{
      const licenses=(await readdir(root,{withFileTypes:true})).filter(item=>item.isFile()&&/^(?:LICENSE|COPYING)(?:[.-].*)?$/iu.test(item.name)).map(item=>item.name);
      if(name!=="zod"&&!licenses.length)throw new Error(`Runtime dependency ${name} omitted its license file.`);
      for(const path of licenses)await dependencyFile(dependency,path);
    }
    if(name==="zod")needsZod=true;
    return dependency;
  }
  async function enqueueExternal(specifier,importer){
    const name=approvedPackageName(specifier);if(!name)throw new Error(`Unsupported external runtime dependency ${specifier}.`);
    const dependency=await loadDependency(name,importer),subpath=specifier===name?".":"."+specifier.slice(name.length);
    const target=packageExport(dependency.metadata,subpath);
    if(dependency.name==="three"&&!threeFiles.includes(target))throw new Error(`Unreviewed Three.js runtime entry ${specifier}.`);
    dependency.entries.add(specifier);dependencyQueue.push({dependency,path:target});
  }
  for(const request of externalRequests)await enqueueExternal(request.specifier);
  while(dependencyQueue.length){
    const request=dependencyQueue.shift();
    if(request.dependency){await dependencyFile(request.dependency,request.path);continue;}
    if(builtins.has(request.specifier))continue;
    if(request.specifier.startsWith(".")){
      const from=resolve(request.importer.root,request.path);
      const target=createRequire(pathToFileURL(from)).resolve(request.specifier);
      const path=relative(request.importer.root,target).replaceAll("\\","/");
      if(request.importer.name==="three"&&!threeFiles.includes(path))throw new Error(`Unreviewed Three.js runtime member ${path}.`);
      await dependencyFile(request.importer,path);
    }else await enqueueExternal(request.specifier,request.importer);
  }
  packaged.sort((left, right) => left.path.localeCompare(right.path));
  const outputPackageJson = resolve(outputRoot, "apps/connectors/package.json");
  await writeFile(outputPackageJson, packageJsonBytes, {flag: "wx"});
  const manifest = {kind: "foundry_cad_connector_runtime_files", entry, fileCount: packaged.length,
    packageJson: {path: "apps/connectors/package.json", bytes: packageJsonBytes.length, sha256: hash(packageJsonBytes)},
    dependencies:[...dependencies.values()].map(({name,version,packageJsonSha256,fileCount,bytes,entries})=>({name,version,packageJsonSha256,fileCount,bytes,entries:[...entries].sort()})).sort((a,b)=>a.name.localeCompare(b.name)),files: packaged};
  await writeFile(resolve(outputRoot, "cad-runtime-files.json"), JSON.stringify(manifest, null, 2) + "\n", {flag: "wx"});
  return {manifest, packageBytes, includesPdfEngine: needsEngine, includesZod: needsZod};
}

function approvedPackageName(specifier){
  const name=specifier.startsWith("@")?specifier.split("/").slice(0,2).join("/"):specifier.split("/")[0];
  return Object.hasOwn(CAD_RUNTIME_DEPENDENCIES,name)?name:undefined;
}
async function installedPackageRoot(name,resolver){
  let path;try{path=resolver.resolve(name);}catch{try{path=require.resolve(name);}catch{throw new Error(`Approved CAD runtime dependency ${name} is not installed.`);}}
  let directory=dirname(path);
  for(let i=0;i<16;i++){
    try{const meta=JSON.parse((await regularBytes(resolve(directory,"package.json"))).toString("utf8"));if(meta.name===name)return directory;}catch{}
    const parent=dirname(directory);if(parent===directory)break;directory=parent;
  }
  throw new Error(`Approved CAD runtime dependency ${name} has no matching package boundary.`);
}
function packageExport(metadata,subpath){
  const entries=metadata.exports;
  let value,captured;
  if(entries&&typeof entries==="object"&&!Array.isArray(entries)&&Object.keys(entries).some(key=>key.startsWith("."))){
    value=entries[subpath];
    if(value===undefined)for(const [pattern,entry] of Object.entries(entries)){
      const star=pattern.indexOf("*");if(star<0||pattern.indexOf("*",star+1)>=0)continue;
      const prefix=pattern.slice(0,star),suffix=pattern.slice(star+1);
      if(subpath.startsWith(prefix)&&subpath.endsWith(suffix)){value=entry;captured=subpath.slice(prefix.length,suffix?subpath.length-suffix.length:undefined);break;}
    }
  }
  else if(subpath===".")value=entries??metadata.module??metadata.main??"./index.js";
  const choose=entry=>{
    if(typeof entry==="string")return entry;
    if(entry&&typeof entry==="object"&&!Array.isArray(entry))for(const [condition,child] of Object.entries(entry))if(["node","import","default"].includes(condition)){const found=choose(child);if(found)return found;}
    return undefined;
  };
  let target=choose(value);if(target&&captured!==undefined)target=target.replaceAll("*",captured);
  if(!target||!target.startsWith("./")||! /\.(?:js|mjs|cjs|json)$/u.test(target))throw new Error(`Unreviewed runtime export ${metadata.name}${subpath==="."?"":subpath.slice(1)}.`);
  return target.slice(2);
}

function moduleSpecifiers(source,path="runtime.mjs"){
  // Use the existing build-time TypeScript parser: regex scanning misreads
  // comments, JavaScript regular expressions and HTML templates as imports.
  const parsed=ts.createSourceFile("runtime.mjs",source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS),values=new Set();
  if(parsed.parseDiagnostics.length)throw new Error(`Generated CAD runtime JavaScript is invalid: ${path}.`);
  const add=node=>{if(node&&ts.isStringLiteralLike(node))values.add(node.text);};
  const visit=node=>{
    if(ts.isImportDeclaration(node)||ts.isExportDeclaration(node))add(node.moduleSpecifier);
    else if(ts.isCallExpression(node)){
      const expression=node.expression;
      if(expression.kind===ts.SyntaxKind.ImportKeyword||ts.isIdentifier(expression)&&/^(?:__)?require\d*$/u.test(expression.text)
        ||ts.isPropertyAccessExpression(expression)&&expression.name.text==="resolve"&&ts.isIdentifier(expression.expression)&&expression.expression.text==="require")add(node.arguments[0]);
    }
    ts.forEachChild(node,visit);
  };visit(parsed);
  return values;
}

function resolveDependency(root, importer, specifier, runtimeAliases) {
  if (builtins.has(specifier)) return undefined;
  const alias = runtimeAliases.get(specifier);
  if (alias) return alias;
  if (!specifier.startsWith(".")) {
    throw new Error(`Unsupported external runtime dependency ${specifier} imported by ${importer}.`);
  }
  return relative(root, resolve(dirname(resolve(root, importer)), specifier)).replaceAll("\\", "/");
}

function isInside(root, path) {
  const part = relative(root, path);
  return part !== "" && part !== ".." && !part.startsWith(`..${sep}`) && !isAbsolute(part);
}

function resolveInside(root, relativePath) {
  const fullPath = resolve(root, relativePath);
  const prefix = `${root}${sep}`;
  if (fullPath !== root && !fullPath.startsWith(prefix)) {
    throw new Error(`Path escapes CAD runtime root: ${relativePath}`);
  }
  return fullPath;
}

async function regularBytes(path) {
  const info = await lstat(path);
  if (!info.isFile() || info.isSymbolicLink()) throw new Error("Runtime inputs must be regular files.");
  return readFile(path);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const result = await packageCadRuntime({sourceRoot: process.argv[2], outputRoot: process.argv[3], edition: process.argv[4]});
  console.log(`Packaged ${result.manifest.fileCount} sealed CAD/PDF runtime files.`);
}
