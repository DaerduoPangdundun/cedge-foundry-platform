export function projectApprovalRoute(currentHref: string, projectId: string, proposalId: string): string {
  const url = new URL(currentHref);
  url.search = "";
  url.hash = "";
  url.searchParams.set("section", "controlPanel");
  url.searchParams.set("controlPanelView", "approvals");
  url.searchParams.set("projectId", projectId);
  url.searchParams.set("approvalProposalId", proposalId);
  return `${url.pathname}${url.search}`;
}

export function projectApprovalTarget(search: string, projectId: string): string | null {
  const params = new URLSearchParams(search);
  if (params.get("projectId") !== projectId) return null;
  const id = params.get("approvalProposalId")?.trim();
  return id && id.length <= 2048 ? `action:${id}` : null;
}
