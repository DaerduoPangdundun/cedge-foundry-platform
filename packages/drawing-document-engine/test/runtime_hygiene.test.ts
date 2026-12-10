import assert from "node:assert/strict";
import {mkdtemp, writeFile, mkdir, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {test} from "node:test";
import {assertNoDrawingDocumentBytecode} from "../src/runtime.js";

test("a sealed-source bundle rejects pre-existing bytecode without loading Python", async () => {
  const base = path.resolve(tmpdir()), directory = await mkdtemp(path.join(base, "portable-pdf-bytecode-control-"));
  assert.ok(path.resolve(directory).startsWith(base + path.sep));
  const url = pathToFileURL(directory + path.sep);
  try {
    await writeFile(path.join(directory, "worker.py"), "# source only\n");
    await assertNoDrawingDocumentBytecode(url);
    await writeFile(path.join(directory, "worker.pyc"), "explicitly synthetic cache marker");
    await assert.rejects(assertNoDrawingDocumentBytecode(url), /Unsealed/u);
    await rm(path.join(directory, "worker.pyc"));
    await mkdir(path.join(directory, "__pycache__"));
    await assertNoDrawingDocumentBytecode(url);
    await writeFile(path.join(directory, "__pycache__", "worker.cpython-test.pyc"), "explicitly synthetic cache marker");
    await assert.rejects(assertNoDrawingDocumentBytecode(url), /Unsealed/u);
  } finally {await rm(directory, {recursive: true, force: true});}
});
