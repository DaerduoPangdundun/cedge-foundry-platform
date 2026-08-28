import { apiGet } from "../../../shared/api";
import { collectCursorPages } from "../../../shared/cursorPagination";
import { mapWithConcurrency } from "../../../shared/mapWithConcurrency";
import type {
  PlatformAuthApiKeysResponse,
  PlatformAuthAdminSessionListCursor,
  PlatformAuthAdminSessionsResponse,
  PlatformAuthAuditEventsResponse,
  PlatformAuthGroupsResponse,
  PlatformAuthIdentitySourcesResponse,
  PlatformAuthServiceAccount,
  PlatformAuthServiceAccountsResponse,
  PlatformAuthSessionRecord,
  PlatformAuthUsersResponse
} from "../../../shared/types";

export type AdminSessionDirectoryView = "active" | "all";

const DEFAULT_DIRECTORY_PAGE_SIZE = 100;
const DEFAULT_EXPORT_ITEM_LIMIT = 100_000;
const SERVICE_ACCOUNT_KEY_CONCURRENCY = 4;

type DirectoryFetcher<TResponse> = (path: string, signal?: AbortSignal) => Promise<TResponse>;

interface CompleteDirectoryOptions<TResponse> {
  fetcher?: DirectoryFetcher<TResponse>;
  maxItems?: number;
  signal?: AbortSignal;
}

export function adminSessionsPath(
  view: AdminSessionDirectoryView,
  cursor?: PlatformAuthAdminSessionListCursor,
  limit = DEFAULT_DIRECTORY_PAGE_SIZE
): string {
  const params = new URLSearchParams({ limit: String(limit), status: view });
  if (cursor) {
    params.set("cursorIssuedAt", cursor.issuedAt);
    params.set("cursorSessionId", cursor.sessionId);
  }
  return `/api/auth/admin/sessions?${params.toString()}`;
}

export function identitySourceDirectoryPath(
  cursor?: PlatformAuthIdentitySourcesResponse["page"]["nextCursor"],
  limit = DEFAULT_DIRECTORY_PAGE_SIZE
): string {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) {
    params.set("cursorName", cursor.name);
    params.set("cursorSourceId", cursor.sourceId);
  }
  return `/api/auth/identity-sources?${params.toString()}`;
}

export function userDirectoryPath(
  cursor?: PlatformAuthUsersResponse["page"]["nextCursor"],
  limit = DEFAULT_DIRECTORY_PAGE_SIZE
): string {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) {
    params.set("cursorUsername", cursor.username);
    params.set("cursorUserId", cursor.userId);
  }
  return `/api/auth/users?${params.toString()}`;
}

export function groupDirectoryPath(
  cursor?: PlatformAuthGroupsResponse["page"]["nextCursor"],
  limit = DEFAULT_DIRECTORY_PAGE_SIZE
): string {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) {
    params.set("cursorName", cursor.name);
    params.set("cursorGroupId", cursor.groupId);
  }
  return `/api/auth/groups?${params.toString()}`;
}

export function auditEventDirectoryPath(
  cursor?: PlatformAuthAuditEventsResponse["page"]["nextCursor"],
  limit = DEFAULT_DIRECTORY_PAGE_SIZE
): string {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) {
    params.set("cursorCreatedAt", cursor.createdAt);
    params.set("cursorEventId", cursor.eventId);
  }
  return `/api/auth/events?${params.toString()}`;
}

export function serviceAccountDirectoryPath(
  cursor?: PlatformAuthServiceAccountsResponse["page"]["nextCursor"],
  limit = DEFAULT_DIRECTORY_PAGE_SIZE
): string {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) {
    params.set("cursorName", cursor.name);
    params.set("cursorServiceAccountId", cursor.serviceAccountId);
  }
  return `/api/auth/service-accounts?${params.toString()}`;
}

export function serviceAccountApiKeyDirectoryPath(
  serviceAccountId: string,
  cursor?: PlatformAuthApiKeysResponse["page"]["nextCursor"],
  limit = DEFAULT_DIRECTORY_PAGE_SIZE
): string {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) {
    params.set("cursorCreatedAt", cursor.createdAt);
    params.set("cursorApiKeyId", cursor.apiKeyId);
  }
  return `/api/auth/service-accounts/${encodeURIComponent(serviceAccountId)}/api-keys?${params.toString()}`;
}

export async function loadCompleteAdminSessionDirectory(
  options: CompleteDirectoryOptions<PlatformAuthAdminSessionsResponse> = {}
): Promise<PlatformAuthSessionRecord[]> {
  let expectedTotal: number | undefined;
  const result = await collectCursorPages({
    context: "admin session directory",
    cursorKey: (cursor: PlatformAuthAdminSessionListCursor) => `${cursor.issuedAt}\u0000${cursor.sessionId}`,
    items: (page: PlatformAuthAdminSessionsResponse) => page.items,
    itemKey: (session) => session.sessionId,
    loadPage: async (cursor, signal) => {
      const response = await fetchDirectoryPage(
        options.fetcher,
        adminSessionsPath("all", cursor),
        signal
      );
      expectedTotal ??= response.summary.total;
      return response;
    },
    maxItems: options.maxItems ?? DEFAULT_EXPORT_ITEM_LIMIT,
    nextCursor: (page) => page.page.nextCursor,
    shouldStop: ({ items }) => expectedTotal !== undefined && items.length >= expectedTotal,
    signal: options.signal
  });
  assertCompleteDirectory("admin session directory", result.items.length, expectedTotal);
  return result.items;
}

export async function loadCompleteIdentitySourceDirectory(
  options: CompleteDirectoryOptions<PlatformAuthIdentitySourcesResponse> = {}
): Promise<PlatformAuthIdentitySourcesResponse["items"]> {
  let expectedTotal: number | undefined;
  const result = await collectCursorPages({
    context: "identity source directory",
    cursorKey: (cursor: NonNullable<PlatformAuthIdentitySourcesResponse["page"]["nextCursor"]>) =>
      `${cursor.name}\u0000${cursor.sourceId}`,
    items: (page: PlatformAuthIdentitySourcesResponse) => page.items,
    itemKey: (source) => source.sourceId,
    loadPage: async (cursor, signal) => {
      const response = await fetchDirectoryPage(
        options.fetcher,
        identitySourceDirectoryPath(cursor),
        signal
      );
      expectedTotal ??= response.summary.total;
      return response;
    },
    maxItems: options.maxItems ?? DEFAULT_EXPORT_ITEM_LIMIT,
    nextCursor: (page) => page.page.nextCursor,
    shouldStop: ({ items }) => expectedTotal !== undefined && items.length >= expectedTotal,
    signal: options.signal
  });
  assertCompleteDirectory("identity source directory", result.items.length, expectedTotal);
  return result.items;
}

export async function loadCompleteUserDirectory(
  options: CompleteDirectoryOptions<PlatformAuthUsersResponse> = {}
): Promise<PlatformAuthUsersResponse["items"]> {
  let expectedTotal: number | undefined;
  const result = await collectCursorPages({
    context: "user directory",
    cursorKey: (cursor: NonNullable<PlatformAuthUsersResponse["page"]["nextCursor"]>) =>
      `${cursor.username}\u0000${cursor.userId}`,
    items: (page: PlatformAuthUsersResponse) => page.items,
    itemKey: (user) => user.userId,
    loadPage: async (cursor, signal) => {
      const response = await fetchDirectoryPage(options.fetcher, userDirectoryPath(cursor), signal);
      expectedTotal ??= response.summary.total;
      return response;
    },
    maxItems: options.maxItems ?? DEFAULT_EXPORT_ITEM_LIMIT,
    nextCursor: (page) => page.page.nextCursor,
    shouldStop: ({ items }) => expectedTotal !== undefined && items.length >= expectedTotal,
    signal: options.signal
  });
  assertCompleteDirectory("user directory", result.items.length, expectedTotal);
  return result.items;
}

export async function loadCompleteGroupDirectory(
  options: CompleteDirectoryOptions<PlatformAuthGroupsResponse> = {}
): Promise<PlatformAuthGroupsResponse["items"]> {
  let expectedTotal: number | undefined;
  const result = await collectCursorPages({
    context: "group directory",
    cursorKey: (cursor: NonNullable<PlatformAuthGroupsResponse["page"]["nextCursor"]>) =>
      `${cursor.name}\u0000${cursor.groupId}`,
    items: (page: PlatformAuthGroupsResponse) => page.items,
    itemKey: (group) => group.groupId,
    loadPage: async (cursor, signal) => {
      const response = await fetchDirectoryPage(options.fetcher, groupDirectoryPath(cursor), signal);
      expectedTotal ??= response.summary.total;
      return response;
    },
    maxItems: options.maxItems ?? DEFAULT_EXPORT_ITEM_LIMIT,
    nextCursor: (page) => page.page.nextCursor,
    shouldStop: ({ items }) => expectedTotal !== undefined && items.length >= expectedTotal,
    signal: options.signal
  });
  assertCompleteDirectory("group directory", result.items.length, expectedTotal);
  return result.items;
}

export async function loadCompleteAuditEventDirectory(
  options: CompleteDirectoryOptions<PlatformAuthAuditEventsResponse> = {}
): Promise<PlatformAuthAuditEventsResponse["items"]> {
  let expectedTotal: number | undefined;
  const result = await collectCursorPages({
    context: "audit event directory",
    cursorKey: (cursor: NonNullable<PlatformAuthAuditEventsResponse["page"]["nextCursor"]>) =>
      `${cursor.createdAt}\u0000${cursor.eventId}`,
    items: (page: PlatformAuthAuditEventsResponse) => page.items,
    itemKey: (event) => event.eventId,
    loadPage: async (cursor, signal) => {
      const response = await fetchDirectoryPage(
        options.fetcher,
        auditEventDirectoryPath(cursor, 500),
        signal
      );
      expectedTotal ??= response.summary.total;
      return response;
    },
    maxItems: options.maxItems ?? DEFAULT_EXPORT_ITEM_LIMIT,
    nextCursor: (page) => page.page.nextCursor,
    shouldStop: ({ items }) => expectedTotal !== undefined && items.length >= expectedTotal,
    signal: options.signal
  });
  assertCompleteDirectory("audit event directory", result.items.length, expectedTotal);
  return result.items;
}

interface CompleteServiceAccountDirectoryOptions
  extends CompleteDirectoryOptions<PlatformAuthServiceAccountsResponse> {
  apiKeyFetcher?: DirectoryFetcher<PlatformAuthApiKeysResponse>;
  apiKeyConcurrency?: number;
  maxApiKeysPerAccount?: number;
}

export async function loadCompleteServiceAccountDirectory(
  options: CompleteServiceAccountDirectoryOptions = {}
): Promise<PlatformAuthServiceAccount[]> {
  let expectedTotal: number | undefined;
  const result = await collectCursorPages({
    context: "service account directory",
    cursorKey: (cursor: NonNullable<PlatformAuthServiceAccountsResponse["page"]["nextCursor"]>) =>
      `${cursor.name}\u0000${cursor.serviceAccountId}`,
    items: (page: PlatformAuthServiceAccountsResponse) => page.items,
    itemKey: (account) => account.serviceAccountId,
    loadPage: async (cursor, signal) => {
      const response = await fetchDirectoryPage(
        options.fetcher,
        serviceAccountDirectoryPath(cursor),
        signal
      );
      expectedTotal ??= response.summary.total;
      return response;
    },
    maxItems: options.maxItems ?? DEFAULT_EXPORT_ITEM_LIMIT,
    nextCursor: (page) => page.page.nextCursor,
    shouldStop: ({ items }) => expectedTotal !== undefined && items.length >= expectedTotal,
    signal: options.signal
  });
  assertCompleteDirectory("service account directory", result.items.length, expectedTotal);
  return mapWithConcurrency(
    result.items,
    options.apiKeyConcurrency ?? SERVICE_ACCOUNT_KEY_CONCURRENCY,
    async (account) => ({
      ...account,
      apiKeys: await loadCompleteServiceAccountApiKeyDirectory(account, {
        fetcher: options.apiKeyFetcher,
        maxItems: options.maxApiKeysPerAccount,
        signal: options.signal
      }),
      apiKeyPage: {
        limit: account.apiKeyPage.limit,
        nextCursor: null
      }
    })
  );
}

export async function loadCompleteServiceAccountApiKeyDirectory(
  account: PlatformAuthServiceAccount,
  options: CompleteDirectoryOptions<PlatformAuthApiKeysResponse> = {}
): Promise<PlatformAuthApiKeysResponse["items"]> {
  let initialPagePending = true;
  const result = await collectCursorPages({
    context: `service account ${account.serviceAccountId} API key directory`,
    cursorKey: (cursor: NonNullable<PlatformAuthApiKeysResponse["page"]["nextCursor"]>) =>
      `${cursor.createdAt}\u0000${cursor.apiKeyId}`,
    items: (page: PlatformAuthApiKeysResponse) => page.items,
    itemKey: (apiKey) => apiKey.apiKeyId,
    loadPage: async (cursor, signal) => {
      if (initialPagePending) {
        initialPagePending = false;
        return {
          ok: true as const,
          serviceAccountId: account.serviceAccountId,
          items: account.apiKeys,
          summary: account.apiKeySummary,
          page: account.apiKeyPage
        };
      }
      return fetchDirectoryPage(
        options.fetcher,
        serviceAccountApiKeyDirectoryPath(account.serviceAccountId, cursor),
        signal
      );
    },
    maxItems: options.maxItems ?? DEFAULT_EXPORT_ITEM_LIMIT,
    nextCursor: (page) => page.page.nextCursor,
    shouldStop: ({ items }) => items.length >= account.apiKeySummary.total,
    signal: options.signal
  });
  assertCompleteDirectory(
    `service account ${account.serviceAccountId} API key directory`,
    result.items.length,
    account.apiKeySummary.total
  );
  return result.items;
}

async function fetchDirectoryPage<TResponse>(
  fetcher: DirectoryFetcher<TResponse> | undefined,
  path: string,
  signal: AbortSignal | undefined
): Promise<TResponse> {
  if (fetcher) return signal ? fetcher(path, signal) : fetcher(path);
  return signal ? apiGet<TResponse>(path, { signal }) : apiGet<TResponse>(path);
}

function assertCompleteDirectory(context: string, actual: number, expected: number | undefined): void {
  if (expected === undefined) throw new Error(`${context} returned no summary`);
  if (actual < expected) throw new Error(`${context} ended early (${actual}/${expected})`);
}
