function sourceWithoutComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

/**
 * Public cursor pagination is intentionally a single, non-contradictory
 * contract: `items` plus `page.limit` and required nullable `page.nextCursor`.
 * MCP keeps its upstream protocol cursor shape at the adapter boundary.
 */
export function checkPublicPaginationContract(file, text, errors) {
  if (!file.startsWith("packages/shared/src/") || file.endsWith(".test.ts")) return;
  const source = sourceWithoutComments(text);

  if (file === "packages/shared/src/pagination.ts") {
    for (const token of [
      "nextCursor: TCursor | null",
      "items: TItem[]",
      "page: PageInfo<TCursor>"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: canonical public pagination contract is missing '${token}'`);
      }
    }
    if (/\bhasMore\??\s*:/.test(source) || /\btruncated\??\s*:/.test(source)) {
      errors.push(`${file}: canonical public pagination must derive completion from required nullable nextCursor`);
    }
    return;
  }

  if (file !== "packages/shared/src/mcp_protocol.ts" && /\bnextCursor\?\s*:/.test(source)) {
    errors.push(`${file}: public nextCursor must be required and nullable; optional cursors are forbidden`);
  }
  if (/\bhasMore\?\s*:\s*boolean|\bhasMore\s*:\s*boolean/.test(source)) {
    errors.push(`${file}: public cursor pagination must not carry hasMore; derive it from page.nextCursor !== null`);
  }
  if (/\bpage\??\s*:\s*\{[^{}]*\b(?:hasMore|truncated)\??\s*:/s.test(source)) {
    errors.push(`${file}: public page metadata must use PageInfo and cannot carry hasMore or truncated`);
  }
}
