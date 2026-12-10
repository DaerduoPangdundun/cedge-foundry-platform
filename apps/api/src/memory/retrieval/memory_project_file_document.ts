import type {PlatformProjectResourceFileRecord} from "../../platform/projects/platform_project_contract.js";
import type {ProjectResourceFileTextExtraction} from "../../platform/projects/files/platform_project_file_text_extraction.js";
function projectFileExtractionHeader(
  file: Pick<PlatformProjectResourceFileRecord, "fileName" | "mimeType">,
  extraction: ProjectResourceFileTextExtraction | undefined
): string {
  const lines = [
    "[Project file extraction]",
    `File: ${file.fileName}`
  ];
  if (file.mimeType) lines.push(`MIME type: ${file.mimeType}`);
  if (!extraction) {
    lines.push("Extraction: raw text fallback; no structured parser was needed or available.");
  } else {
    const details = [
      `format=${extraction.format}`,
      ...(extraction.quality ? [`quality=${extraction.quality}`] : []),
      ...(extraction.parser ? [`parser=${extraction.parser}`] : []),
      ...(extraction.pages !== undefined ? [`pages=${extraction.pages}`] : [])
    ];
    lines.push(`Extraction: ${details.join("; ")}`);
    if (
      extraction.tableCount !== undefined ||
      extraction.tableRowCount !== undefined ||
      extraction.derivedTableCount !== undefined ||
      extraction.derivedColumnCount !== undefined
    ) {
      lines.push([
        "Tables:",
        ...(extraction.tableCount !== undefined ? [`inferred=${extraction.tableCount}`] : []),
        ...(extraction.tableRowCount !== undefined ? [`rows=${extraction.tableRowCount}`] : []),
        ...(extraction.derivedTableCount !== undefined ? [`derived=${extraction.derivedTableCount}`] : []),
        ...(extraction.derivedColumnCount !== undefined ? [`derivedColumns=${extraction.derivedColumnCount}`] : [])
      ].join(" "));
    }
    if (extraction.format === "pdf" && extraction.derivedTableCount) {
      lines.push("PDF structured preview: inferred table fields are included before raw PDF text.");
    }
    if (extraction.format === "pdf" && extraction.quality === "limited") {
      lines.push("PDF quality note: only limited machine-readable tokens were extracted; OCR may still be required for field-level comparison.");
    }
    if (extraction.notes?.length) lines.push(`Extraction notes: ${extraction.notes.join("; ")}`);
  }
  lines.push("[Content]");
  return lines.join("\n");
}

export function projectFileIngestText(
  file: Pick<PlatformProjectResourceFileRecord, "fileName" | "mimeType">,
  extraction: ProjectResourceFileTextExtraction | undefined,
  text: string
): string {
  return `${projectFileExtractionHeader(file, extraction)}\n${text}`.trim();
}

