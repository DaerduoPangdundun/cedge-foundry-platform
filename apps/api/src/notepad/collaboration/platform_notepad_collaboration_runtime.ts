import type { Server as HttpServer } from "node:http";
import { join } from "node:path";
import type pg from "pg";
import {
  NOTEPAD_COLLABORATION_PROTOCOL_VERSION,
  notepadCollaborationRoomName,
  type NotepadCollaborationAccess,
  type NotepadCollaborationRoomId,
  type NotepadCollaborationSessionDescriptor
} from "#shared/notepad";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { platformRedisUrl } from "../../core/redis/platform_redis.js";
import { envValue } from "../../core/runtime/runtime_env.js";
import {
  issuePlatformNotepadCollaborationToken,
  verifyPlatformNotepadCollaborationToken
} from "./platform_notepad_collaboration_access.js";
import { configurePlatformNotepadCollaborationSecret } from "./platform_notepad_collaboration_secret.js";
import {
  createPlatformNotepadCollaborationServer,
  type PlatformNotepadCollaborationContext
} from "./platform_notepad_collaboration_server.js";
import {
  initializePlatformNotepadCollaborationDocument,
  projectPlatformNotepadCollaborationDocument
} from "./platform_notepad_collaboration_project_bridge.js";
import {
  PlatformNotepadFileCollaborationStore,
  PlatformNotepadPostgresCollaborationStore,
  type PlatformNotepadCollaborationStore
} from "./persistence/platform_notepad_collaboration_store.js";
import { createPlatformNotepadCollaborationRedis } from "./redis/platform_notepad_collaboration_redis.js";

export interface IssuePlatformNotepadCollaborationSessionRequest {
  principalId: string;
  actorGroups?: string[];
  projectManage?: boolean;
  room: NotepadCollaborationRoomId;
  access: NotepadCollaborationAccess;
}

export interface PlatformNotepadCollaborationSessionService {
  issueSession(
    request: IssuePlatformNotepadCollaborationSessionRequest
  ): NotepadCollaborationSessionDescriptor;
}

export interface PlatformNotepadCollaborationRuntime
  extends PlatformNotepadCollaborationSessionService {
  start(server: HttpServer): Promise<void>;
  stop(): Promise<void>;
  isStarted(): boolean;
  storageBackend(): "file" | "postgres" | "custom";
  fanoutBackend(): "redis" | "none";
}

export interface CreatePlatformNotepadCollaborationRuntimeOptions {
  appRoot: string;
  projects: PlatformProjectService;
  persistence?: PlatformPersistenceService;
  websocketPath?: string;
  secret?: string;
  store?: PlatformNotepadCollaborationStore;
  tokenTtlSeconds?: number;
  redisUrl?: string;
  instanceId?: string;
  allowedOrigins?: string[];
}

export function platformNotepadCollaborationEnabled(): boolean {
  return envValue("PLATFORM_NOTEPAD_COLLABORATION_ENABLED")?.toLowerCase() !== "false";
}

export function createPlatformNotepadCollaborationRuntime(
  options: CreatePlatformNotepadCollaborationRuntimeOptions
): PlatformNotepadCollaborationRuntime {
  const websocketPath = normalizeWebsocketPath(
    options.websocketPath ?? envValue("PLATFORM_NOTEPAD_COLLABORATION_PATH")
  );
  const secret = options.secret ?? configurePlatformNotepadCollaborationSecret(options.appRoot);
  const store = options.store ?? createDefaultCollaborationStore(options);
  const redisUrl = options.redisUrl ?? platformRedisUrl();
  const redisEnabled = platformNotepadCollaborationRedisEnabled(redisUrl);
  const redis = redisEnabled
    ? createPlatformNotepadCollaborationRedis({
        url: requireRedisUrl(redisUrl),
        identifier: options.instanceId,
        loadSnapshot: (context) => store.load(context)
      })
    : undefined;
  let started = false;
  const server = createPlatformNotepadCollaborationServer({
    store,
    allowedOrigins: options.allowedOrigins ?? configuredCollaborationOrigins(),
    ...(redis ? { extensions: [redis] } : {}),
    async authorize({ token, documentName }) {
      const verified = verifyPlatformNotepadCollaborationToken(token, secret, documentName);
      if (!verified.ok) {
        console.warn(`[notepad-collaboration] Authorization denied for ${documentName}: ${verified.reason}`);
        return null;
      }
      return tokenContext(verified.payload);
    },
    initializeDocument: (context) =>
      initializePlatformNotepadCollaborationDocument(options.projects, context),
    projectDocument: (context) =>
      projectPlatformNotepadCollaborationDocument(options.projects, context, () => store.load(context))
  });

  let shutdown: Promise<void> | undefined;
  return {
    async start(httpServer) {
      if (started) return;
      server.attach(httpServer, websocketPath);
      started = true;
    },
    stop() {
      if (shutdown) return shutdown;
      if (!started) return Promise.resolve();
      started = false;
      shutdown = server.destroy();
      return shutdown;
    },
    isStarted: () => started,
    storageBackend: () => store.backend ?? "custom",
    fanoutBackend: () => redis ? "redis" : "none",
    issueSession(request) {
      if (!started) throw new Error("Notepad collaboration service is not running");
      const roomName = notepadCollaborationRoomName(request.room);
      const issued = issuePlatformNotepadCollaborationToken({
        subject: request.principalId,
        actorGroups: request.actorGroups,
        projectManage: request.projectManage,
        room: request.room,
        access: request.access,
        ttlSeconds: options.tokenTtlSeconds
      }, secret);
      return {
        protocolVersion: NOTEPAD_COLLABORATION_PROTOCOL_VERSION,
        room: structuredClone(request.room),
        roomName,
        websocketPath,
        accessToken: issued.accessToken,
        access: request.access,
        expiresAt: issued.expiresAt
      };
    }
  };
}

function configuredCollaborationOrigins(): string[] {
  return [
    envValue("PLATFORM_PUBLIC_ORIGIN"),
    ...(envValue("PLATFORM_CORS_ALLOW_ORIGINS") ?? "").split(",")
  ].map((value) => value?.trim()).filter((value): value is string => Boolean(value) && value !== "*");
}

function platformNotepadCollaborationRedisEnabled(redisUrl: string | undefined): boolean {
  const configured = envValue("PLATFORM_NOTEPAD_COLLABORATION_REDIS_ENABLED")?.toLowerCase();
  if (configured === "false") return false;
  if (configured === "true") return true;
  return Boolean(redisUrl);
}

function requireRedisUrl(redisUrl: string | undefined): string {
  if (!redisUrl) {
    throw new Error(
      "PLATFORM_NOTEPAD_COLLABORATION_REDIS_ENABLED=true requires PLATFORM_REDIS_URL or FOUNDRY_REDIS_URL"
    );
  }
  return redisUrl;
}

type PostgresInternalAdapterProvider = PlatformPersistenceService & {
  postgresPoolForInternalAdapters(): pg.Pool;
};

function createDefaultCollaborationStore(
  options: CreatePlatformNotepadCollaborationRuntimeOptions
): PlatformNotepadCollaborationStore {
  const postgres = postgresInternalAdapter(options.persistence);
  const configured = envValue("PLATFORM_NOTEPAD_COLLABORATION_STORE_BACKEND")?.toLowerCase();
  const backend = configured || (postgres ? "postgres" : "file");
  if (backend === "file") {
    return new PlatformNotepadFileCollaborationStore(
      envValue("PLATFORM_NOTEPAD_COLLABORATION_STORE_ROOT")
        ?? join(options.appRoot, ".foundry", "notepad-collaboration")
    );
  }
  if (backend === "postgres") {
    if (!postgres) {
      throw new Error(
        "PLATFORM_NOTEPAD_COLLABORATION_STORE_BACKEND=postgres requires PostgreSQL platform persistence"
      );
    }
    return new PlatformNotepadPostgresCollaborationStore({
      pool: postgres.postgresPoolForInternalAdapters(),
      ready: () => postgres.ready()
    });
  }
  throw new Error(
    `Unsupported PLATFORM_NOTEPAD_COLLABORATION_STORE_BACKEND: ${configured}. Expected postgres or file.`
  );
}

function postgresInternalAdapter(
  persistence: PlatformPersistenceService | undefined
): PostgresInternalAdapterProvider | undefined {
  if (
    persistence
    && typeof (persistence as Partial<PostgresInternalAdapterProvider>).postgresPoolForInternalAdapters === "function"
  ) {
    return persistence as PostgresInternalAdapterProvider;
  }
  return undefined;
}

function tokenContext(payload: {
  subject: string;
  actorGroups: string[];
  projectManage: boolean;
  room: NotepadCollaborationRoomId;
  access: NotepadCollaborationAccess;
  tokenId: string;
}): PlatformNotepadCollaborationContext {
  return {
    principalId: payload.subject,
    actorGroups: [...payload.actorGroups],
    projectManage: payload.projectManage,
    organizationId: payload.room.organizationId,
    spaceId: payload.room.spaceId,
    projectId: payload.room.projectId,
    documentId: payload.room.documentId,
    access: payload.access,
    tokenId: payload.tokenId
  };
}

function normalizeWebsocketPath(value: string | undefined): string {
  const normalized = (value?.trim() || "/notepad-collaboration").replace(/\/+$/u, "");
  if (!normalized.startsWith("/") || normalized.startsWith("//") || normalized.includes("://")) {
    throw new Error("PLATFORM_NOTEPAD_COLLABORATION_PATH must be a same-origin absolute path");
  }
  return normalized || "/notepad-collaboration";
}
