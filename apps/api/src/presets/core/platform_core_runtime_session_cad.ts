import {createHash} from "node:crypto";
import type {PlatformAgentSessionFileTextExtractionInput,PlatformAgentSessionFileTextExtraction} from "../../platform/agents/platform_agent_contract.js";
import {requestCadSource as requestSessionCad,requestCadSourceScene as requestSessionCadScene} from "../../platform/cad/transport/platform_cad_transport.js";
export {requestSessionCad,requestSessionCadScene};
export type {BinaryCadSceneArtifact} from "../../platform/cad/transport/platform_cad_transport.js";

export async function extractSessionCad(input: PlatformAgentSessionFileTextExtractionInput): Promise<PlatformAgentSessionFileTextExtraction> {
  const sha256 = createHash("sha256").update(input.content).digest("hex");
  const textPreview = `CAD temporary file: ${input.fileName}\nSource SHA256: ${sha256}\nCAD parsing deferred. This is file identity, not extracted drawing evidence. Use agent.list_session_files to obtain fileId, then agent.cad with sourceScope=session and operation=inspect to parse and preview this file. Use subsequent CAD queries for quantity evidence; no installed quantities have been established.`;
  if (Buffer.byteLength(textPreview) > input.maxBytes) throw new Error("CAD preview exceeds the conversation evidence limit");
  return { format: input.fileName.toLowerCase().endsWith(".dwg") ? "dwg" : "dxf", textPreview, previewBytes: Buffer.byteLength(textPreview), truncated: false, quality: "limited", parser: "cad-upload-manifest", notes: ["Geometry parsing deferred to the configured CAD tool. No drawing evidence extracted during upload."] };
}
