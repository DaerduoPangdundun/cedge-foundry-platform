export const CODE_OPERATIONS = {repositories: "platform.code.repositories.list.v1", repository: "platform.code.repository.inspect.v1",
  branches: "platform.code.branches.list.v1", commits: "platform.code.commits.list.v1", source: "platform.code.source.inspect.v1",
  tree: "platform.code.tree.list.v1", file: "platform.code.file.read.v1", builds: "platform.code.builds.list.v1", build: "platform.code.build.status.v1",
  artifact: "platform.code.artifact.inspect.v1", compile: "platform.code.build.create.v1", execute: "platform.code.artifact.execute.v1"} as const;
export type CodeOperationAction = keyof typeof CODE_OPERATIONS;
const text = {type: "string", minLength: 1, maxLength: 512}, sha = {type: "string", pattern: "^[a-f0-9]{64}$"};
export const codePinnedActions = new Set<CodeOperationAction>(["tree", "file", "builds", "build", "artifact", "compile", "execute"]);
export function codeOperationInput(action: CodeOperationAction): Record<string, unknown> {
  const properties = action === "repositories" ? {} : {repoId: text, ...(["commits", "source"].includes(action) || codePinnedActions.has(action) ? {branch: text} : {}),
    ...(codePinnedActions.has(action) ? {commitHash: text, sourceDigest: sha} : {}), ...(action === "file" ? {path: {type: "string", minLength: 1, maxLength: 1024}} : {}),
    ...(["build", "artifact", "execute"].includes(action) ? {buildId: text} : {}), ...(["artifact", "execute"].includes(action) ? {artifactSha256: sha} : {}),
    ...(action === "compile" ? {idempotencyKey: {type: "string", pattern: "^[A-Za-z0-9_-]{16,160}$"}} : {}),
    ...(action === "execute" ? {entrypoint: text, input: {type: "object", maxProperties: 100, additionalProperties: true}, timeoutMs: {type: "integer", minimum: 100, maximum: 5000}} : {})};
  return {type: "object", additionalProperties: false, properties, required: Object.keys(properties).filter(key => !["input", "timeoutMs"].includes(key))};
}
export function codeOperationOutput(action: CodeOperationAction) {
  return {type: "object", additionalProperties: false, required: ["authorityFingerprint", "requestFingerprint", "value", ...(["compile", "execute"].includes(action) ? ["command"] : [])],
    properties: {authorityFingerprint: sha, requestFingerprint: sha, value: {}, ...(["compile", "execute"].includes(action) ? {command: {type: "object", additionalProperties: false,
      required: ["provider", "action", "receiptId", "status", "occurredAt"], properties: {provider: text, action: {const: action === "compile" ? "build" : "execute"}, receiptId: text,
        status: {enum: ["succeeded", "failed"]}, occurredAt: text}}} : {})}};
}
export const codeOperationTitles: Record<CodeOperationAction,string> = {repositories: "Find visible code repositories", repository: "Inspect a code repository", branches: "List repository branches", commits: "List committed versions",
  source: "Inspect a committed source identity", tree: "List pinned source files", file: "Read a pinned source file", builds: "List native builds for a pinned source", build: "Read native build status", artifact: "Inspect an exact native build artifact",
  compile: "Compile a fixed committed source", execute: "Execute a pure fixed artifact in the native isolated runtime"};
