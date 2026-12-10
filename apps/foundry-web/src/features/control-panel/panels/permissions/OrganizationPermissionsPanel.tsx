import { Alert, Button, Callout, Card, Collapse, FormGroup, HTMLSelect, Icon, InputGroup, Intent, Tab, Tabs, Tag, TextArea } from "@blueprintjs/core";
import { useEffect, useRef, useState } from "react";
import { apiDelete, apiGet, apiPatch, apiPost } from "../../../../shared/api";
import { collectCursorPages } from "../../../../shared/cursorPagination";
import { useI18n } from "../../../../i18n/context";
import {
  authPermissionCategory,
  authPermissionDescription,
  authPermissionLabel,
  authRoleDescription,
  authRoleLabel
} from "../../../../shared/authGrantPresentation";
import type {
  PlatformAuthAuthorizationModelResponse,
  PlatformAuthCreateGroupRequest,
  PlatformAuthCreateUserRequest,
  PlatformAuthGroup,
  PlatformAuthGroupDeleteResponse,
  PlatformAuthGroupResponse,
  PlatformAuthGroupsResponse,
  PlatformAuthSessionResponse,
  PlatformAuthUpdateGroupRequest,
  PlatformAuthUpdateUserRequest,
  PlatformAuthUser,
  PlatformAuthUserDeleteResponse,
  PlatformAuthUserResponse,
  PlatformAuthUsersResponse
} from "../../../../shared/types";
import {
  AUTH_USERS_MANAGE_PERMISSION,
  sessionCanGrantPlatformPermissions,
  sessionHasPlatformPermission
} from "../../shared/access";
import {
  compactDateTimeLabel,
  joinListInput,
  isOptimisticConcurrencyConflict,
  serviceAccountErrorMessage,
  splitListInput,
  upsertPlatformGroup,
  upsertPlatformUser
} from "../../shared/utils";
import {
  AuthorizationChoiceField,
  authorizationChoiceDefaultText,
  authorizationChoiceSummary,
  type AuthorizationChoiceOption
} from "./AuthorizationChoiceField";
import { ObjectSetPoliciesPanel } from "./ObjectSetPoliciesPanel";
import { sessionCanGrantPlatformGroup } from "./grantAssignment";
import { PrincipalSecurityFields, parsePrincipalSecurityForm, principalAttributesText } from "./PrincipalSecurityFields";
import {
  adjustDirectorySummary,
  adjustUserDirectorySummary,
  buildPermissionRegistryCsv,
  groupDirectoryPath,
  mergeDirectoryRecords,
  permissionRegistryDateSlug,
  userDirectoryPath,
  type GroupDirectoryCursor,
  type UserDirectoryCursor
} from "./organizationPermissionsModel";

type OrganizationPermissionsSection = "users" | "groups" | "authorization" | "objectSets";
const OBJECT_SET_POLICY_MANAGE_PERMISSION = "object-sets:policy:write";

export function ControlPanelOrganizationPermissions({ authSession }: { authSession: PlatformAuthSessionResponse | null }) {
  const i18n = useI18n();
  const newUserRolesInitialized = useRef(false);
  const canManage = sessionHasPlatformPermission(authSession, AUTH_USERS_MANAGE_PERMISSION);
  const canManageObjectSetPolicies = sessionHasPlatformPermission(authSession, OBJECT_SET_POLICY_MANAGE_PERMISSION);
  const [users, setUsers] = useState<PlatformAuthUser[]>([]);
  const [groups, setGroups] = useState<PlatformAuthGroup[]>([]);
  const [userSummary, setUserSummary] = useState<PlatformAuthUsersResponse["summary"]>({ active: 0, disabled: 0, total: 0, withEmail: 0, withExternalIdentity: 0 });
  const [groupSummary, setGroupSummary] = useState<PlatformAuthGroupsResponse["summary"]>({ active: 0, disabled: 0, total: 0 });
  const [userCursor, setUserCursor] = useState<UserDirectoryCursor | null>(null);
  const [groupCursor, setGroupCursor] = useState<GroupDirectoryCursor | null>(null);
  const [authorizationModel, setAuthorizationModel] = useState<PlatformAuthAuthorizationModelResponse | null>(null);
  const [activeSection, setActiveSection] = useState<OrganizationPermissionsSection>("users");
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMoreUsers, setLoadingMoreUsers] = useState(false);
  const [loadingMoreGroups, setLoadingMoreGroups] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [savingUser, setSavingUser] = useState(false);
  const [savingGroup, setSavingGroup] = useState(false);
  const [deleteUserConfirmOpen, setDeleteUserConfirmOpen] = useState(false);
  const [deleteGroupConfirmOpen, setDeleteGroupConfirmOpen] = useState(false);
  const [deletingUser, setDeletingUser] = useState(false);
  const [deletingGroup, setDeletingGroup] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [versionConflict, setVersionConflict] = useState(false);
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [newUser, setNewUser] = useState({
    username: "",
    email: "",
    displayName: "",
    password: "",
    roles: "",
    groups: "",
    permissions: "",
    organizationIds: "",
    markingIds: "",
    classificationIds: "",
    attributes: ""
  });
  const [editUser, setEditUser] = useState({
    email: "",
    displayName: "",
    status: "active" as PlatformAuthUser["status"],
    roles: "",
    groups: "",
    permissions: "",
    organizationIds: "",
    markingIds: "",
    classificationIds: "",
    attributes: ""
  });
  const [newGroup, setNewGroup] = useState({
    name: "",
    displayName: "",
    description: "",
    roles: "",
    permissions: "",
    organizationIds: "",
    markingIds: "",
    classificationIds: "",
    attributes: ""
  });
  const [editGroup, setEditGroup] = useState({
    displayName: "",
    description: "",
    status: "active" as PlatformAuthGroup["status"],
    roles: "",
    permissions: "",
    organizationIds: "",
    markingIds: "",
    classificationIds: "",
    attributes: ""
  });
  const selectedUser = users.find((user) => user.userId === selectedUserId) ?? users[0] ?? null;
  const selectedGroup = groups.find((group) => group.groupId === selectedGroupId) ?? groups[0] ?? null;
  const activeUsers = userSummary.active;
  const activeGroups = groupSummary.active;
  const roleCount = authorizationModel?.roles.length ?? 0;
  const permissionCount = authorizationModel?.permissions.length ?? 0;
  const actorCanGrant = (permission: string) => sessionHasPlatformPermission(authSession, permission);
  const roleOptions: AuthorizationChoiceOption[] = (authorizationModel?.roles ?? []).map((role) => ({
    id: role.id,
    label: authRoleLabel(role, i18n),
    description: authRoleDescription(role, i18n),
    assignable: role.assignable !== false && sessionCanGrantPlatformPermissions(authSession, role.permissions),
    defaultSelected: role.defaultForNewUsers === true
  }));
  const groupOptions: AuthorizationChoiceOption[] = groups.map((group) => ({
    id: group.groupId,
    label: group.displayName || group.name,
    description: group.description,
    assignable: sessionCanGrantPlatformGroup(authSession, group, authorizationModel?.roles ?? [])
  }));
  const permissionOptions: AuthorizationChoiceOption[] = (authorizationModel?.permissions ?? []).map((permission) => ({
    id: permission.id,
    label: authPermissionLabel(permission, i18n),
    description: authPermissionDescription(permission, i18n),
    category: authPermissionCategory(permission, i18n),
    assignable: actorCanGrant(permission.id)
  }));

  function updateNewUserForm(patch: Partial<typeof newUser>) {
    setNewUser((current) => ({ ...current, ...patch }));
  }

  function updateEditUserForm(patch: Partial<typeof editUser>) {
    setEditUser((current) => ({ ...current, ...patch }));
  }

  function updateNewGroupForm(patch: Partial<typeof newGroup>) {
    setNewGroup((current) => ({ ...current, ...patch }));
  }

  function updateEditGroupForm(patch: Partial<typeof editGroup>) {
    setEditGroup((current) => ({ ...current, ...patch }));
  }

  async function loadOrganizationPermissions() {
    if (!canManage) return;
    setLoading(true);
    setError(null);
    try {
      const [usersResponse, groupsResponse, authorizationResponse] = await Promise.all([
        apiGet<PlatformAuthUsersResponse>(userDirectoryPath()),
        loadCompleteGroupDirectory(),
        apiGet<PlatformAuthAuthorizationModelResponse>("/api/auth/authorization-model")
      ]);
      setUsers(usersResponse.items);
      setGroups(groupsResponse.items);
      setUserSummary(usersResponse.summary);
      setGroupSummary(groupsResponse.summary);
      setUserCursor(usersResponse.page.nextCursor ?? null);
      setGroupCursor(null);
      setAuthorizationModel(authorizationResponse);
      if (!newUserRolesInitialized.current) {
        newUserRolesInitialized.current = true;
        const defaults = authorizationChoiceDefaultText(authorizationResponse.roles.map((role) => ({
          id: role.id,
          label: authRoleLabel(role, i18n),
          assignable: role.assignable !== false && sessionCanGrantPlatformPermissions(authSession, role.permissions),
          defaultSelected: role.defaultForNewUsers === true
        })));
        setNewUser((current) => current.roles.trim() ? current : { ...current, roles: defaults });
      }
      setSelectedUserId((current) =>
        current && usersResponse.items.some((user) => user.userId === current) ? current : usersResponse.items[0]?.userId ?? null
      );
      setSelectedGroupId((current) =>
        current && groupsResponse.items.some((group) => group.groupId === current) ? current : groupsResponse.items[0]?.groupId ?? null
      );
    } catch (loadError) {
      setError(serviceAccountErrorMessage(loadError, i18n.t("controlPanel.permissions.loadFailed")));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadOrganizationPermissions();
  }, [canManage]);

  async function loadMoreUsersPage() {
    if (!userCursor || loadingMoreUsers) return;
    setLoadingMoreUsers(true);
    setError(null);
    try {
      const response = await apiGet<PlatformAuthUsersResponse>(userDirectoryPath(userCursor));
      setUsers((current) => mergeDirectoryRecords(current, response.items, (user) => user.userId));
      setUserSummary(response.summary);
      setUserCursor(response.page.nextCursor ?? null);
    } catch (loadError) {
      setError(serviceAccountErrorMessage(loadError, i18n.t("controlPanel.permissions.loadFailed")));
    } finally {
      setLoadingMoreUsers(false);
    }
  }

  async function loadMoreGroupsPage() {
    if (!groupCursor || loadingMoreGroups) return;
    setLoadingMoreGroups(true);
    setError(null);
    try {
      const response = await apiGet<PlatformAuthGroupsResponse>(groupDirectoryPath(groupCursor));
      setGroups((current) => mergeDirectoryRecords(current, response.items, (group) => group.groupId));
      setGroupSummary(response.summary);
      setGroupCursor(response.page.nextCursor ?? null);
    } catch (loadError) {
      setError(serviceAccountErrorMessage(loadError, i18n.t("controlPanel.permissions.loadFailed")));
    } finally {
      setLoadingMoreGroups(false);
    }
  }

  useEffect(() => {
    if (!selectedUser) {
      setEditUser({ email: "", displayName: "", status: "active", roles: "", groups: "", permissions: "", organizationIds: "", markingIds: "", classificationIds: "", attributes: "" });
      return;
    }
    setEditUser({
      email: selectedUser.email ?? "",
      displayName: selectedUser.displayName,
      status: selectedUser.status,
      roles: joinListInput(selectedUser.roles),
      groups: joinListInput(selectedUser.groups),
      permissions: joinListInput(selectedUser.permissions),
      organizationIds: joinListInput(selectedUser.organizationIds ?? []),
      markingIds: joinListInput(selectedUser.markingIds ?? []),
      classificationIds: joinListInput(selectedUser.classificationIds ?? []),
      attributes: principalAttributesText(selectedUser.attributes)
    });
  }, [selectedUser?.userId, selectedUser?.updatedAt]);

  useEffect(() => {
    if (!selectedGroup) {
      setEditGroup({ displayName: "", description: "", status: "active", roles: "", permissions: "", organizationIds: "", markingIds: "", classificationIds: "", attributes: "" });
      return;
    }
    setEditGroup({
      displayName: selectedGroup.displayName,
      description: selectedGroup.description ?? "",
      status: selectedGroup.status,
      roles: joinListInput(selectedGroup.roles),
      permissions: joinListInput(selectedGroup.permissions),
      organizationIds: joinListInput(selectedGroup.organizationIds ?? []),
      markingIds: joinListInput(selectedGroup.markingIds ?? []),
      classificationIds: joinListInput(selectedGroup.classificationIds ?? []),
      attributes: principalAttributesText(selectedGroup.attributes)
    });
  }, [selectedGroup?.groupId, selectedGroup?.updatedAt]);

  async function createUser() {
    const username = newUser.username.trim();
    if (!username) {
      setError(i18n.t("controlPanel.permissions.usernameRequired"));
      return;
    }
    if (newUser.password.length < 12) {
      setError(i18n.t("foundryAuth.password.rule.length"));
      return;
    }
    setSavingUser(true);
    setError(null);
    setMessage(null);
    const security = parsePrincipalSecurityForm(newUser, setError, i18n.t("controlPanel.permissions.invalidSecurityAttributes"));
    if (!security) {
      setSavingUser(false);
      return;
    }
    const body: PlatformAuthCreateUserRequest = {
      username,
      email: newUser.email.trim() || undefined,
      displayName: newUser.displayName.trim() || username,
      password: newUser.password,
      roles: splitListInput(newUser.roles),
      groups: splitListInput(newUser.groups),
      permissions: splitListInput(newUser.permissions),
      ...security
    };
    try {
      const response = await apiPost<PlatformAuthUserResponse>("/api/auth/users", body);
      setUsers((current) => upsertPlatformUser(current, response.user));
      setUserSummary((current) => adjustUserDirectorySummary(current, undefined, response.user));
      setSelectedUserId(response.user.userId);
      setNewUser({
        username: "",
        email: "",
        displayName: "",
        password: "",
        roles: authorizationChoiceDefaultText(roleOptions),
        groups: "",
        permissions: "",
        organizationIds: "",
        markingIds: "",
        classificationIds: "",
        attributes: ""
      });
      setCreateUserOpen(false);
      setMessage(i18n.t("controlPanel.permissions.userCreated"));
    } catch (createError) {
      setError(serviceAccountErrorMessage(createError, i18n.t("controlPanel.permissions.userCreateFailed")));
    } finally {
      setSavingUser(false);
    }
  }

  async function updateSelectedUser() {
    if (!selectedUser) return;
    setSavingUser(true);
    setError(null);
    setMessage(null);
    const security = parsePrincipalSecurityForm(editUser, setError, i18n.t("controlPanel.permissions.invalidSecurityAttributes"));
    if (!security) {
      setSavingUser(false);
      return;
    }
    const body: PlatformAuthUpdateUserRequest = {
      expectedUpdatedAt: selectedUser.updatedAt,
      email: editUser.email.trim() || undefined,
      displayName: editUser.displayName.trim() || selectedUser.username,
      status: editUser.status,
      roles: splitListInput(editUser.roles),
      groups: splitListInput(editUser.groups),
      permissions: splitListInput(editUser.permissions),
      ...security
    };
    try {
      const response = await apiPatch<PlatformAuthUserResponse>(`/api/auth/users/${encodeURIComponent(selectedUser.userId)}`, body);
      setUsers((current) => upsertPlatformUser(current, response.user));
      setUserSummary((current) => adjustUserDirectorySummary(current, selectedUser, response.user));
      setMessage(i18n.t("controlPanel.permissions.userUpdated"));
    } catch (updateError) {
      setVersionConflict(isOptimisticConcurrencyConflict(updateError));
      setError(serviceAccountErrorMessage(updateError, i18n.t("controlPanel.permissions.userUpdateFailed")));
    } finally {
      setSavingUser(false);
    }
  }

  async function deleteSelectedUser() {
    if (!selectedUser) return;
    setDeletingUser(true);
    setError(null);
    setMessage(null);
    try {
      const response = await apiDelete<PlatformAuthUserDeleteResponse>(
        `/api/auth/users/${encodeURIComponent(selectedUser.userId)}`,
        { expectedUpdatedAt: selectedUser.updatedAt }
      );
      setUserSummary((current) => adjustUserDirectorySummary(current, selectedUser, undefined));
      setUsers((current) => {
        const next = current.filter((user) => user.userId !== response.userId);
        setSelectedUserId(next[0]?.userId ?? null);
        return next;
      });
      setDeleteUserConfirmOpen(false);
      setMessage(i18n.t("controlPanel.permissions.userDeleted"));
    } catch (deleteError) {
      setVersionConflict(isOptimisticConcurrencyConflict(deleteError));
      setError(serviceAccountErrorMessage(deleteError, i18n.t("controlPanel.permissions.userDeleteFailed")));
    } finally {
      setDeletingUser(false);
    }
  }

  async function createGroup() {
    const name = newGroup.name.trim();
    if (!name) {
      setError(i18n.t("controlPanel.permissions.groupNameRequired"));
      return;
    }
    setSavingGroup(true);
    setError(null);
    setMessage(null);
    const security = parsePrincipalSecurityForm(newGroup, setError, i18n.t("controlPanel.permissions.invalidSecurityAttributes"));
    if (!security) {
      setSavingGroup(false);
      return;
    }
    const body: PlatformAuthCreateGroupRequest = {
      name,
      displayName: newGroup.displayName.trim() || name,
      description: newGroup.description.trim() || undefined,
      roles: splitListInput(newGroup.roles),
      permissions: splitListInput(newGroup.permissions),
      ...security
    };
    try {
      const response = await apiPost<PlatformAuthGroupResponse>("/api/auth/groups", body);
      setGroups((current) => upsertPlatformGroup(current, response.group));
      setGroupSummary((current) => adjustDirectorySummary(current, undefined, response.group.status));
      setSelectedGroupId(response.group.groupId);
      setNewGroup({ name: "", displayName: "", description: "", roles: "", permissions: "", organizationIds: "", markingIds: "", classificationIds: "", attributes: "" });
      setCreateGroupOpen(false);
      setMessage(i18n.t("controlPanel.permissions.groupCreated"));
    } catch (createError) {
      setError(serviceAccountErrorMessage(createError, i18n.t("controlPanel.permissions.groupCreateFailed")));
    } finally {
      setSavingGroup(false);
    }
  }

  async function updateSelectedGroup() {
    if (!selectedGroup) return;
    setSavingGroup(true);
    setError(null);
    setMessage(null);
    const security = parsePrincipalSecurityForm(editGroup, setError, i18n.t("controlPanel.permissions.invalidSecurityAttributes"));
    if (!security) {
      setSavingGroup(false);
      return;
    }
    const body: PlatformAuthUpdateGroupRequest = {
      expectedUpdatedAt: selectedGroup.updatedAt,
      displayName: editGroup.displayName.trim() || selectedGroup.name,
      description: editGroup.description.trim() || undefined,
      status: editGroup.status,
      roles: splitListInput(editGroup.roles),
      permissions: splitListInput(editGroup.permissions),
      ...security
    };
    try {
      const response = await apiPatch<PlatformAuthGroupResponse>(`/api/auth/groups/${encodeURIComponent(selectedGroup.groupId)}`, body);
      setGroups((current) => upsertPlatformGroup(current, response.group));
      setGroupSummary((current) => adjustDirectorySummary(current, selectedGroup.status, response.group.status));
      setMessage(i18n.t("controlPanel.permissions.groupUpdated"));
    } catch (updateError) {
      setVersionConflict(isOptimisticConcurrencyConflict(updateError));
      setError(serviceAccountErrorMessage(updateError, i18n.t("controlPanel.permissions.groupUpdateFailed")));
    } finally {
      setSavingGroup(false);
    }
  }

  async function deleteSelectedGroup() {
    if (!selectedGroup) return;
    setDeletingGroup(true);
    setError(null);
    setMessage(null);
    try {
      const response = await apiDelete<PlatformAuthGroupDeleteResponse>(
        `/api/auth/groups/${encodeURIComponent(selectedGroup.groupId)}`,
        { expectedUpdatedAt: selectedGroup.updatedAt }
      );
      setGroupSummary((current) => adjustDirectorySummary(current, selectedGroup.status, undefined));
      setGroups((current) => {
        const next = current.filter((group) => group.groupId !== response.groupId);
        setSelectedGroupId(next[0]?.groupId ?? null);
        return next;
      });
      setDeleteGroupConfirmOpen(false);
      setMessage(i18n.t("controlPanel.permissions.groupDeleted"));
    } catch (deleteError) {
      setVersionConflict(isOptimisticConcurrencyConflict(deleteError));
      setError(serviceAccountErrorMessage(deleteError, i18n.t("controlPanel.permissions.groupDeleteFailed")));
    } finally {
      setDeletingGroup(false);
    }
  }

  async function exportPermissionRegistryCsv() {
    setExporting(true);
    setError(null);
    try {
      const [exportUsers, exportGroups] = await Promise.all([
        loadAllUserDirectoryPages(),
        loadAllGroupDirectoryPages()
      ]);
      downloadPermissionRegistryCsv(exportUsers, exportGroups);
    } catch (exportError) {
      setError(serviceAccountErrorMessage(exportError, i18n.t("controlPanel.permissions.loadFailed")));
    } finally {
      setExporting(false);
    }
  }

  function downloadPermissionRegistryCsv(exportUsers: PlatformAuthUser[], exportGroups: PlatformAuthGroup[]) {
    const blob = new Blob([buildPermissionRegistryCsv(exportUsers, exportGroups, authorizationModel)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `control-panel-organization-permissions-${permissionRegistryDateSlug(new Date())}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  async function loadAllUserDirectoryPages() {
    const result = await collectCursorPages({
      context: "user directory pagination",
      loadPage: (cursor: UserDirectoryCursor | undefined) => apiGet<PlatformAuthUsersResponse>(userDirectoryPath(cursor)),
      items: (page) => page.items,
      nextCursor: (page) => page.page.nextCursor,
      itemKey: (user) => user.userId,
      cursorKey: (cursor) => `${cursor.username}\u0000${cursor.userId}`,
      shouldStop: ({ items, page }) => items.length >= page.summary.total
    });
    return result.items;
  }

  async function loadAllGroupDirectoryPages() {
    return (await loadCompleteGroupDirectory()).items;
  }

  async function loadCompleteGroupDirectory(): Promise<PlatformAuthGroupsResponse> {
    const result = await collectCursorPages({
      context: "group directory pagination",
      loadPage: (cursor: GroupDirectoryCursor | undefined) => apiGet<PlatformAuthGroupsResponse>(groupDirectoryPath(cursor)),
      items: (page) => page.items,
      nextCursor: (page) => page.page.nextCursor,
      itemKey: (group) => group.groupId,
      cursorKey: (cursor) => `${cursor.name}\u0000${cursor.groupId}`,
      shouldStop: ({ items, page }) => items.length >= page.summary.total
    });
    return {
      ...result.lastPage,
      items: result.items,
      page: {
        limit: result.lastPage.page.limit,
        nextCursor: null
      }
    };
  }

  return (
    <>
      <Alert
        cancelButtonText={i18n.t("common.cancel")}
        confirmButtonText={i18n.t("controlPanel.permissions.deleteUser")}
        icon="trash"
        intent={Intent.DANGER}
        isOpen={deleteUserConfirmOpen}
        loading={deletingUser}
        onCancel={() => setDeleteUserConfirmOpen(false)}
        onConfirm={() => void deleteSelectedUser()}
      >
        <p>
          {i18n.t("controlPanel.permissions.deleteUserConfirm", {
            name: selectedUser?.displayName || selectedUser?.username || ""
          })}
        </p>
      </Alert>
      <Alert
        cancelButtonText={i18n.t("common.cancel")}
        confirmButtonText={i18n.t("controlPanel.permissions.deleteGroup")}
        icon="trash"
        intent={Intent.DANGER}
        isOpen={deleteGroupConfirmOpen}
        loading={deletingGroup}
        onCancel={() => setDeleteGroupConfirmOpen(false)}
        onConfirm={() => void deleteSelectedGroup()}
      >
        <p>
          {i18n.t("controlPanel.permissions.deleteGroupConfirm", {
            name: selectedGroup?.displayName || selectedGroup?.name || ""
          })}
        </p>
      </Alert>
      <header className="control-panel-home-header">
        <div className="control-panel-home-heading">
          <div>
            <h1>{i18n.t("controlPanel.permissions.title")}</h1>
            <p>{i18n.t("controlPanel.permissions.subtitle")}</p>
          </div>
          <div className="control-panel-permission-header-actions">
            <Button icon="download" disabled={!canManage || (!userSummary.total && !groupSummary.total && !authorizationModel)} loading={exporting} onClick={() => void exportPermissionRegistryCsv()}>
              {i18n.t("controlPanel.permissions.download")}
            </Button>
            <Button icon="refresh" loading={loading} onClick={() => void loadOrganizationPermissions()} disabled={!canManage}>
              {i18n.t("controlPanel.permissions.refresh")}
            </Button>
          </div>
        </div>
      </header>
      <div className="control-panel-home-body">
        {!canManage ? (
          <Callout intent={Intent.WARNING} title={i18n.t("controlPanel.permissions.permissionTitle")}>
            {i18n.t("controlPanel.permissions.permissionDescription")}
          </Callout>
        ) : null}
        {error ? <Callout intent={Intent.DANGER} title={i18n.t("controlPanel.permissions.errorTitle")}>{error}</Callout> : null}
        {versionConflict ? (
          <Callout intent={Intent.WARNING} title={i18n.t("controlPanel.concurrency.title")}>
            <p>{i18n.t("controlPanel.concurrency.description")}</p>
            <Button icon="refresh" onClick={() => { setVersionConflict(false); void loadOrganizationPermissions(); }}>
              {i18n.t("controlPanel.concurrency.refresh")}
            </Button>
          </Callout>
        ) : null}
        {message ? <Callout intent={Intent.SUCCESS} title={i18n.t("controlPanel.permissions.messageTitle")}>{message}</Callout> : null}

        <section className="control-panel-service-metrics" aria-label={i18n.t("controlPanel.permissions.metrics")}>
          <div><strong>{userSummary.total}</strong><span>{i18n.t("controlPanel.permissions.users")}</span></div>
          <div><strong>{activeUsers}</strong><span>{i18n.t("controlPanel.permissions.activeUsers")}</span></div>
          <div><strong>{groupSummary.total}</strong><span>{i18n.t("controlPanel.permissions.groups")}</span></div>
          <div><strong>{roleCount}</strong><span>{i18n.t("controlPanel.permissions.roles")}</span></div>
        </section>

        <Tabs
          className="control-panel-permissions-tabs"
          id="organization-permissions-sections"
          onChange={(tabId) => setActiveSection(tabId as OrganizationPermissionsSection)}
          selectedTabId={activeSection}
        >
          <Tab id="users" title={`${i18n.t("controlPanel.permissions.users")} (${userSummary.total})`} />
          <Tab id="groups" title={`${i18n.t("controlPanel.permissions.groups")} (${groupSummary.total})`} />
          <Tab id="authorization" title={`${i18n.t("controlPanel.permissions.authorizationModel")} (${roleCount})`} />
          {canManageObjectSetPolicies ? (
            <Tab id="objectSets" title={i18n.t("controlPanel.objectSetPolicies.tab")} />
          ) : null}
        </Tabs>

        {activeSection === "objectSets" ? (
          <ObjectSetPoliciesPanel canManage={canManageObjectSetPolicies} />
        ) : null}

        {activeSection === "authorization" ? (
          <section className="control-panel-home-panel">
          <header>
            <h2>{i18n.t("controlPanel.permissions.authorizationModel")}</h2>
            <span>{permissionCount} {i18n.t("controlPanel.permissions.permissions")}</span>
          </header>
          {authorizationModel ? (
            <div className="control-panel-permission-role-grid">
              {authorizationModel.roles.map((role) => (
                <Card className="control-panel-permission-role-card" key={role.id}>
                  <strong>{authRoleLabel(role, i18n)}</strong>
                  <span>{role.id}</span>
                  <p>{authRoleDescription(role, i18n)}</p>
                  <em>{role.permissions.length} {i18n.t("controlPanel.permissions.permissions")}</em>
                </Card>
              ))}
            </div>
          ) : (
            <p className="control-panel-home-empty">{i18n.t("controlPanel.permissions.authorizationModelHidden")}</p>
          )}
          </section>
        ) : null}

        {canManage && activeSection === "users" ? (
          <section className="control-panel-permission-create-grid is-single">
            <section className="control-panel-home-panel">
              <header className="control-panel-service-create-header">
                <div>
                  <h2>{i18n.t("controlPanel.permissions.createUserTitle")}</h2>
                  <span>{i18n.t("controlPanel.permissions.createUserHint")}</span>
                </div>
                <Button
                  className="control-panel-service-create-toggle"
                  small
                  icon={createUserOpen ? "chevron-up" : "new-person"}
                  intent={Intent.PRIMARY}
                  onClick={() => setCreateUserOpen((current) => !current)}
                >
                  {createUserOpen ? i18n.t("common.close") : i18n.t("controlPanel.permissions.createUser")}
                </Button>
              </header>
              <Collapse isOpen={createUserOpen} keepChildrenMounted={false}>
                <div className="control-panel-service-form">
                <FormGroup label={i18n.t("controlPanel.permissions.username")}>
                  <InputGroup value={newUser.username} onChange={(event) => updateNewUserForm({ username: event.currentTarget.value })} />
                </FormGroup>
                <FormGroup label={i18n.t("controlPanel.permissions.email")}>
                  <InputGroup value={newUser.email} onChange={(event) => updateNewUserForm({ email: event.currentTarget.value })} />
                </FormGroup>
                <FormGroup label={i18n.t("controlPanel.permissions.displayName")}>
                  <InputGroup value={newUser.displayName} onChange={(event) => updateNewUserForm({ displayName: event.currentTarget.value })} />
                </FormGroup>
                <FormGroup
                  helperText={i18n.t("foundryAuth.password.rule.length")}
                  label={i18n.t("controlPanel.permissions.initialPassword")}
                >
                  <InputGroup type="password" value={newUser.password} onChange={(event) => updateNewUserForm({ password: event.currentTarget.value })} />
                </FormGroup>
                <AuthorizationChoiceField
                  label={i18n.t("controlPanel.permissions.roles")}
                  options={roleOptions}
                  placeholder={i18n.t("controlPanel.permissions.selectRoles")}
                  value={newUser.roles}
                  onChange={(roles) => updateNewUserForm({ roles })}
                />
                <AuthorizationChoiceField
                  label={i18n.t("controlPanel.permissions.groups")}
                  options={groupOptions}
                  placeholder={i18n.t("controlPanel.permissions.selectGroups")}
                  value={newUser.groups}
                  onChange={(groups) => updateNewUserForm({ groups })}
                />
                <AuthorizationChoiceField
                  className="control-panel-service-form-wide"
                  label={i18n.t("controlPanel.permissions.directPermissions")}
                  options={permissionOptions}
                  placeholder={i18n.t("controlPanel.permissions.selectPermissions")}
                  value={newUser.permissions}
                  onChange={(permissions) => updateNewUserForm({ permissions })}
                />
                <PrincipalSecurityFields value={newUser} onChange={updateNewUserForm} />
                <div className="control-panel-service-form-actions">
                  <Button disabled={!authorizationModel} intent="primary" loading={savingUser} onClick={() => void createUser()}>{i18n.t("controlPanel.permissions.createUser")}</Button>
                </div>
                </div>
              </Collapse>
            </section>
          </section>
        ) : null}

        {canManage && activeSection === "groups" ? (
          <section className="control-panel-permission-create-grid is-single">
            <section className="control-panel-home-panel">
              <header className="control-panel-service-create-header">
                <div>
                  <h2>{i18n.t("controlPanel.permissions.createGroupTitle")}</h2>
                  <span>{i18n.t("controlPanel.permissions.createGroupHint")}</span>
                </div>
                <Button
                  className="control-panel-service-create-toggle"
                  small
                  icon={createGroupOpen ? "chevron-up" : "people"}
                  intent={Intent.PRIMARY}
                  onClick={() => setCreateGroupOpen((current) => !current)}
                >
                  {createGroupOpen ? i18n.t("common.close") : i18n.t("controlPanel.permissions.createGroup")}
                </Button>
              </header>
              <Collapse isOpen={createGroupOpen} keepChildrenMounted={false}>
                <div className="control-panel-service-form">
                <FormGroup label={i18n.t("controlPanel.permissions.groupName")}>
                  <InputGroup value={newGroup.name} onChange={(event) => updateNewGroupForm({ name: event.currentTarget.value })} />
                </FormGroup>
                <FormGroup label={i18n.t("controlPanel.permissions.displayName")}>
                  <InputGroup value={newGroup.displayName} onChange={(event) => updateNewGroupForm({ displayName: event.currentTarget.value })} />
                </FormGroup>
                <FormGroup className="control-panel-service-form-wide" label={i18n.t("controlPanel.permissions.description")}>
                  <TextArea fill rows={2} value={newGroup.description} onChange={(event) => updateNewGroupForm({ description: event.currentTarget.value })} />
                </FormGroup>
                <AuthorizationChoiceField
                  label={i18n.t("controlPanel.permissions.roles")}
                  options={roleOptions}
                  placeholder={i18n.t("controlPanel.permissions.selectRoles")}
                  value={newGroup.roles}
                  onChange={(roles) => updateNewGroupForm({ roles })}
                />
                <AuthorizationChoiceField
                  className="control-panel-service-form-wide"
                  label={i18n.t("controlPanel.permissions.directPermissions")}
                  options={permissionOptions}
                  placeholder={i18n.t("controlPanel.permissions.selectPermissions")}
                  value={newGroup.permissions}
                  onChange={(permissions) => updateNewGroupForm({ permissions })}
                />
                <PrincipalSecurityFields value={newGroup} onChange={updateNewGroupForm} />
                <div className="control-panel-service-form-actions">
                  <Button intent="primary" loading={savingGroup} onClick={() => void createGroup()}>{i18n.t("controlPanel.permissions.createGroup")}</Button>
                </div>
                </div>
              </Collapse>
            </section>
          </section>
        ) : null}

        {activeSection === "users" ? (
          <section className="control-panel-service-layout">
          <section className="control-panel-home-panel">
            <header><h2>{i18n.t("controlPanel.permissions.users")}</h2><span>{loading ? i18n.t("common.loading") : i18n.t("controlPanel.permissions.userDirectory")}</span></header>
            <div className="control-panel-service-list">
              {users.length ? users.map((user) => (
                <Card className={`control-panel-service-list-item${selectedUser?.userId === user.userId ? " is-selected" : ""}`} interactive key={user.userId} onClick={() => setSelectedUserId(user.userId)}>
                  <span className="control-panel-task-card-icon"><Icon icon="user" /></span>
                  <span><strong>{user.displayName || user.username}</strong><em>{user.username}</em><small>{user.roles.length ? authorizationChoiceSummary(user.roles, roleOptions) : i18n.t("controlPanel.permissions.noRoles")}</small></span>
                  <Tag minimal intent={user.status === "active" ? "success" : "warning"}>{i18n.t(user.status === "active" ? "controlPanel.permissions.active" : "controlPanel.permissions.disabled")}</Tag>
                </Card>
              )) : <p className="control-panel-home-empty">{i18n.t("controlPanel.permissions.noUsers")}</p>}
              {userCursor ? (
                <Button fill minimal icon="chevron-down" loading={loadingMoreUsers} onClick={() => void loadMoreUsersPage()}>
                  {i18n.t("controlPanel.sessions.showMore", { count: Math.max(0, userSummary.total - users.length) })}
                </Button>
              ) : null}
            </div>
          </section>

          <section className="control-panel-home-panel">
            <header>
              <h2>{selectedUser ? selectedUser.displayName || selectedUser.username : i18n.t("controlPanel.permissions.userDetail")}</h2>
              {selectedUser ? (
                <Button
                  icon="trash"
                  intent={Intent.DANGER}
                  loading={deletingUser}
                  disabled={selectedUser.userId === authSession?.user?.userId}
                  onClick={() => setDeleteUserConfirmOpen(true)}
                >
                  {i18n.t("controlPanel.permissions.deleteUser")}
                </Button>
              ) : null}
            </header>
            {selectedUser ? (
              <div className="control-panel-service-detail">
                <div className="control-panel-service-summary">
                  <span><strong>{i18n.t("controlPanel.permissions.userId")}</strong><code>{selectedUser.userId}</code></span>
                  <span><strong>{i18n.t("controlPanel.permissions.realm")}</strong><em>{selectedUser.realmId ?? "internal"}</em></span>
                  <span><strong>{i18n.t("controlPanel.permissions.lastLogin")}</strong><em>{compactDateTimeLabel(selectedUser.lastLoginAt)}</em></span>
                </div>
                <div className="control-panel-service-form control-panel-service-edit-form">
                  <FormGroup label={i18n.t("controlPanel.permissions.displayName")}>
                    <InputGroup value={editUser.displayName} onChange={(event) => updateEditUserForm({ displayName: event.currentTarget.value })} />
                  </FormGroup>
                  <FormGroup label={i18n.t("controlPanel.permissions.email")}>
                    <InputGroup value={editUser.email} onChange={(event) => updateEditUserForm({ email: event.currentTarget.value })} />
                  </FormGroup>
                  <FormGroup label={i18n.t("controlPanel.permissions.status")}>
                    <HTMLSelect fill value={editUser.status} onChange={(event) => updateEditUserForm({ status: event.currentTarget.value as PlatformAuthUser["status"] })}>
                      <option value="active">{i18n.t("controlPanel.permissions.active")}</option>
                      <option value="disabled">{i18n.t("controlPanel.permissions.disabled")}</option>
                    </HTMLSelect>
                  </FormGroup>
                  <AuthorizationChoiceField
                    label={i18n.t("controlPanel.permissions.roles")}
                    options={roleOptions}
                    placeholder={i18n.t("controlPanel.permissions.selectRoles")}
                    value={editUser.roles}
                    onChange={(roles) => updateEditUserForm({ roles })}
                  />
                  <AuthorizationChoiceField
                    label={i18n.t("controlPanel.permissions.groups")}
                    options={groupOptions}
                    placeholder={i18n.t("controlPanel.permissions.selectGroups")}
                    value={editUser.groups}
                    onChange={(groups) => updateEditUserForm({ groups })}
                  />
                  <AuthorizationChoiceField
                    className="control-panel-service-form-wide"
                    label={i18n.t("controlPanel.permissions.directPermissions")}
                    options={permissionOptions}
                    placeholder={i18n.t("controlPanel.permissions.selectPermissions")}
                    value={editUser.permissions}
                    onChange={(permissions) => updateEditUserForm({ permissions })}
                  />
                  <PrincipalSecurityFields value={editUser} onChange={updateEditUserForm} />
                  <div className="control-panel-service-form-actions"><Button intent="primary" loading={savingUser} onClick={() => void updateSelectedUser()}>{i18n.t("common.save")}</Button></div>
                </div>
              </div>
            ) : <p className="control-panel-home-empty">{i18n.t("controlPanel.permissions.noUserSelected")}</p>}
          </section>
          </section>
        ) : null}

        {activeSection === "groups" ? (
          <section className="control-panel-service-layout">
          <section className="control-panel-home-panel">
            <header><h2>{i18n.t("controlPanel.permissions.groups")}</h2><span>{activeGroups} {i18n.t("controlPanel.permissions.activeGroups")}</span></header>
            <div className="control-panel-service-list">
              {groups.length ? groups.map((group) => (
                <Card className={`control-panel-service-list-item${selectedGroup?.groupId === group.groupId ? " is-selected" : ""}`} interactive key={group.groupId} onClick={() => setSelectedGroupId(group.groupId)}>
                  <span className="control-panel-task-card-icon"><Icon icon="people" /></span>
                  <span><strong>{group.displayName || group.name}</strong><em>{group.name}</em><small>{group.roles.length ? authorizationChoiceSummary(group.roles, roleOptions) : i18n.t("controlPanel.permissions.noRoles")}</small></span>
                  <Tag minimal intent={group.status === "active" ? "success" : "warning"}>{i18n.t(group.status === "active" ? "controlPanel.permissions.active" : "controlPanel.permissions.disabled")}</Tag>
                </Card>
              )) : <p className="control-panel-home-empty">{i18n.t("controlPanel.permissions.noGroups")}</p>}
              {groupCursor ? (
                <Button fill minimal icon="chevron-down" loading={loadingMoreGroups} onClick={() => void loadMoreGroupsPage()}>
                  {i18n.t("controlPanel.sessions.showMore", { count: Math.max(0, groupSummary.total - groups.length) })}
                </Button>
              ) : null}
            </div>
          </section>

          <section className="control-panel-home-panel">
            <header>
              <h2>{selectedGroup ? selectedGroup.displayName || selectedGroup.name : i18n.t("controlPanel.permissions.groupDetail")}</h2>
              {selectedGroup ? (
                <Button icon="trash" intent={Intent.DANGER} loading={deletingGroup} onClick={() => setDeleteGroupConfirmOpen(true)}>
                  {i18n.t("controlPanel.permissions.deleteGroup")}
                </Button>
              ) : null}
            </header>
            {selectedGroup ? (
              <div className="control-panel-service-detail">
                <div className="control-panel-service-summary">
                  <span><strong>{i18n.t("controlPanel.permissions.groupId")}</strong><code>{selectedGroup.groupId}</code></span>
                  <span><strong>{i18n.t("controlPanel.permissions.realm")}</strong><em>{selectedGroup.realmId ?? "internal"}</em></span>
                  <span><strong>{i18n.t("controlPanel.permissions.updatedAt")}</strong><em>{compactDateTimeLabel(selectedGroup.updatedAt)}</em></span>
                </div>
                <div className="control-panel-service-form control-panel-service-edit-form">
                  <FormGroup label={i18n.t("controlPanel.permissions.displayName")}>
                    <InputGroup value={editGroup.displayName} onChange={(event) => updateEditGroupForm({ displayName: event.currentTarget.value })} />
                  </FormGroup>
                  <FormGroup label={i18n.t("controlPanel.permissions.status")}>
                    <HTMLSelect fill value={editGroup.status} onChange={(event) => updateEditGroupForm({ status: event.currentTarget.value as PlatformAuthGroup["status"] })}>
                      <option value="active">{i18n.t("controlPanel.permissions.active")}</option>
                      <option value="disabled">{i18n.t("controlPanel.permissions.disabled")}</option>
                    </HTMLSelect>
                  </FormGroup>
                  <FormGroup className="control-panel-service-form-wide" label={i18n.t("controlPanel.permissions.description")}>
                    <TextArea fill rows={2} value={editGroup.description} onChange={(event) => updateEditGroupForm({ description: event.currentTarget.value })} />
                  </FormGroup>
                  <AuthorizationChoiceField
                    label={i18n.t("controlPanel.permissions.roles")}
                    options={roleOptions}
                    placeholder={i18n.t("controlPanel.permissions.selectRoles")}
                    value={editGroup.roles}
                    onChange={(roles) => updateEditGroupForm({ roles })}
                  />
                  <AuthorizationChoiceField
                    className="control-panel-service-form-wide"
                    label={i18n.t("controlPanel.permissions.directPermissions")}
                    options={permissionOptions}
                    placeholder={i18n.t("controlPanel.permissions.selectPermissions")}
                    value={editGroup.permissions}
                    onChange={(permissions) => updateEditGroupForm({ permissions })}
                  />
                  <PrincipalSecurityFields value={editGroup} onChange={updateEditGroupForm} />
                  <div className="control-panel-service-form-actions"><Button intent="primary" loading={savingGroup} onClick={() => void updateSelectedGroup()}>{i18n.t("common.save")}</Button></div>
                </div>
              </div>
            ) : <p className="control-panel-home-empty">{i18n.t("controlPanel.permissions.noGroupSelected")}</p>}
          </section>
          </section>
        ) : null}
      </div>
    </>
  );
}
