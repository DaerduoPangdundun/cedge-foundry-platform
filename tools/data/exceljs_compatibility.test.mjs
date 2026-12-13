import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, rmdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import ExcelJS from "exceljs";
import { tsImport } from "tsx/esm/api";

const { createCadTakeoffWorkbook } = await tsImport(
  "../../apps/api/src/platform/cad/cad_takeoff_workbook.ts", import.meta.url
);
const { createXlsxTextExtraction } = await tsImport(
  "../../apps/api/src/platform/projects/files/platform_project_file_office_text.ts", import.meta.url
);

test("CAD exports reopen as XLSX and retain measured quantities in project previews", async () => {
  const { bytes } = await createCadTakeoffWorkbook(
    { fileName: "工程图.dwg", sourceSha256: "a".repeat(64) },
    { rows: [{ name: "Pipe Ø16", specification: "Length", quantity: 12.375, unit: "m", detail: "Measured" }], notes: [] }
  );
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(bytes);
  const sheet = book.worksheets[0];
  assert.equal(sheet.getCell("D6").value, 12.375);
  assert.equal(sheet.getCell("B1").master.address, "A1");
  assert.equal(sheet.getCell("A5").font.bold, true);
  const preview = await createXlsxTextExtraction(bytes, 16_384);
  assert.equal(preview.parser, "exceljs/xlsx");
  assert.match(preview.textPreview, /工程图\.dwg/);
  assert.match(preview.textPreview, /Pipe Ø16\tLength\t12\.375\tm/);
});

test("project cell windows preserve cached formula values, blanks and merged headers", async () => {
  const book = new ExcelJS.Workbook();
  book.addWorksheet("Intro").addRow(["Read me"]);
  const sheet = book.addWorksheet("Quantities");
  sheet.mergeCells("A1:C1");
  sheet.getCell("A1").value = "Amount";
  sheet.addRow([12.375, null, { formula: "A2*2", result: 24.75 }]);
  const preview = await createXlsxTextExtraction(Buffer.from(await book.xlsx.writeBuffer()), 16_384, {
    sheetName: "Quantities", headerRange: "A1:C1", cellRange: "A2:C2"
  });
  assert.equal(preview.parser, "exceljs/xlsx-cell-window");
  const window = JSON.parse(preview.textPreview);
  assert.equal(window.headerRows[0].cells[1].mergedMaster, "A1");
  assert.equal(window.headerRows[0].cells[1].text, "");
  const [amount, blank, total] = window.rows[0].cells;
  assert.equal(amount.text, "12.375");
  assert.equal(blank.empty, true);
  assert.equal(total.formula, "A2*2");
  assert.equal(total.formulaResultIsCached, true);
  assert.equal(total.text, "24.75");
});

test("ExcelJS streaming writer and reader preserve both sheets and all shared-string rows", async (t) => {
  const base = fileURLToPath(new URL("../../tmp/", import.meta.url));
  await mkdir(base, { recursive: true });
  const dir = await mkdtemp(join(base, "exceljs-test-"));
  const filename = join(dir, "quantities.xlsx");
  t.after(async () => {
    await rm(filename, { force: true });
    await rmdir(dir);
  });
  const writer = new ExcelJS.stream.xlsx.WorkbookWriter({ filename, useSharedStrings: true, useStyles: true });
  const names = ["Pricing", "管线"];
  for (const name of names) {
    const sheet = writer.addWorksheet(name);
    for (let i = 1; i <= 1_500; i++) sheet.addRow([name, i, i * 1.25]).commit();
    sheet.commit();
  }
  await writer.commit();
  const counts = [];
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(filename, { sharedStrings: "cache", worksheets: "emit" });
  for await (const sheet of reader) {
    let count = 0;
    for await (const row of sheet) {
      count++;
      assert.equal(row.getCell(1).value, sheet.name);
      assert.equal(row.getCell(2).value, count);
      assert.equal(row.getCell(3).value, count * 1.25);
    }
    counts.push([sheet.name, count]);
  }
  assert.deepEqual(counts, names.map((name) => [name, 1_500]));

  // Exercise the exact synchronous file expansion used by both archiver-utils versions.
  const fromExcel = createRequire(import.meta.resolve("exceljs"));
  const fromArchiver = createRequire(fromExcel.resolve("archiver"));
  const fromZip = createRequire(fromArchiver.resolve("zip-stream"));
  for (const resolveFrom of [fromArchiver, fromZip]) {
    const files = resolveFrom("archiver-utils/file");
    assert.deepEqual(files.expand({ cwd: dir }, "*.xlsx"), ["quantities.xlsx"]);
    assert.deepEqual(files.expand({ cwd: dir }, "*.xlsx", "!quantities.xlsx"), []);
  }
});
