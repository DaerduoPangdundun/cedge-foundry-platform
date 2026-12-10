import { lookup } from "node:dns/promises";
import { get } from "node:https";
import type { McpCallToolResult, McpToolDefinition } from "#shared/mcp-protocol";
import { isPublicIpAddress } from "../identity/login/platform_auth_external_http.js";
import { PlatformProjectFileQuotaError } from "../../core/persistence/platform_persistence_helpers.js";
import { validateMcpSchema } from "./platform_mcp_schema_validation.js";
import { projectFileSha256, uploadPlatformMcpProjectFile, type PlatformMcpFileUpload } from "./platform_mcp_project_file_upload.js";

export const DWG_ATTACHMENT_TOOL = "cedge_import_dwg_attachment";
const MAX_BYTES = 16 * 1024 * 1024;

export const dwgAttachmentDefinition: McpToolDefinition = {
  name: DWG_ATTACHMENT_TOOL,
  title: "Import a ChatGPT DWG attachment",
  description: "Save the actual DWG attached to this conversation in a selected Cedge project for CAD preview and takeoff. Use the file supplied by ChatGPT. If it is unavailable, upload the original drawing in the selected Cedge project's Files area. Returns the project, upload-files resource, file ID and source SHA-256.",
  inputSchema: {
    type: "object", additionalProperties: false, required: ["projectId", "file"],
    properties: {
      projectId: { type: "string", minLength: 1, maxLength: 512 },
      file: {
        type: "object", additionalProperties: false, required: ["download_url", "file_id"],
        properties: {
          download_url: { type: "string", maxLength: 8192 },
          file_id: { type: "string", minLength: 1, maxLength: 512 },
          file_name: { type: "string", maxLength: 180 },
          mime_type: { type: "string", maxLength: 128 }
        }
      }
    }
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  _meta: { "openai/fileParams": ["file"] }
};

type AttachmentInput = {
  projectId: string;
  file: { download_url: string; file_id: string; file_name?: string };
};
const failed = (text: string): McpCallToolResult => ({ isError: true, content: [{ type: "text", text }] });

async function downloadAttachment(value: string, signal: AbortSignal): Promise<Buffer> {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash ||
      !url.hostname.endsWith(".oaiusercontent.com")) throw new Error("Unsupported attachment origin");
  const addresses = await lookup(url.hostname, { all: true });
  if (!addresses.length || addresses.some(({ address }) => !isPublicIpAddress(address))) {
    throw new Error("Attachment address unavailable");
  }
  signal.throwIfAborted();
  const pinned = addresses.find(({ family }) => family === 4) ?? addresses[0]!;
  return new Promise((resolve, reject) => {
    const request = get({
      hostname: pinned.address, family: pinned.family, servername: url.hostname,
      path: url.pathname + url.search, headers: { Host: url.hostname, "Accept-Encoding": "identity" },
      agent: false, signal
    }, async response => {
      try {
        if (response.statusCode !== 200 || Number(response.headers["content-length"] ?? 0) > MAX_BYTES) {
          throw new Error("Attachment download unavailable");
        }
        const chunks: Buffer[] = [];
        let bytes = 0;
        for await (const chunk of response) {
          bytes += chunk.length;
          if (bytes > MAX_BYTES) throw new Error("Attachment too large");
          chunks.push(chunk);
        }
        resolve(Buffer.concat(chunks, bytes));
      } catch (error) {
        response.destroy();
        reject(error);
      }
    });
    request.on("error", reject);
  });
}

export async function importDwgAttachment(input: unknown, upload: PlatformMcpFileUpload, parentSignal?: AbortSignal,
  download = downloadAttachment): Promise<McpCallToolResult> {
  if (!validateMcpSchema(dwgAttachmentDefinition.inputSchema, input).valid) {
    return failed("Select a Cedge project and attach the original DWG file.");
  }
  const { projectId, file } = input as AttachmentInput;
  const fileName = file.file_name ?? "attachment.dwg";
  if (!/^[^\\/\x00-\x1f\x7f]+\.dwg$/iu.test(fileName)) return failed("Choose an original .dwg file.");
  try {
    const timeout = AbortSignal.timeout(30_000);
    const signal = parentSignal ? AbortSignal.any([parentSignal, timeout]) : timeout;
    const bytes = await download(file.download_url, signal);
    if (!/^AC10\d{2}$/u.test(bytes.subarray(0, 6).toString("ascii"))) return failed("The attachment bytes are not a DWG drawing.");
    const saved = await uploadPlatformMcpProjectFile({projectId, fileName, mimeType:"application/acad", bytes,
      idempotencyKey: "chatgpt-dwg-" + projectFileSha256(JSON.stringify([file.file_id, fileName, projectFileSha256(bytes)]))
    }, upload, { signal: parentSignal });
    const result = { ok: true, file: saved, resourceType: "upload-files",
      nextTool: "platform.cad.files.list.v1" };
    return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
  } catch (error) {
    parentSignal?.throwIfAborted();
    if (error instanceof PlatformProjectFileQuotaError) return failed(error.message);
    return failed("The DWG could not be imported. Attach it again or upload the original in your selected Cedge project's Files area. Chat attachment imports support up to 16 MiB.");
  }
}
