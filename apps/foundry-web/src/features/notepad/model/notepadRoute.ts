export const NOTEPAD_DOCUMENT_ROUTE_PARAM = "notepadDocument";

export function notepadDocumentRouteTargetFromHref(
  href = typeof window === "undefined" ? null : window.location.href
): string | null {
  if (!href) return null;
  const value = new URL(href, "http://localhost")
    .searchParams.get(NOTEPAD_DOCUMENT_ROUTE_PARAM)?.trim();
  return value || null;
}

export function notepadUrlWithDocumentRouteTarget(href: string, documentId: string | null): string {
  const url = new URL(href, "http://localhost");
  const target = documentId?.trim();
  if (target) {
    url.searchParams.set(NOTEPAD_DOCUMENT_ROUTE_PARAM, target);
  } else {
    url.searchParams.delete(NOTEPAD_DOCUMENT_ROUTE_PARAM);
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

export function replaceNotepadDocumentRouteTarget(documentId: string | null): void {
  if (typeof window === "undefined") return;
  window.history.replaceState(
    window.history.state,
    "",
    notepadUrlWithDocumentRouteTarget(window.location.href, documentId)
  );
}
