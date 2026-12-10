export const FILE_OPERATIONS = {catalog: "platform.files.catalog.v1", inspect: "platform.files.inspect.v1", history: "platform.files.history.v1", text: "platform.files.text.read.v1", chunk: "platform.files.bytes.read.v1"} as const;
export type FileAction = keyof typeof FILE_OPERATIONS;
const id = {type: "string", minLength: 1, maxLength: 512}, sha = {type: "string", pattern: "^[a-f0-9]{64}$"};
export function fileOperationInput(action: FileAction) {
  return {type: "object", additionalProperties: false, properties: {branchName: id, transactionId: id, catalogSha256: sha,
    ...(action === "inspect" || action === "text" || action === "chunk" ? {fileId: id} : {}),
    ...(action === "text" || action === "chunk" ? {sha256: sha, offset: {type: "integer", minimum: 0}, length: {type: "integer", minimum: 1, maximum: action === "text" ? 49152 : 196608}} : {}),
    ...(action === "catalog" || action === "history" ? {offset: {type: "integer", minimum: 0}, limit: {type: "integer", minimum: 1, maximum: 100}} : {})},
    required: action === "catalog" ? [] : [...(action === "history" ? [] : ["fileId"]), "branchName", "transactionId", "catalogSha256", ...(action === "text" || action === "chunk" ? ["sha256"] : [])]};
}
export function fileOperationOutput(action: FileAction) {
  const text = {type: "string", maxLength: 4096}, sha = {type: "string", pattern: "^[a-f0-9]{64}$"}, integer = {type: "integer", minimum: 0};
  const file = {type: "object", additionalProperties: false, properties: {fileId: text, fileName: text, mimeType: text, sizeBytes: integer, sha256: sha}, required: ["fileId", "fileName", "sizeBytes", "sha256"]};
  const selection = {type: "object", additionalProperties: false, properties: {branchName: text, transactionId: text, branchHead: text, catalogSha256: sha}, required: ["branchName", "transactionId", "branchHead", "catalogSha256"]};
  const items = action === "history" ? {type: "object", additionalProperties: false, properties: {transactionId: text, transactionType: text, status: text, committedAt: text, fileCount: integer}, required: ["transactionId", "transactionType", "status", "committedAt", "fileCount"]} : file;
  const value = action === "catalog" || action === "history" ? {type: "object", additionalProperties: false, properties: {items: {type: "array", maxItems: 100, items}, offset: integer, total: integer, nextOffset: {type: ["integer", "null"], minimum: 0}}, required: ["items", "offset", "total", "nextOffset"]}
    : action === "inspect" ? file : {type: "object", additionalProperties: false, properties: {file, offset: integer, returnedBytes: integer, totalVerifiedBytes: integer, nextOffset: {type: ["integer", "null"], minimum: 0}, eofVerified: {const: true}, ioMode: {const: "full_stream_verified_window"}, encoding: {const: action === "text" ? "utf-8" : "base64"}, content: {type: "string", maxLength: 262144}}, required: ["file", "offset", "returnedBytes", "totalVerifiedBytes", "nextOffset", "eofVerified", "ioMode", "encoding", "content"]};
  return {type: "object", additionalProperties: false, properties: {authorityFingerprint: sha, selection, value}, required: ["authorityFingerprint", "selection", "value"]};
}
