import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import test from "node:test";
import { HocuspocusProvider } from "@hocuspocus/provider";
import {
  createEmptyNotepadDocumentContent,
  notepadCollaborationRoomName,
  type NotepadCollaborationRoomId
} from "#shared/notepad";
import * as Y from "yjs";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import type { PlatformProjectResourceRecord } from "#shared/projects";
import type { PlatformNotepadCollaborationStore } from "./persistence/platform_notepad_collaboration_store.js";
import { createPlatformNotepadCollaborationRuntime } from "./platform_notepad_collaboration_runtime.js";

test("self-hosted Notepad runtime authenticates, syncs binary Yjs state, and materializes JSON", async () => {
  const content = createEmptyNotepadDocumentContent();
  content.header.content![0]!.content = [{ type: "text", text: "Policy header" }];
  content.document.content = [{
    type: "heading",
    attrs: { level: 1, nodeId: "heading-1" },
    content: [{ type: "text", text: "Runtime policy" }]
  }, {
    type: "sectionBreak",
    attrs: { nodeId: "section-break-1", breakType: "nextPage", sectionId: "section-2" }
  }, {
    type: "paragraph",
    attrs: { nodeId: "section-paragraph-2" },
    content: [{ type: "text", text: "Second section" }]
  }];
  content.footer.content![0]!.content = [{ type: "text", text: "Confidential" }];
  content.sectionOverrides = [{
    sectionId: "section-2",
    header: {
      type: "doc",
      content: [{
        type: "paragraph",
        attrs: { nodeId: "section-header-2" },
        content: [{ type: "text", text: "Section header" }]
      }]
    }
  }];
  let resource = resourceRecord(content);
  const projectionWrites: Array<Record<string, unknown>> = [];
  const projects = {
    getResource: async () => resourceResponse(resource),
    updateResource: async (_projectId: string, _resourceId: string, request: { metadata?: unknown }) => {
      const metadata = request.metadata as Record<string, unknown>;
      projectionWrites.push(metadata);
      resource = { ...resource, metadata };
      return resourceResponse(resource);
    }
  } as unknown as PlatformProjectService;
  const store = new MemoryNotepadStore();
  const runtime = createPlatformNotepadCollaborationRuntime({
    appRoot: process.cwd(),
    projects,
    secret: "runtime-test-secret",
    store,
    tokenTtlSeconds: 300
  });
  const httpServer = await startHttpServer();
  await runtime.start(httpServer);
  const descriptor = runtime.issueSession({
    principalId: "user-a",
    room: {
      organizationId: "org-a",
      spaceId: "space-a",
      projectId: "project-a",
      documentId: "document-a"
    },
    access: "write"
  });
  const ydoc = new Y.Doc();
  let provider: HocuspocusProvider | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Hocuspocus provider did not sync")), 8_000);
      provider = new HocuspocusProvider({
        url: websocketUrl(httpServer, descriptor.websocketPath),
        name: descriptor.roomName,
        document: ydoc,
        token: descriptor.accessToken,
        onSynced: () => {
          clearTimeout(timeout);
          resolve();
        },
        onAuthenticationFailed: ({ reason }) => {
          clearTimeout(timeout);
          reject(new Error(`Hocuspocus authentication failed: ${reason}`));
        }
      });
    });
    assert.match(ydoc.getXmlFragment("header").toJSON(), /Policy header/);
    assert.match(ydoc.getXmlFragment("default").toJSON(), /Runtime policy/);
    assert.match(ydoc.getXmlFragment("footer").toJSON(), /Confidential/);
    assert.match(ydoc.getXmlFragment("section:section-2:header").toJSON(), /Section header/);
    ydoc.getMap("foundry-runtime-test").set("touched", true);
    await waitFor(() => projectionWrites.length > 0, 8_000);

    assert.ok(store.updates.get(descriptor.roomName)?.byteLength);
    assert.equal(
      projectionWrites.at(-1)?.plainText,
      "Policy header\nSection header\nRuntime policy\nSecond section\nConfidential"
    );
    assert.equal(
      (projectionWrites.at(-1)?.collaborationProjection as { protocolVersion?: number })?.protocolVersion,
      1
    );
  } finally {
    provider?.destroy();
    ydoc.destroy();
    await runtime.stop();
    await closeHttpServer(httpServer);
  }
});

test("self-hosted Notepad runtime rejects writes from read-only capabilities", async () => {
  const content = createEmptyNotepadDocumentContent();
  let projectionWrites = 0;
  const resource = resourceRecord(content);
  const projects = {
    getResource: async () => resourceResponse(resource),
    updateResource: async () => {
      projectionWrites += 1;
      return resourceResponse(resource);
    }
  } as unknown as PlatformProjectService;
  const store = new MemoryNotepadStore();
  const runtime = createPlatformNotepadCollaborationRuntime({
    appRoot: process.cwd(),
    projects,
    secret: "read-only-test-secret",
    store
  });
  const httpServer = await startHttpServer();
  await runtime.start(httpServer);
  const descriptor = runtime.issueSession({
    principalId: "viewer-a",
    room: {
      organizationId: "org-a",
      spaceId: "space-a",
      projectId: "project-a",
      documentId: "document-a"
    },
    access: "read"
  });
  const ydoc = new Y.Doc();
  let provider: HocuspocusProvider | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("read-only provider did not sync")), 8_000);
      provider = new HocuspocusProvider({
        url: websocketUrl(httpServer, descriptor.websocketPath),
        name: descriptor.roomName,
        document: ydoc,
        token: descriptor.accessToken,
        onSynced: () => {
          clearTimeout(timeout);
          resolve();
        }
      });
    });
    const storedBefore = Buffer.from(store.updates.get(descriptor.roomName) ?? []).toString("base64");
    ydoc.getMap("forbidden-write").set("value", true);
    await new Promise((resolve) => setTimeout(resolve, 1_100));
    const storedAfter = Buffer.from(store.updates.get(descriptor.roomName) ?? []).toString("base64");
    assert.equal(projectionWrites, 0);
    assert.equal(storedAfter, storedBefore);
  } finally {
    provider?.destroy();
    ydoc.destroy();
    await runtime.stop();
    await closeHttpServer(httpServer);
  }
});

test("Notepad collaboration rejects external addresses from its internal component contract", () => {
  assert.throws(() => createPlatformNotepadCollaborationRuntime({
    appRoot: process.cwd(),
    projects: {} as PlatformProjectService,
    websocketPath: "wss://foreign-cloud.example/notepad-collaboration",
    secret: "same-origin-test-secret",
    store: new MemoryNotepadStore()
  }), /same-origin absolute path/);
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

class MemoryNotepadStore implements PlatformNotepadCollaborationStore {
  readonly updates = new Map<string, Uint8Array>();

  async load(room: NotepadCollaborationRoomId): Promise<Uint8Array | null> {
    const update = this.updates.get(notepadCollaborationRoomName(room));
    return update ? new Uint8Array(update) : null;
  }

  async store(room: NotepadCollaborationRoomId, update: Uint8Array): Promise<void> {
    this.updates.set(notepadCollaborationRoomName(room), new Uint8Array(update));
  }
}

function resourceRecord(content: ReturnType<typeof createEmptyNotepadDocumentContent>): PlatformProjectResourceRecord {
  return {
    resourceId: "document-a",
    projectId: "project-a",
    name: "Policy",
    kind: "file" as const,
    resourceType: "runtime-notepad",
    status: "active" as const,
    icon: "document",
    createdAt: "2026-07-11T10:00:00.000Z",
    createdBy: "user-a",
    updatedAt: "2026-07-11T10:00:00.000Z",
    updatedBy: "user-a",
    tags: ["notepad"],
    metadata: { content }
  };
}

function resourceResponse(resource: PlatformProjectResourceRecord) {
  return {
    ok: true as const,
    kind: "platform_project_resource" as const,
    generatedAt: "2026-07-11T10:00:00.000Z",
    resource
  };
}

async function waitFor(predicate: () => boolean, timeoutMs: number): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error("Timed out waiting for Notepad projection");
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}
