export interface ProjectResourceFileTextExtraction {
  format: "docx" | "odt" | "pdf" | "pptx" | "rtf" | "xlsx";
  textPreview: string;
  previewBytes: number;
  truncated: boolean;
  quality?: "readable" | "limited" | "unreadable";
  parser?: string;
  pages?: number;
  itemCount?: number;
  tableCount?: number;
  tableRowCount?: number;
  derivedTableCount?: number;
  derivedColumnCount?: number;
  notes?: string[];
}

export function sanitizePreviewText(value: string): string {
  return value
    .replace(/\u0000/gu, "")
    .replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/gu, " ");
}

export function boundedTextPreview(value: string, maxBytes: number): { textPreview: string; previewBytes: number; truncated: boolean } {
  const normalized = sanitizePreviewText(value)
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();
  let output = "";
  let usedBytes = 0;
  let truncated = false;
  for (const char of normalized) {
    const charBytes = Buffer.byteLength(char, "utf8");
    if (usedBytes + charBytes > maxBytes) {
      truncated = true;
      break;
    }
    output += char;
    usedBytes += charBytes;
  }
  return {
    textPreview: output,
    previewBytes: usedBytes,
    truncated
  };
}

