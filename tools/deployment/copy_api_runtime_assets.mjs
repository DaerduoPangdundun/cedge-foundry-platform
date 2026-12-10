import {copyFile, mkdir, readFile, readdir} from "node:fs/promises";
import {createHash} from "node:crypto";
import {dirname, isAbsolute, relative, resolve, sep} from "node:path";
import {fileURLToPath} from "node:url";

const sourceDirectory = "apps/api/src/presets/core";
export const PUBLIC_API_RUNTIME_ASSETS = Object.freeze(["drawing_document_worker.py", "drawing_document_requirements.txt", "drawing_document_visual_compare_worker.py",
  "drawing_document_index_worker.py", "drawing_document_index_geometry.py",
  "drawing_document_region_worker.py", "drawing_document_path_proof_worker.py",
  "drawing_document_metadata_worker.py", "cad_visual_raster.py", "cad_visual_geometry.py", "cad_visual_requirements.txt", "cad_preview_png.py",
  "cad_component_review_worker.py", "cad_partition_topology.py", "cad_native_wall_evidence.py"]);
const commerceAssets = [
  "drawing_document_ocr_worker.py",
  "drawing_document_ocr_requirements.txt",
  "drawing_document_ocr_models.json",
  "drawing_document_ocr_language_qualification.json"
];
export const API_RUNTIME_ASSETS = Object.freeze([...PUBLIC_API_RUNTIME_ASSETS, ...commerceAssets]);
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");

/** Fixed capability assets follow both supported API compiler layouts; no directory is deleted. */
export async function copyApiRuntimeAssets({workspaceRoot, target, edition = "commercial"}) {
  if (!new Set(["api", "node"]).has(target)) throw new Error("Runtime asset target must be api or node.");
  if (!new Set(["public", "commercial"]).has(edition)) throw new Error("Runtime asset edition must be public or commercial.");
  const root = resolve(workspaceRoot), output = resolve(root, target === "api" ? "apps/api/dist/presets/core" : "build/apps/api/src/presets/core");
  const confined = relative(root, output);
  if (!confined || isAbsolute(confined) || confined === ".." || confined.startsWith(`..${sep}`)) throw new Error("Runtime assets must stay in the workspace compiler output.");
  await mkdir(output, {recursive: true});
  if (edition === "public" && (await readdir(output)).some((name) => commerceAssets.includes(name))) {
    throw new Error("Public runtime assets require a build output without commercial assets.");
  }
  const copied = [];
  const assets = edition === "public" ? PUBLIC_API_RUNTIME_ASSETS : API_RUNTIME_ASSETS;
  for (const name of assets) {
    const input = resolve(root, sourceDirectory, name), destination = resolve(output, name), bytes = await readFile(input);
    await copyFile(input, destination);
    const written = await readFile(destination);
    if (!bytes.equals(written)) throw new Error(`Runtime asset copy integrity failed: ${name}`);
    copied.push({name, output: relative(root, destination).split(sep).join("/"), bytes: bytes.length, sha256: sha256(bytes)});
  }
  return {target, copied};
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argumentsList = process.argv.slice(2);
  if (argumentsList[0] !== "--target" || (argumentsList.length !== 2
    && (argumentsList.length !== 4 || argumentsList[2] !== "--edition"))) {
    throw new Error("Usage: node tools/deployment/copy_api_runtime_assets.mjs --target api|node [--edition public|commercial]");
  }
  const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
  console.log(JSON.stringify(await copyApiRuntimeAssets({workspaceRoot, target: argumentsList[1], edition: argumentsList[3]})));
}
