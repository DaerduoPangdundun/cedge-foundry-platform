import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import {
  NOTEPAD_COLLABORATION_PROTOCOL_VERSION,
  notepadCollaborationRoomName,
  type NotepadCollaborationAccess,
  type NotepadCollaborationRoomId
} from "#shared/notepad";
import {
  decodeBoundedBase64UrlJson,
  PLATFORM_SIGNED_TOKEN_MAX_ENCODED_CHARS
} from "../../core/limits/platform_bounded_encoding.js";

const NOTEPAD_COLLABORATION_TOKEN_PREFIX = "npc1";
const DEFAULT_TOKEN_TTL_SECONDS = 5 * 60;
const MAX_TOKEN_TTL_SECONDS = 15 * 60;

export interface PlatformNotepadCollaborationTokenPayload {
  version: typeof NOTEPAD_COLLABORATION_PROTOCOL_VERSION;
  subject: string;
  actorGroups: string[];
  projectManage: boolean;
  room: NotepadCollaborationRoomId;
  roomName: string;
  access: NotepadCollaborationAccess;
  issuedAt: number;
  expiresAt: number;
  tokenId: string;
}

export interface IssuePlatformNotepadCollaborationTokenRequest {
  subject: string;
  actorGroups?: string[];
  projectManage?: boolean;
  room: NotepadCollaborationRoomId;
  access: NotepadCollaborationAccess;
  ttlSeconds?: number;
}

export type VerifyPlatformNotepadCollaborationTokenResult =
  | { ok: true; payload: PlatformNotepadCollaborationTokenPayload }
  | { ok: false; reason: string };

export function issuePlatformNotepadCollaborationToken(
  request: IssuePlatformNotepadCollaborationTokenRequest,
  secret: string,
  now = new Date()
): { accessToken: string; expiresAt: string; payload: PlatformNotepadCollaborationTokenPayload } {
  const subject = requiredText(request.subject, "Notepad collaboration subject");
  const signingSecret = requiredText(secret, "Notepad collaboration signing secret");
  const ttlSeconds = boundedTtlSeconds(request.ttlSeconds);
  const issuedAt = Math.floor(now.getTime() / 1000);
  const room = normalizedRoom(request.room);
  const payload: PlatformNotepadCollaborationTokenPayload = {
    version: NOTEPAD_COLLABORATION_PROTOCOL_VERSION,
    subject,
    actorGroups: normalizedActorGroups(request.actorGroups),
    projectManage: request.projectManage === true,
    room,
    roomName: notepadCollaborationRoomName(room),
    access: request.access,
    issuedAt,
    expiresAt: issuedAt + ttlSeconds,
    tokenId: randomUUID()
  };
  const payloadPart = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = tokenSignature(payloadPart, signingSecret);
  return {
    accessToken: `${NOTEPAD_COLLABORATION_TOKEN_PREFIX}.${payloadPart}.${signature}`,
    expiresAt: new Date(payload.expiresAt * 1000).toISOString(),
    payload
  };
}

export function verifyPlatformNotepadCollaborationToken(
  token: string,
  secret: string,
  expectedRoomName?: string,
  now = new Date()
): VerifyPlatformNotepadCollaborationTokenResult {
  if (token.length > PLATFORM_SIGNED_TOKEN_MAX_ENCODED_CHARS) {
    return { ok: false, reason: "invalid Notepad collaboration token" };
  }
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== NOTEPAD_COLLABORATION_TOKEN_PREFIX) {
    return { ok: false, reason: "invalid Notepad collaboration token" };
  }
  const [, payloadPart, signature] = parts;
  const expectedSignature = tokenSignature(payloadPart, secret);
  if (!constantTimeTextEqual(signature, expectedSignature)) {
    return { ok: false, reason: "invalid Notepad collaboration signature" };
  }
  let value: unknown;
  try {
    value = decodeBoundedBase64UrlJson(
      payloadPart,
      PLATFORM_SIGNED_TOKEN_MAX_ENCODED_CHARS,
      "Notepad collaboration payload"
    );
  } catch {
    return { ok: false, reason: "invalid Notepad collaboration payload" };
  }
  if (!isPlatformNotepadCollaborationTokenPayload(value)) {
    return { ok: false, reason: "invalid Notepad collaboration claims" };
  }
  const canonicalRoomName = notepadCollaborationRoomName(value.room);
  if (value.roomName !== canonicalRoomName || (expectedRoomName && value.roomName !== expectedRoomName)) {
    return { ok: false, reason: "Notepad collaboration room mismatch" };
  }
  const nowSeconds = Math.floor(now.getTime() / 1000);
  if (value.expiresAt <= nowSeconds) {
    return { ok: false, reason: "Notepad collaboration token expired" };
  }
  if (value.issuedAt > nowSeconds + 30 || value.expiresAt - value.issuedAt > MAX_TOKEN_TTL_SECONDS) {
    return { ok: false, reason: "invalid Notepad collaboration token lifetime" };
  }
  return { ok: true, payload: value };
}

function tokenSignature(payloadPart: string, secret: string): string {
  return createHmac("sha256", requiredText(secret, "Notepad collaboration signing secret"))
    .update(`${NOTEPAD_COLLABORATION_TOKEN_PREFIX}.${payloadPart}`)
    .digest("base64url");
}

function boundedTtlSeconds(value: number | undefined): number {
  const ttl = value === undefined ? DEFAULT_TOKEN_TTL_SECONDS : Math.floor(value);
  if (!Number.isFinite(ttl) || ttl <= 0 || ttl > MAX_TOKEN_TTL_SECONDS) {
    throw new Error(`Notepad collaboration token TTL must be between 1 and ${MAX_TOKEN_TTL_SECONDS} seconds`);
  }
  return ttl;
}

function normalizedRoom(room: NotepadCollaborationRoomId): NotepadCollaborationRoomId {
  return {
    organizationId: requiredText(room.organizationId, "Notepad organization id"),
    spaceId: requiredText(room.spaceId, "Notepad space id"),
    projectId: requiredText(room.projectId, "Notepad project id"),
    documentId: requiredText(room.documentId, "Notepad document id")
  };
}

function isPlatformNotepadCollaborationTokenPayload(value: unknown): value is PlatformNotepadCollaborationTokenPayload {
  if (!isRecord(value)) return false;
  return value.version === NOTEPAD_COLLABORATION_PROTOCOL_VERSION
    && typeof value.subject === "string" && Boolean(value.subject.trim())
    && isStringArray(value.actorGroups)
    && typeof value.projectManage === "boolean"
    && isRoom(value.room)
    && typeof value.roomName === "string" && Boolean(value.roomName)
    && (value.access === "read" || value.access === "write")
    && Number.isInteger(value.issuedAt)
    && Number.isInteger(value.expiresAt)
    && typeof value.tokenId === "string" && Boolean(value.tokenId);
}

function normalizedActorGroups(values: string[] | undefined): string[] {
  if (!values) return [];
  return Array.from(new Set(values.map((value) => requiredText(value, "Notepad collaboration actor group"))));
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value)
    && value.length <= 1_000
    && value.every((item) => typeof item === "string" && Boolean(item.trim()));
}

function isRoom(value: unknown): value is NotepadCollaborationRoomId {
  return isRecord(value)
    && ["organizationId", "spaceId", "projectId", "documentId"]
      .every((key) => typeof value[key] === "string" && Boolean(String(value[key]).trim()));
}

function requiredText(value: string, label: string): string {
  const normalized = value.trim();
  if (!normalized) throw new Error(`${label} is required`);
  return normalized;
}

function constantTimeTextEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
