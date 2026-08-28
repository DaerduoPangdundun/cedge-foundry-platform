export type SqlStudioEditorDocumentKind = "scratchpad" | "worksheet";

export function sqlStudioScratchpadEditorPath(
  sessionId: string,
  serial: number,
  origin: string
): string {
  return sqlStudioEditorPath(sessionId, "scratchpad", `${serial}-${origin}`);
}

export function sqlStudioWorksheetEditorPath(sessionId: string, worksheetId: string): string {
  return sqlStudioEditorPath(sessionId, "worksheet", worksheetId);
}

function sqlStudioEditorPath(
  sessionId: string,
  kind: SqlStudioEditorDocumentKind,
  identity: string
): string {
  return `sql-studio/${encodeURIComponent(requiredIdentity(sessionId, "session"))}/${kind}/${encodeURIComponent(requiredIdentity(identity, kind))}.sql`;
}

function requiredIdentity(value: string, label: string): string {
  const normalized = value.trim();
  if (normalized) return normalized;
  throw new Error(`SQL Studio editor ${label} identity is required`);
}
