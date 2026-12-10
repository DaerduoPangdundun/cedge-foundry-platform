import type { I18nApi, MessageKey } from "../i18n";
import type { PlatformAuthPermissionDescriptor, PlatformAuthRoleDescriptor } from "./types";

const ROLE_KEYS: Record<string, MessageKey> = {
  "platform-admin": "account.authorization.role.platformAdmin",
  operator: "account.authorization.role.operator",
  "logic-author": "account.authorization.role.logicAuthor",
  "agent-author": "account.authorization.role.agentAuthor",
  "project-manager": "account.authorization.role.projectManager"
};

const ROLE_DESCRIPTION_KEYS: Record<string, MessageKey> = {
  "platform-admin": "account.authorization.role.platformAdminDescription",
  operator: "account.authorization.role.operatorDescription",
  "logic-author": "account.authorization.role.logicAuthorDescription",
  "agent-author": "account.authorization.role.agentAuthorDescription",
  "project-manager": "account.authorization.role.projectManagerDescription"
};

const PERMISSION_KEYS: Record<string, MessageKey> = {
  "platform.admin": "account.authorization.permission.platformAdmin",
  "auth.users.manage": "account.authorization.permission.authUsersManage",
  "auth.identity-sources.manage": "account.authorization.permission.authIdentitySourcesManage",
  "auth.service-accounts.manage": "account.authorization.permission.authServiceAccountsManage",
  "auth.sessions.manage": "account.authorization.permission.authSessionsManage",
  "auth.audit.read": "account.authorization.permission.authAuditRead",
  "aip-control.manage": "account.authorization.permission.aipControlManage",
  "aip-control.credential.write.user": "account.authorization.permission.aipCredentialUser",
  "aip-control.credential.write.platform": "account.authorization.permission.aipCredentialPlatform",
  "logic.run": "account.authorization.permission.logicRun",
  "logic.manage": "account.authorization.permission.logicManage",
  "agent.run": "account.authorization.permission.agentRun",
  "agent.manage": "account.authorization.permission.agentManage",
  "project.create": "account.authorization.permission.projectCreate",
  "project.manage": "account.authorization.permission.projectManage",
  "workflow-lineage.write": "account.authorization.permission.workflowLineageWrite",
  "ontology.edit": "account.authorization.permission.ontologyEdit",
  "ontology.review": "account.authorization.permission.ontologyReview",
  "ontology.publish": "account.authorization.permission.ontologyPublish",
  "ontology.object-security.manage": "account.authorization.permission.ontologyObjectSecurityManage",
  "billing.manage": "account.authorization.permission.billingManage"
};

const PERMISSION_DESCRIPTION_KEYS = Object.fromEntries(
  Object.entries(PERMISSION_KEYS).map(([id, key]) => [id, `${key}Description`])
) as Record<string, MessageKey>;

const CATEGORY_KEYS: Record<string, MessageKey> = {
  "platform security": "account.authorization.category.platformSecurity",
  "aip control": "account.authorization.category.aipControl",
  "aip logic": "account.authorization.category.aipLogic",
  agents: "account.authorization.category.agents",
  projects: "account.authorization.category.projects",
  "ontology security": "account.authorization.category.ontologySecurity",
  billing: "account.authorization.category.billing",
  custom: "account.authorization.category.custom"
};

export function authRoleLabel(role: PlatformAuthRoleDescriptor, i18n: I18nApi): string {
  return translatedValue(ROLE_KEYS[role.id.toLowerCase()], role.label, i18n);
}

export function authRoleDescription(role: PlatformAuthRoleDescriptor, i18n: I18nApi): string {
  return translatedValue(ROLE_DESCRIPTION_KEYS[role.id.toLowerCase()], role.description, i18n);
}

export function authPermissionLabel(permission: PlatformAuthPermissionDescriptor, i18n: I18nApi): string {
  return translatedValue(PERMISSION_KEYS[permission.id.toLowerCase()], permission.label, i18n);
}

export function authPermissionDescription(permission: PlatformAuthPermissionDescriptor, i18n: I18nApi): string {
  return translatedValue(PERMISSION_DESCRIPTION_KEYS[permission.id.toLowerCase()], permission.description, i18n);
}

export function authPermissionCategory(permission: PlatformAuthPermissionDescriptor, i18n: I18nApi): string {
  return translatedValue(CATEGORY_KEYS[permission.category.toLowerCase()], permission.category, i18n);
}

function translatedValue(key: MessageKey | undefined, fallback: string, i18n: I18nApi): string {
  return key ? i18n.t(key) : fallback;
}
