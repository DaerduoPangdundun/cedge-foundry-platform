import { hostname } from "node:os";
import { createHash, randomUUID } from "node:crypto";
import {
  IncomingMessage,
  isTransactionOrigin,
  MessageReceiver,
  OutgoingMessage,
  type afterLoadDocumentPayload,
  type afterUnloadDocumentPayload,
  type beforeBroadcastStatelessPayload,
  type Document,
  type Extension,
  type onAwarenessUpdatePayload,
  type onChangePayload
} from "@hocuspocus/server";
import { Redis, type RedisOptions } from "ioredis";
import { applyUpdate } from "yjs";
import type { PlatformNotepadCollaborationContext } from "../platform_notepad_collaboration_server.js";
import { PLATFORM_NOTEPAD_COLLABORATION_MAX_BYTES } from "../persistence/platform_notepad_collaboration_store.js";

export interface PlatformNotepadCollaborationRedisOptions {
  url: string;
  identifier?: string;
  prefix?: string;
  loadSnapshot?(context: PlatformNotepadCollaborationContext): Promise<Uint8Array | null>;
}

interface NotepadRedisConfiguration {
  host: string;
  port: number;
  identifier: string;
  prefix: string;
  options: RedisOptions;
}

interface RedisRoom {
  channel: string;
  document: Document;
  context: PlatformNotepadCollaborationContext;
  subscription: "idle" | "pending" | "active";
  needsSync: boolean;
  syncing: boolean;
}

const REDIS_ORIGIN = { source: "redis" } as const;
const REDIS_HEARTBEAT_MS = 3_000;

export function createPlatformNotepadCollaborationRedis(
  options: PlatformNotepadCollaborationRedisOptions
) {
  return new PlatformNotepadRedisExtension(platformNotepadCollaborationRedisConfiguration(options), options.loadSnapshot);
}

class PlatformNotepadRedisExtension implements Extension<PlatformNotepadCollaborationContext> {
  readonly pub: Redis;
  readonly sub: Redis;
  private readonly rooms = new Map<string, RedisRoom>();
  private readonly messagePrefix: Buffer;
  private readonly identifier: string;
  private readonly heartbeat: NodeJS.Timeout;
  private subscriptionGeneration = 0;

  constructor(
    private readonly configuration: NotepadRedisConfiguration,
    private readonly loadSnapshot: PlatformNotepadCollaborationRedisOptions["loadSnapshot"]
  ) {
    const configuredIdentifier = Buffer.from(configuration.identifier, "utf8");
    this.identifier = configuredIdentifier.length <= 255
      ? configuration.identifier
      : createHash("sha256").update(configuredIdentifier).digest("hex");
    const identifier = Buffer.from(this.identifier, "utf8");
    // Retain Hocuspocus's Redis channel and frame format across rolling updates.
    this.messagePrefix = Buffer.concat([Buffer.from([identifier.length]), identifier]);
    const options: RedisOptions = {
      host: configuration.host,
      port: configuration.port,
      ...configuration.options,
      enableOfflineQueue: false,
      autoResubscribe: false,
      autoResendUnfulfilledCommands: false,
      maxRetriesPerRequest: 0,
      connectTimeout: 2_000,
      commandTimeout: 1_200,
      socketTimeout: 3_500,
      retryStrategy: (attempt) => Math.min(250 * 2 ** Math.min(attempt - 1, 4), 4_000)
    };
    this.pub = new Redis(options);
    this.sub = new Redis(options);
    this.pub.on("error", (error) => console.warn("[notepad-collaboration] Redis publisher:", error.message));
    this.sub.on("error", (error) => console.warn("[notepad-collaboration] Redis subscriber:", error.message));
    this.sub.on("close", () => {
      this.subscriptionGeneration += 1;
      for (const room of this.rooms.values()) {
        room.subscription = "idle";
        room.needsSync = true;
      }
    });
    this.sub.on("ready", () => this.refreshRooms());
    this.pub.on("ready", () => {
      for (const room of this.rooms.values()) room.needsSync = true;
      this.refreshRooms();
    });
    this.sub.on("messageBuffer", (channel, data) => {
      void this.receive(channel.toString("utf8"), data).catch(() => undefined);
    });
    this.heartbeat = setInterval(() => {
      if (!this.rooms.size) return;
      if (this.pub.status === "ready") void this.pub.ping().catch(() => undefined);
      if (this.sub.status === "ready") void this.sub.ping().catch(() => undefined);
      this.refreshRooms();
    }, REDIS_HEARTBEAT_MS);
    this.heartbeat.unref();
  }

  async afterLoadDocument({ context, document, documentName }: afterLoadDocumentPayload<PlatformNotepadCollaborationContext>): Promise<void> {
    const channel = this.channel(documentName);
    const room: RedisRoom = { channel, context, document, subscription: "idle", needsSync: true, syncing: false };
    this.rooms.set(channel, room);
    this.refreshRoom(room);
  }

  async afterUnloadDocument({ documentName, instance }: afterUnloadDocumentPayload): Promise<void> {
    if (instance.documents.has(documentName)) return;
    const channel = this.channel(documentName);
    if (this.rooms.delete(channel) && this.sub.status === "ready") {
      const generation = this.subscriptionGeneration;
      void this.sub.unsubscribe(channel).catch(() => this.reconnectSubscriber(generation));
    }
  }

  async onChange({ documentName, transactionOrigin, update }: onChangePayload): Promise<void> {
    if (isTransactionOrigin(transactionOrigin) && transactionOrigin.source === "redis") return;
    this.send(documentName, new OutgoingMessage(documentName).createSyncMessage().writeUpdate(update));
  }

  async onAwarenessUpdate({ document, documentName, transactionOrigin, awareness, added, updated, removed }: onAwarenessUpdatePayload): Promise<void> {
    if (isTransactionOrigin(transactionOrigin) && transactionOrigin.source === "redis") return;
    if (!document.connections.size) return;
    this.send(documentName, new OutgoingMessage(documentName).createAwarenessUpdateMessage(awareness, [...added, ...updated, ...removed]));
  }

  async beforeBroadcastStateless({ documentName, payload }: beforeBroadcastStatelessPayload): Promise<void> {
    this.send(documentName, new OutgoingMessage(documentName).writeBroadcastStateless(payload));
  }

  async onDestroy(): Promise<void> {
    clearInterval(this.heartbeat);
    this.rooms.clear();
    try {
      this.pub.disconnect(false);
    } finally {
      this.sub.disconnect(false);
    }
  }

  private channel(documentName: string): string {
    return `${this.configuration.prefix}:${documentName}`;
  }

  private refreshRooms(): void {
    for (const room of this.rooms.values()) this.refreshRoom(room);
  }

  private refreshRoom(room: RedisRoom): void {
    if (this.sub.status !== "ready") return;
    if (room.subscription === "active") {
      this.synchronize(room);
      return;
    }
    if (room.subscription === "pending") return;
    room.subscription = "pending";
    const generation = this.subscriptionGeneration;
    void this.sub.subscribe(room.channel).then(() => {
      if (generation !== this.subscriptionGeneration || this.rooms.get(room.channel) !== room) return;
      room.subscription = "active";
      this.synchronize(room);
    }).catch(() => this.reconnectSubscriber(generation));
  }

  private reconnectSubscriber(generation: number): void {
    if (generation === this.subscriptionGeneration && this.sub.status === "ready") this.sub.disconnect(true);
  }

  private synchronize(room: RedisRoom): void {
    if (!room.needsSync || room.syncing || room.subscription !== "active" || this.pub.status !== "ready") return;
    room.needsSync = false;
    room.syncing = true;
    void this.exchangeState(room).catch(() => { room.needsSync = true; }).finally(() => { room.syncing = false; });
  }

  private async exchangeState(room: RedisRoom): Promise<void> {
    const persisted = await this.loadSnapshot?.(room.context);
    if (this.rooms.get(room.channel) !== room) return;
    if (persisted) applyUpdate(room.document, persisted, REDIS_ORIGIN);
    const name = room.document.name;
    await this.publish(room, new OutgoingMessage(name).createSyncMessage().writeFirstSyncStepFor(room.document).toUint8Array());
    await this.publish(room, new OutgoingMessage(name).writeQueryAwareness().toUint8Array());
  }

  private send(documentName: string, message: OutgoingMessage): void {
    const room = this.rooms.get(this.channel(documentName));
    if (room) this.sendBytes(room, message.toUint8Array());
  }

  private sendBytes(room: RedisRoom, message: Uint8Array): void {
    if (this.pub.status !== "ready") {
      room.needsSync = true;
      return;
    }
    void this.publish(room, message).catch(() => { room.needsSync = true; });
  }

  private async publish(room: RedisRoom, message: Uint8Array): Promise<void> {
    await this.pub.publish(room.channel, Buffer.concat([this.messagePrefix, message]));
  }

  private async receive(channel: string, data: Buffer): Promise<void> {
    const room = this.rooms.get(channel);
    const senderLength = data[0];
    if (!room || senderLength === undefined || data.length <= senderLength + 1
      || data.length > PLATFORM_NOTEPAD_COLLABORATION_MAX_BYTES + 4096) return;
    if (data.toString("utf8", 1, senderLength + 1) === this.identifier) return;
    const message = new IncomingMessage(data.subarray(senderLength + 1));
    const documentName = message.readVarString();
    if (documentName !== room.document.name) return;
    message.writeVarString(documentName);
    await new MessageReceiver(message, REDIS_ORIGIN).apply(room.document, undefined, (reply) => this.sendBytes(room, reply));
  }
}

export function platformNotepadCollaborationRedisConfiguration(
  options: PlatformNotepadCollaborationRedisOptions
): NotepadRedisConfiguration {
  const parsed = new URL(options.url);
  if (parsed.protocol !== "redis:" && parsed.protocol !== "rediss:") {
    throw new Error("Notepad collaboration Redis URL must use redis:// or rediss://");
  }
  if (!parsed.hostname) {
    throw new Error("Notepad collaboration Redis URL must include a hostname");
  }
  const database = redisDatabase(parsed.pathname);
  const prefix = options.prefix?.trim() || "foundry:notepad:collaboration";
  const redisOptions: RedisOptions = {
    ...(parsed.username ? { username: decodeURIComponent(parsed.username) } : {}),
    ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
    ...(database !== undefined ? { db: database } : {}),
    ...(parsed.protocol === "rediss:" ? { tls: { servername: parsed.hostname } } : {})
  };
  return {
    host: parsed.hostname,
    port: redisPort(parsed.port),
    identifier: options.identifier?.trim() || defaultInstanceIdentifier(),
    // Redis Pub/Sub channels are shared across logical databases.
    prefix: database ? `db${database}~:${prefix}` : prefix,
    options: redisOptions
  };
}

function redisPort(value: string): number {
  if (!value) return 6379;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error("Notepad collaboration Redis URL has an invalid port");
  }
  return parsed;
}

function redisDatabase(pathname: string): number | undefined {
  const value = pathname.replace(/^\/+|\/+$/gu, "");
  if (!value) return undefined;
  const database = Number(value);
  if (!/^\d+$/u.test(value) || !Number.isSafeInteger(database)) {
    throw new Error("Notepad collaboration Redis URL database must be a non-negative integer");
  }
  return database;
}

function defaultInstanceIdentifier(): string {
  return `${hostname()}-${process.pid}-${randomUUID()}`;
}
