import { randomUUID } from "node:crypto";
import type {
  PlatformAdminContactReason,
  PlatformAdminContactRequest,
  PlatformAdminContactResponse
} from "#shared";
import type { PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";
import { createPostgresPlatformSupportRepository } from "./platform_support_postgres_repository.js";

const ADMIN_CONTACT_REASONS = new Set<PlatformAdminContactReason>([
  "access",
  "password",
  "registration",
  "technical",
  "other"
]);
const ADMIN_CONTACT_RETENTION_DAYS = 180;

export interface PlatformSupportAdminContactActor {
  userId?: string;
  username?: string;
  email?: string;
  displayName?: string;
  principalId?: string;
  principalSource?: string;
}

export interface PlatformSupportAdminContactContext {
  tenant: PlatformTenantScope;
  actor?: PlatformSupportAdminContactActor;
  userAgent?: string;
  ipAddress?: string;
}

export interface PlatformSupportAdminContactRecord {
  tenant: PlatformTenantScope;
  requestId: string;
  createdAt: Date;
  expiresAt: Date;
  source: string;
  reason: PlatformAdminContactReason;
  name?: string;
  contact: string;
  subject?: string;
  message: string;
  accountUserId?: string;
  accountUsername?: string;
  accountEmail?: string;
  pageUrl?: string;
  userAgent?: string;
  ipAddress?: string;
  metadata: Record<string, unknown>;
}

export interface PlatformSupportRepository {
  insertAdminContactRequest(record: PlatformSupportAdminContactRecord): Promise<void>;
}

export interface PlatformSupportService {
  createAdminContactRequest(
    request: PlatformAdminContactRequest,
    context: PlatformSupportAdminContactContext
  ): Promise<PlatformAdminContactResponse>;
}

export class PlatformSupportError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export function createPlatformSupportService(
  repository: PlatformSupportRepository = createPostgresPlatformSupportRepository()
): PlatformSupportService {
  return {
    createAdminContactRequest: async (request, context) => {
      const normalized = normalizeAdminContactRequest(request);
      const accountContact = context.actor?.email || context.actor?.username;
      const contact = normalized.contact || accountContact;
      if (!contact) throw new PlatformSupportError("contact is required", 400);

      const createdAt = new Date();
      const expiresAt = new Date(createdAt.getTime() + ADMIN_CONTACT_RETENTION_DAYS * 24 * 60 * 60 * 1_000);
      const requestId = `admin_contact_${randomUUID()}`;
      await repository.insertAdminContactRequest({
        tenant: context.tenant,
        requestId,
        createdAt,
        expiresAt,
        source: normalized.source,
        reason: normalized.reason,
        name: normalized.name || context.actor?.displayName,
        contact,
        subject: normalized.subject,
        message: normalized.message,
        accountUserId: context.actor?.userId,
        accountUsername: context.actor?.username,
        accountEmail: context.actor?.email,
        pageUrl: normalized.pageUrl,
        userAgent: context.userAgent,
        ipAddress: context.ipAddress,
        metadata: {
          authenticated: Boolean(context.actor),
          principalId: context.actor?.principalId,
          principalSource: context.actor?.principalSource
        }
      });
      return {
        ok: true,
        createdAt: createdAt.toISOString(),
        requestId,
        status: "open"
      };
    }
  };
}

type NormalizedAdminContactRequest = Required<Omit<
  PlatformAdminContactRequest,
  "contact" | "name" | "pageUrl" | "subject"
>> & {
  contact?: string;
  name?: string;
  pageUrl?: string;
  subject?: string;
};

function normalizeAdminContactRequest(body: PlatformAdminContactRequest): NormalizedAdminContactRequest {
  const reason = ADMIN_CONTACT_REASONS.has(body.reason as PlatformAdminContactReason)
    ? body.reason as PlatformAdminContactReason
    : "other";
  const message = cleanText(body.message, 4_000);
  if (!message) throw new PlatformSupportError("message is required", 400);
  return {
    contact: cleanText(body.contact, 240),
    message,
    name: cleanText(body.name, 160),
    pageUrl: cleanText(body.pageUrl, 1_000),
    reason,
    source: cleanText(body.source, 120) || "unknown",
    subject: cleanText(body.subject, 180)
  };
}

function cleanText(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  if (!text) return undefined;
  return text.length > maxLength ? text.slice(0, maxLength) : text;
}
