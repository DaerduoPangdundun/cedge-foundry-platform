import { createHash } from "node:crypto";
import { canonicalTabularColumnType, type PlatformTabularFileSchema } from "#shared/projects";
import type { PipelineDeploymentArtifact } from "#shared/pipeline";

export function pipelineOutputFileSchema(
  artifact: PipelineDeploymentArtifact,
  file: { fileName: string; sizeBytes: number } & ({ contentBase64: string } | { content: Buffer }),
): PlatformTabularFileSchema | null {
  const columns = artifact.columns.map(column => ({
    name: (column.label || column.key).replace(/^\uFEFF/, "").trim(), type: canonicalTabularColumnType(column.type),
  }));
  if (!columns.length || columns.some(column => !column.type || !column.name)
    || new Set(columns.map(column => column.name)).size !== columns.length) return null;
  return { version: 1, fileName: file.fileName, sizeBytes: file.sizeBytes,
    sha256: createHash("sha256").update("content" in file ? file.content : Buffer.from(file.contentBase64, "base64")).digest("hex"),
    columns: columns as PlatformTabularFileSchema["columns"],
  };
}
