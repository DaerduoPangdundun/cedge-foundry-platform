import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { describe, it } from "node:test";
import { HocuspocusProvider } from "@hocuspocus/provider";
import {
  createEmptyNotepadDocumentContent,
  notepadCollaborationRoomName,
  type NotepadCollaborationRoomId
} from "#shared/notepad";
import type { PlatformProjectResourceRecord } from "#shared/projects";
import * as Y from "yjs";
import { platformRedisUrl } from "../../../core/redis/platform_redis.js";
import type { PlatformProjectService } from "../../../platform/projects/platform_project_contract.js";
import type { PlatformNotepadCollaborationStore } from "../persistence/platform_notepad_collaboration_store.js";
import { createPlatformNotepadCollaborationRuntime } from "../platform_notepad_collaboration_runtime.js";

const RUN_REDIS_INTEGRATION = process.env.FOUNDRY_NOTEPAD_REDIS_TEST === "1";

describe("Notepad collaboration Redis fan-out", {
  skip: RUN_REDIS_INTEGRATION
    ? false
    : "Set FOUNDRY_NOTEPAD_REDIS_TEST=1 with PLATFORM_REDIS_URL or FOUNDRY_REDIS_URL to run this gate."
}, () => {
  it("synchronizes Yjs updates and awareness between two Hocuspocus instances", async () => {
    const redisUrl = platformRedisUrl();
    if (!redisUrl) throw new Error("Redis URL is required");
    const suffix = randomUUID();
    const room: NotepadCollaborationRoomId = {
      organizationId: `redis-org-${suffix}`,
      spaceId: `redis-space-${suffix}`,
      projectId: `redis-project-${suffix}`,
      documentId: `redis-document-${suffix}`
    };
    let resource = resourceRecord(room);
    const projects = {
      getResource: async () => resourceResponse(resource),
      updateResource: async (_projectId: string, _resourceId: string, request: { metadata?: unknown }) => {
        resource = { ...resource, metadata: request.metadata as Record<string, unknown> };
        return resourceResponse(resource);
      }
    } as unknown as PlatformProjectService;
    const store = new MergingMemoryNotepadStore();
    const runtimeA = createPlatformNotepadCollaborationRuntime({
      appRoot: process.cwd(),
      projects,
      secret: `redis-secret-a-${suffix}`,
      store,
      redisUrl,
      instanceId: `notepad-redis-a-${suffix}`
    });
    const runtimeB = createPlatformNotepadCollaborationRuntime({
      appRoot: process.cwd(),
      projects,
      secret: `redis-secret-b-${suffix}`,
      store,
      redisUrl,
      instanceId: `notepad-redis-b-${suffix}`
    });
    const documentA = new Y.Doc();
    const documentB = new Y.Doc();
    let providerA: HocuspocusProvider | undefined;
    let providerB: HocuspocusProvider | undefined;
    const serverA = await startHttpServer();
    const serverB = await startHttpServer();
    try {
      await Promise.all([runtimeA.start(serverA), runtimeB.start(serverB)]);
      assert.equal(runtimeA.fanoutBackend(), "redis");
      assert.equal(runtimeB.fanoutBackend(), "redis");
      const descriptorA = runtimeA.issueSession({ principalId: "redis-user-a", room, access: "write" });
      const descriptorB = runtimeB.issueSession({ principalId: "redis-user-b", room, access: "write" });
      providerA = await connectProvider(websocketUrl(serverA, descriptorA.websocketPath), descriptorA.roomName, descriptorA.accessToken, documentA);
      providerB = await connectProvider(websocketUrl(serverB, descriptorB.websocketPath), descriptorB.roomName, descriptorB.accessToken, documentB);

      documentA.getMap("distributed").set("fromA", "alpha");
      await waitFor(() => documentB.getMap("distributed").get("fromA") === "alpha", 8_000);
      documentB.getMap("distributed").set("fromB", "beta");
      await waitFor(() => documentA.getMap("distributed").get("fromB") === "beta", 8_000);

      const awarenessA = providerA.awareness;
      const awarenessB = providerB.awareness;
      assert.ok(awarenessA);
      assert.ok(awarenessB);
      awarenessA.setLocalStateField("user", { name: `Redis A ${suffix}` });
      await waitFor(
        () => [...awarenessB.getStates().values()]
          .some((state) => (state.user as { name?: string } | undefined)?.name === `Redis A ${suffix}`),
        8_000
      );

      await waitFor(async () => {
        const persisted = await store.load(room);
        if (!persisted) return false;
        const document = new Y.Doc();
        Y.applyUpdate(document, persisted);
        const complete = document.getMap("distributed").get("fromA") === "alpha"
          && document.getMap("distributed").get("fromB") === "beta";
        document.destroy();
        return complete;
      }, 8_000);
    } finally {
      providerA?.destroy();
      providerB?.destroy();
      documentA.destroy();
      documentB.destroy();
      await Promise.allSettled([runtimeA.stop(), runtimeB.stop()]);
      await Promise.allSettled([closeHttpServer(serverA), closeHttpServer(serverB)]);
    }
  });
});

async function startHttpServer(): Promise<Server> {
  const server = createServer((_request, response) => response.writeHead(404).end());
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return server;
}

function websocketUrl(server: Server, path: string): string {
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("test HTTP server is not listening");
  return `ws://127.0.0.1:${String(address.port)}${path}`;
}

async function closeHttpServer(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

class MergingMemoryNotepadStore implements PlatformNotepadCollaborationStore {
  private readonly updates = new Map<string, Uint8Array>();

  async load(room: NotepadCollaborationRoomId): Promise<Uint8Array | null> {
    const update = this.updates.get(notepadCollaborationRoomName(room));
    return update ? new Uint8Array(update) : null;
  }

  async store(room: NotepadCollaborationRoomId, update: Uint8Array): Promise<void> {
    const key = notepadCollaborationRoomName(room);
    const current = this.updates.get(key);
    this.updates.set(key, current ? Y.mergeUpdates([current, update]) : new Uint8Array(update));
  }
}

function resourceRecord(room: NotepadCollaborationRoomId): PlatformProjectResourceRecord {
  const now = new Date().toISOString();
  return {
    resourceId: room.documentId,
    projectId: room.projectId,
    name: "Redis collaboration integration",
    kind: "file",
    resourceType: "runtime-notepad",
    status: "active",
    icon: "document",
    createdAt: now,
    createdBy: "redis-test",
    updatedAt: now,
    updatedBy: "redis-test",
    tags: ["notepad"],
    metadata: { content: createEmptyNotepadDocumentContent() }
  };
}

function resourceResponse(resource: PlatformProjectResourceRecord) {
  return {
    ok: true as const,
    kind: "platform_project_resource" as const,
    generatedAt: new Date().toISOString(),
    resource
  };
}

async function connectProvider(
  url: string,
  name: string,
  token: string,
  document: Y.Doc
): Promise<HocuspocusProvider> {
  return await new Promise<HocuspocusProvider>((resolve, reject) => {
    let provider: HocuspocusProvider;
    const timeout = setTimeout(() => reject(new Error(`Provider did not sync: ${name}`)), 8_000);
    provider = new HocuspocusProvider({
      url,
      name,
      token,
      document,
      onSynced: () => {
        clearTimeout(timeout);
        resolve(provider);
      },
      onAuthenticationFailed: ({ reason }) => {
        clearTimeout(timeout);
        reject(new Error(`Provider authentication failed: ${reason}`));
      }
    });
  });
}

async function waitFor(
  predicate: () => boolean | Promise<boolean>,
  timeoutMs: number
): Promise<void> {
  const started = Date.now();
  while (!(await predicate())) {
    if (Date.now() - started > timeoutMs) throw new Error("Timed out waiting for Redis collaboration fan-out");
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}
