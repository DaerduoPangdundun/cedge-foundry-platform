export async function ensureProjectDeploymentMembership(request, projectId) {
  const session = record(await request("/api/v1/auth/session"));
  const user = record(session.user);
  const principal = record(session.principal);
  const principalId = text(user.userId) || text(principal.id);
  if (!principalId) throw new Error("Authenticated deployment principal ID was not available.");
  const members = await request(`/api/v1/projects/${encodeURIComponent(projectId)}/members`);
  if (array(members.members).some((member) => text(member.principalId) === principalId)) return principalId;
  const roles = new Set([...array(user.roles), ...array(principal.roles)].map(text).filter(Boolean));
  if (!roles.has("platform-admin")) {
    throw new Error(`Deployment principal ${principalId} is not a project member and cannot self-bootstrap membership.`);
  }
  await request(`/api/v1/projects/${encodeURIComponent(projectId)}/members/${encodeURIComponent(principalId)}`, {
    method: "PUT",
    body: { role: "owner" }
  });
  return principalId;
}

function array(value) { return Array.isArray(value) ? value : []; }
function record(value) { return value && typeof value === "object" && !Array.isArray(value) ? value : {}; }
function text(value) { return typeof value === "string" ? value.trim() : ""; }
