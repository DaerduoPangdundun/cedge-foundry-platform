const privateContext = new Set(["toolConfig", "toolBinding", "toolConfiguration", "toolConfigurations", "cadToolConfiguration", "credentialActor",
  "actorPermissions", "actorGroups", "actorMarkingIds", "principal", "elevation", "sessionSourceAccess", "datasourceAccess"]);

/** Public business output never grants access to a storage locator or execution configuration. */
export function publicFreeApplicationTaskResult(value: unknown, resultId: string): unknown {
  const visit = (value: unknown, path: string[] = [], depth = 0): unknown => {
    if (depth > 128) throw new Error("Application task result is too deeply nested");
    if (Array.isArray(value)) return value.map((item, index) => visit(item, [...path, String(index)], depth + 1));
    if (!value || typeof value !== "object") return value;
    const source = value as Record<string, unknown>;
    if (source.kind === "tool_result_artifact") {
      const index = path.lastIndexOf("artifacts"), position = index >= 0 ? Number(path[index + 1]) : undefined;
      return { kind: source.kind, resultId, ...(Number.isSafeInteger(position) && position! >= 0 ? { artifactIndex: position } : {}),
        ...(typeof source.mediaType === "string" ? { mediaType: source.mediaType } : {}),
        ...(typeof source.sha256 === "string" ? { sha256: source.sha256 } : {}),
        ...(typeof source.sizeBytes === "number" ? { sizeBytes: source.sizeBytes } : {}) };
    }
    return Object.fromEntries(Object.entries(source).filter(([key]) => !privateContext.has(key) && key !== "blobRef")
      .map(([key, nested]) => [key, visit(nested, [...path, key], depth + 1)]));
  };
  return visit(value);
}
