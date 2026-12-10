import {createHash} from "node:crypto";
import {readFile, readdir} from "node:fs/promises";
import {fileURLToPath} from "node:url";

const freeze = <T extends object>(value: T): Readonly<T> => {
  for (const child of Object.values(value)) if (child && typeof child === "object") freeze(child);
  return Object.freeze(value);
};
export const DRAWING_DOCUMENT_ENGINE_BUNDLE = freeze({
  schemaVersion: "drawing-document-engine-bundle.v1", version: "0.1.1",
  python: {pymupdf: "1.27.2.3", pillow: "12.3.0"},
  indexParserProfile: "pymupdf:1.27.2.3:513fdb1fa8c856934c6c215fdf086f3a338d2c4179a20b13725354c632603e62",
  assets: {
    "drawing_document_page_display_worker.py": {sha256: "5a1c34ca03bafa081f2f8220b2fcbf45f1e120d7b7863a2a439562fef940955f", sizeBytes: 3126},
    "drawing_document_comparison_batch_display_worker.py": {sha256: "d965aff6701085825cb6fa5e43f4b991d5aaa55291a6b4aaf5114041d003827a", sizeBytes: 20585},
    "drawing_document_comparison_display_worker.py": {sha256: "fc50e61961b7ad313b1d36997beb0c035c5ace093988fe709f8eba57b27336b7", sizeBytes: 3067},
    "drawing_document_worker.py": {sha256: "6d0fb71fce60ee63a4bbe949cb6ec6e8b3bcae25b22636106e54186f1a8897e1", sizeBytes: 14859},
    "drawing_document_region_worker.py": {sha256: "0061e06bb94b95e96b27fe8af5cc513306c6750a148d5c4de090b20ed31888c6", sizeBytes: 14757},
    "drawing_document_visual_compare_worker.py": {sha256: "9182a32fda9ddf7f07bcb7b400563205d73082dd1861b26e64ddf596f9bb2bdf", sizeBytes: 21405},
    "drawing_document_index_worker.py": {sha256: "b7a41ea78215f31060dcb3daf490fd05eefe04242558026dc75e949c727ac0ce", sizeBytes: 33639},
    "drawing_document_index_geometry.py": {sha256: "194aea143513cdec332781c4954e213ba5b6d98dbc6a9733accf3833f770451e", sizeBytes: 5469}
  }
} as const);
export type DrawingDocumentOperation = "inspect" | "page" | "region" | "index" | "compare_visual" | "page_region_display" | "comparison_region_display" | "comparison_region_batch_display";
export interface DrawingDocumentWorkerRuntime {pythonExecutable: string; memoryLimitMiB: number}
export interface DrawingDocumentEngineConfiguration {pythonExecutable?: string; memoryLimitMiB?: number}

export function resolveDrawingDocumentRuntime(config: DrawingDocumentEngineConfiguration): DrawingDocumentWorkerRuntime {
  const memoryLimitMiB = config.memoryLimitMiB ?? 192;
  if (!Number.isInteger(memoryLimitMiB) || memoryLimitMiB < 128 || memoryLimitMiB > 512)
    throw new Error("PDF engine memoryLimitMiB must be an integer between 128 and 512.");
  const pythonExecutable = config.pythonExecutable ?? (process.platform === "win32" ? "python" : "python3");
  if (typeof pythonExecutable !== "string" || !pythonExecutable.trim() || pythonExecutable.includes("\0"))
    throw new Error("PDF engine requires a configured Python executable.");
  return Object.freeze({pythonExecutable, memoryLimitMiB});
}

/** -B prevents writes, but Python may still read an existing bytecode cache.
 * Only the sealed source files are part of this bundle's executable assets. */
export async function assertNoDrawingDocumentBytecode(directory: URL): Promise<void> {
  const entries = await readdir(directory, {withFileTypes: true});
  if (entries.some(e => /\.py[co]$/u.test(e.name))) throw new Error("Unsealed PDF engine bytecode is not part of the fixed asset bundle.");
  if (entries.some(e => e.name === "__pycache__")) {
    const cache = await readdir(new URL("__pycache__/", directory));
    if (cache.length) throw new Error("Unsealed PDF engine bytecode is not part of the fixed asset bundle.");
  }
}

/** Verify the actual fixed script and every adjacent imported Python asset. */
export async function workerAssetPath(operation: DrawingDocumentOperation): Promise<string> {
  await assertNoDrawingDocumentBytecode(new URL("./assets/", import.meta.url));
  const worker = operation === "index" ? "drawing_document_index_worker.py"
    : operation === "page_region_display" ? "drawing_document_page_display_worker.py"
    : operation === "comparison_region_display" ? "drawing_document_comparison_display_worker.py"
    : operation === "comparison_region_batch_display" ? "drawing_document_comparison_batch_display_worker.py"
    : operation === "region" ? "drawing_document_region_worker.py"
    : operation === "compare_visual" ? "drawing_document_visual_compare_worker.py" : "drawing_document_worker.py";
  const names = operation === "index" ? [worker, "drawing_document_index_geometry.py"] as const
    : operation === "page_region_display" ? [worker, "drawing_document_region_worker.py"] as const
    : operation === "comparison_region_display" || operation === "comparison_region_batch_display"
      ? [worker, "drawing_document_visual_compare_worker.py", "drawing_document_worker.py"] as const
    : operation === "compare_visual" ? [worker, "drawing_document_worker.py"] as const : [worker] as const;
  for (const name of names) {
    const expected = DRAWING_DOCUMENT_ENGINE_BUNDLE.assets[name], bytes = await readFile(new URL(`./assets/${name}`, import.meta.url));
    if (bytes.byteLength !== expected.sizeBytes || createHash("sha256").update(bytes).digest("hex") !== expected.sha256)
      throw new Error("The fixed PDF engine asset failed its bundle seal.");
  }
  return fileURLToPath(new URL(`./assets/${worker}`, import.meta.url));
}
