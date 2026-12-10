import type { IncomingMessage, Server as HttpServer } from "node:http";
import type { Duplex } from "node:stream";
import {
  Hocuspocus,
  type Extension
} from "@hocuspocus/server";
import { WebSocketServer, type RawData } from "ws";
import * as Y from "yjs";
import type { NotepadCollaborationAccess } from "#shared/notepad";
import type { PlatformNotepadCollaborationStore } from "./persistence/platform_notepad_collaboration_store.js";
import { createNotepadCollaborationWriteQueue } from "./persistence/platform_notepad_collaboration_writes.js";

export interface PlatformNotepadCollaborationContext {
  principalId: string;
  actorGroups: string[];
  projectManage: boolean;
  organizationId: string;
  spaceId: string;
  projectId: string;
  documentId: string;
  access: NotepadCollaborationAccess;
  tokenId: string;
}

export interface PlatformNotepadCollaborationAuthorizationRequest {
  token: string;
  documentName: string;
  headers: Headers;
}

export interface CreatePlatformNotepadCollaborationServerOptions {
  extensions?: Extension[];
  allowedOrigins?: string[];
  store: PlatformNotepadCollaborationStore;
  authorize(
    request: PlatformNotepadCollaborationAuthorizationRequest
  ): Promise<PlatformNotepadCollaborationContext | null>;
  initializeDocument?(
    context: PlatformNotepadCollaborationContext
  ): Promise<Uint8Array | null>;
  projectDocument?(context: PlatformNotepadCollaborationContext): Promise<void>;
}

export interface PlatformNotepadCollaborationServer {
  attach(server: HttpServer, path: string): void;
  destroy(): Promise<void>;
}

export function createPlatformNotepadCollaborationServer(
  options: CreatePlatformNotepadCollaborationServerOptions
): PlatformNotepadCollaborationServer {
  const durableWrites = options.store.backend === "postgres" || options.store.backend === "file"
    ? createNotepadCollaborationWriteQueue(options.store)
    : undefined;
  const loadProjections = new Set<Promise<void>>();
  let shutdown: Promise<void> | undefined;
  const hocuspocus = new Hocuspocus<PlatformNotepadCollaborationContext>({
    quiet: true,
    debounce: 750,
    maxDebounce: 5000,
    extensions: options.extensions ?? [],
    async onAuthenticate({ token, documentName, requestHeaders, connectionConfig }) {
      const context = await options.authorize({
        token,
        documentName,
        headers: requestHeaders
      });
      if (!context) throw new Error("Notepad collaboration authorization failed");
      connectionConfig.readOnly = context.access === "read";
      return context;
    },
    async onLoadDocument({ context }) {
      const room = collaborationRoom(context);
      const stored = await options.store.load(room);
      if (stored) return stored;
      const initialized = await options.initializeDocument?.(context);
      const update = initialized ?? emptyYjsUpdate();
      if (options.store.initialize) return options.store.initialize(room, update);
      await options.store.store(room, update);
      return update;
    },
    async beforeSync({ context, connection, type, payload }) {
      if (!durableWrites || connection.readOnly || context.access !== "write") return;
      if (type !== YJS_SYNC_STEP_TWO && type !== YJS_INCREMENTAL_UPDATE) return;
      if (payload.length === 2 && payload[0] === 0 && payload[1] === 0) return;
      // Hocuspocus acknowledges the update after this hook and its local apply.
      await durableWrites(collaborationRoom(context), payload);
    },
    async afterLoadDocument({ context }) {
      const { projectDocument } = options;
      if (!durableWrites || !projectDocument || shutdown || context.access !== "write") return;
      const projection = Promise.resolve().then(() => projectDocument(context)).catch((error) => {
        console.warn("[notepad-collaboration] Could not refresh project content after loading", error);
      });
      loadProjections.add(projection);
      void projection.then(() => { loadProjections.delete(projection); });
    },
    async onStoreDocument({ document, lastContext }) {
      const update = Y.encodeStateAsUpdate(document);
      await options.store.store(collaborationRoom(lastContext), update);
      await options.projectDocument?.(lastContext);
    }
  });
  const webSockets = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 * 1024 });
  let attachedServer: HttpServer | undefined;
  let upgradeHandler: ((request: IncomingMessage, socket: Duplex, head: Buffer) => void) | undefined;

  async function close(): Promise<void> {
    if (attachedServer && upgradeHandler) attachedServer.off("upgrade", upgradeHandler);
    attachedServer = undefined;
    upgradeHandler = undefined;
    for (const client of webSockets.clients) client.close(1001, "Platform shutdown.");
    try {
      await closeHocuspocus(hocuspocus);
    } finally {
      await new Promise<void>(resolve => webSockets.close(() => resolve()));
      // These load-time repairs run outside the Hocuspocus store hooks.
      await Promise.all(loadProjections);
    }
  }

  return {
    attach(server, path) {
      if (shutdown) throw new Error("Notepad collaboration server has been destroyed");
      if (attachedServer) throw new Error("Notepad collaboration server is already attached");
      const normalizedPath = normalizeCollaborationPath(path);
      upgradeHandler = (request, socket, head) => {
        const pathname = new URL(request.url ?? "/", "http://platform.local").pathname;
        if (pathname !== normalizedPath) return;
        if (!platformNotepadWebSocketOriginAllowed(request.headers.origin, options.allowedOrigins ?? [])) {
          socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
          socket.destroy();
          return;
        }
        void acceptUpgrade(hocuspocus, webSockets, request, socket, head);
      };
      attachedServer = server;
      server.on("upgrade", upgradeHandler);
    },
    destroy() {
      shutdown ??= close();
      return shutdown;
    }
  };
}

// Yjs sync subtypes carried by the Hocuspocus beforeSync hook.
const YJS_SYNC_STEP_TWO = 1;
const YJS_INCREMENTAL_UPDATE = 2;

export function platformNotepadWebSocketOriginAllowed(
  originHeader: string | undefined,
  allowedOrigins: string[]
): boolean {
  if (!originHeader) return true;
  let origin: URL;
  try {
    origin = new URL(originHeader);
  } catch {
    return false;
  }
  if (!["http:", "https:"].includes(origin.protocol) || origin.origin !== originHeader.replace(/\/$/u, "")) return false;
  const configured = new Set(allowedOrigins.map(normalizedWebSocketOrigin).filter((value): value is string => Boolean(value)));
  if (configured.has(origin.origin)) return true;
  if (configured.size > 0 || process.env.NODE_ENV === "production") return false;
  const hostname = origin.hostname.toLowerCase().replace(/^\[|\]$/gu, "");
  return hostname === "localhost" || hostname.endsWith(".localhost") || hostname === "127.0.0.1" || hostname === "::1";
}

function normalizedWebSocketOrigin(value: string): string | undefined {
  try {
    const url = new URL(value.trim());
    return ["http:", "https:"].includes(url.protocol) && url.pathname === "/" && !url.search && !url.hash
      ? url.origin
      : undefined;
  } catch {
    return undefined;
  }
}

async function acceptUpgrade(
  hocuspocus: Hocuspocus<PlatformNotepadCollaborationContext>,
  webSockets: WebSocketServer,
  request: IncomingMessage,
  socket: Duplex,
  head: Buffer
): Promise<void> {
  try {
    await hocuspocus.hooks("onUpgrade", {
      request,
      socket,
      head,
      instance: hocuspocus
    });
    webSockets.handleUpgrade(request, socket, head, (webSocket) => {
      const client = hocuspocus.handleConnection(webSocket, webRequest(request));
      webSocket.on("message", (data) => client.handleMessage(rawDataBytes(data)));
      webSocket.on("close", (code, reason) => client.handleClose({
        code,
        reason: reason.toString("utf8")
      } as CloseEvent));
    });
  } catch (error) {
    if (!socket.destroyed) {
      socket.write("HTTP/1.1 500 Internal Server Error\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
      socket.destroy();
    }
    console.error("[notepad-collaboration] WebSocket upgrade failed", error);
  }
}

function webRequest(request: IncomingMessage): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (Array.isArray(value)) {
      for (const item of value) headers.append(name, item);
    } else if (value !== undefined) {
      headers.set(name, value);
    }
  }
  const host = request.headers.host ?? "platform.local";
  return new Request(`http://${host}${request.url ?? "/"}`, { headers });
}

function rawDataBytes(data: RawData): Uint8Array {
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (Array.isArray(data)) return new Uint8Array(Buffer.concat(data));
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

async function closeHocuspocus(
  hocuspocus: Hocuspocus<PlatformNotepadCollaborationContext>
): Promise<void> {
  await new Promise<void>((resolve) => {
    hocuspocus.configuration.extensions.push({
      async afterUnloadDocument({ instance }) {
        if (instance.getDocumentsCount() === 0) resolve();
      }
    });
    if (hocuspocus.getDocumentsCount() === 0) resolve();
    hocuspocus.closeConnections();
    hocuspocus.flushPendingStores();
  });
  await hocuspocus.hooks("onDestroy", { instance: hocuspocus });
}

function normalizeCollaborationPath(path: string): string {
  const normalized = path.trim().replace(/\/+$/u, "");
  if (!normalized.startsWith("/") || normalized.startsWith("//") || normalized.includes("://")) {
    throw new Error("Notepad collaboration path must be a same-origin absolute path");
  }
  return normalized || "/notepad-collaboration";
}

function emptyYjsUpdate(): Uint8Array {
  const document = new Y.Doc();
  try {
    return Y.encodeStateAsUpdate(document);
  } finally {
    document.destroy();
  }
}

function collaborationRoom(context: PlatformNotepadCollaborationContext) {
  return {
    organizationId: context.organizationId,
    spaceId: context.spaceId,
    projectId: context.projectId,
    documentId: context.documentId
  };
}
