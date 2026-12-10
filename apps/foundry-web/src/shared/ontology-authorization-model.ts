import type {
  FileExplorerRecord,
  PlatformAuthSessionResponse
} from "./types";

export const ONTOLOGY_EDIT_PERMISSION = "ontology.edit";
export const ONTOLOGY_REVIEW_PERMISSION = "ontology.review";
export const ONTOLOGY_PUBLISH_PERMISSION = "ontology.publish";
export const ONTOLOGY_OBJECT_SECURITY_MANAGE_PERMISSION = "ontology.object-security.manage";

export interface OntologyProjectCapabilities {
  projectWritable: boolean;
  manageDefinitionAccess: boolean;
  edit: boolean;
  review: boolean;
  publish: boolean;
  manageObjectSecurity: boolean;
}

export function sessionHasPlatformAdminAuthority(session: PlatformAuthSessionResponse | null): boolean {
  return sessionPermissions(session).has("platform.admin");
}

export function ontologyProjectCapabilities(
  session: PlatformAuthSessionResponse | null,
  project: FileExplorerRecord | null
): OntologyProjectCapabilities {
  if (!project || session?.authenticated !== true || (!session.user && !session.principal)) {
    return noOntologyProjectCapabilities();
  }
  const permissions = sessionPermissions(session);
  const platformAdmin = permissions.has("platform.admin")
    || sessionRoles(session).has("platform-admin");
  const projectRole = projectPrincipalRole(session, project);
  const projectWritable = platformAdmin || projectRole === "owner" || projectRole === "member";
  const projectOwner = projectRole === "owner";
  const projectCapabilities = projectOntologyCapabilities(session, project);
  const hasCapability = (permission: string) => projectWritable
    && (projectRole === "owner" || projectRole === "member")
    && (platformAdmin || permissions.has(permission))
    && (projectOwner || projectCapabilities.has(permission));
  return {
    projectWritable,
    manageDefinitionAccess: hasCapability("ontology.object-security.manage"),
    edit: hasCapability(ONTOLOGY_EDIT_PERMISSION),
    review: hasCapability(ONTOLOGY_REVIEW_PERMISSION),
    publish: hasCapability(ONTOLOGY_PUBLISH_PERMISSION),
    manageObjectSecurity: hasCapability(ONTOLOGY_OBJECT_SECURITY_MANAGE_PERMISSION)
  };
}

function projectPrincipalRole(
  session: PlatformAuthSessionResponse,
  project: FileExplorerRecord
): "owner" | "member" | "viewer" | null {
  const members = projectMembers(project);
  const principalIds = sessionPrincipalIds(session);
  const rank = { viewer: 1, member: 2, owner: 3 } as const;
  let role: "owner" | "member" | "viewer" | null = null;
  for (const candidate of members) {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) continue;
    const member = candidate as { principalId?: unknown; role?: unknown };
    if (typeof member.principalId !== "string" || !principalIds.has(member.principalId.toLowerCase())) continue;
    if (member.role !== "owner" && member.role !== "member" && member.role !== "viewer") continue;
    if (!role || rank[member.role] > rank[role]) role = member.role;
  }
  return role;
}

function projectOntologyCapabilities(
  session: PlatformAuthSessionResponse,
  project: FileExplorerRecord
): Set<string> {
  const members = projectMembers(project);
  const principalIds = sessionPrincipalIds(session);
  const capabilities = new Set<string>();
  for (const candidate of members) {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) continue;
    const member = candidate as { principalId?: unknown; capabilities?: unknown };
    if (typeof member.principalId !== "string") continue;
    if (!principalIds.has(member.principalId.toLowerCase())) continue;
    if (!Array.isArray(member.capabilities)) continue;
    for (const capability of member.capabilities) {
      if (typeof capability === "string" && capability.trim()) capabilities.add(capability.trim().toLowerCase());
    }
  }
  return capabilities;
}

function projectMembers(project: FileExplorerRecord): unknown[] {
  if (!project.payload || typeof project.payload !== "object" || Array.isArray(project.payload)) return [];
  const members = (project.payload as { members?: unknown }).members;
  return Array.isArray(members) ? members : [];
}

function sessionPrincipalIds(session: PlatformAuthSessionResponse): Set<string> {
  return new Set([
    session.user?.userId,
    session.principal?.id,
    ...(session.user?.groups ?? []),
    ...(session.principal?.groups ?? [])
  ].filter((value): value is string => Boolean(value?.trim())).map((value) => value.toLowerCase()));
}

export function ontologyDraftActionAllowed(
  capabilities: OntologyProjectCapabilities,
  action: "validate" | "review" | "publish" | "reject"
): boolean {
  if (action === "publish") return capabilities.publish;
  if (action === "reject") return capabilities.review;
  return capabilities.edit;
}

export function noOntologyProjectCapabilities(): OntologyProjectCapabilities {
  return {
    projectWritable: false,
    manageDefinitionAccess: false,
    edit: false,
    review: false,
    publish: false,
    manageObjectSecurity: false
  };
}

function sessionPermissions(session: PlatformAuthSessionResponse | null): Set<string> {
  return new Set([
    ...(session?.user?.permissions ?? []),
    ...(session?.principal?.permissions ?? [])
  ].map((permission) => permission.trim().toLowerCase()).filter(Boolean));
}

function sessionRoles(session: PlatformAuthSessionResponse | null): Set<string> {
  return new Set([
    ...(session?.user?.roles ?? []),
    ...(session?.principal?.roles ?? [])
  ].map((role) => role.trim().toLowerCase()).filter(Boolean));
}
