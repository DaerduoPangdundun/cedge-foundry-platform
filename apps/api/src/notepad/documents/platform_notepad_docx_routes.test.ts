import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import test from "node:test";
import {
  createEmptyNotepadDocumentContent,
  type NotepadDocumentContentEnvelope
} from "#shared/notepad";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { handlePlatformNotepadDocxRoutes } from "./platform_notepad_docx_routes.js";

const bilingual = "企业物流政策 Enterprise Logistics Policy：客服人员必须核对 order ID、delivery address、risk level 和 tracking number。华东区域标准件应在 24 小时内出库，remote regions 使用 3–5 business days 的承诺时效。发生异常后 2 小时内提交 incident report，并记录 owner、next checkpoint 与 audit evidence。退款申请 refund request 需要核验 package status，不得收集 password、private key 或 access token。This route fixture contains more than three hundred Chinese-English characters so the API test proves realistic document conversion rather than a tiny transport-only payload。所有链接、列表和格式仍由当前 Notepad contract 约束。";

test("Notepad DOCX routes export and preview-import an authorized bilingual document", async () => {
  const operations: string[] = [];
  const fixture = await startRouteServer(async (_projectId, _resourceId, operation) => {
    operations.push(operation);
    return resourceResponse();
  });
  try {
    const content = contentFixture();
    const exported = await fetch(`${fixture.url}/api/projects/project-a/resources/document-a/notepad-docx/export`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content, title: "企业物流政策 Enterprise Logistics Policy" })
    });
    assert.equal(exported.status, 200);
    const exportBody = await exported.json() as {
      kind: string; fileName: string; byteLength: number; contentBase64: string; diagnostics: unknown[];
    };
    assert.equal(exportBody.kind, "foundry.notepad.docx.export");
    assert.equal(exportBody.fileName, "企业物流政策 Enterprise Logistics Policy.docx");
    assert.ok(exportBody.byteLength > 1_000);
    assert.deepEqual(exportBody.diagnostics, []);

    const imported = await fetch(`${fixture.url}/api/projects/project-a/resources/document-a/notepad-docx/import-preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileName: exportBody.fileName, contentBase64: exportBody.contentBase64 })
    });
    assert.equal(imported.status, 200);
    const importBody = await imported.json() as {
      kind: string; title: string; document: { content?: Array<{ type: string }> }; pageSetup: { pageSize: string }; diagnostics: unknown[];
    };
    assert.equal(importBody.kind, "foundry.notepad.docx.import-preview");
    assert.equal(importBody.title, "企业物流政策 Enterprise Logistics Policy");
    assert.equal(importBody.document.content?.[0]?.type, "heading");
    assert.equal(importBody.pageSetup.pageSize, "A4");
    assert.deepEqual(importBody.diagnostics, []);
    assert.deepEqual(operations, ["read", "update"]);
  } finally {
    await close(fixture.server);
  }
});

test("Notepad DOCX import rejects non-DOCX names and invalid packages before mutation", async () => {
  const fixture = await startRouteServer(async () => resourceResponse());
  try {
    let response = await fetch(`${fixture.url}/api/projects/project-a/resources/document-a/notepad-docx/import-preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileName: "policy.docm", contentBase64: Buffer.from("bad").toString("base64") })
    });
    assert.equal(response.status, 400);
    assert.match(await response.text(), /invalid request body/);

    response = await fetch(`${fixture.url}/api/projects/project-a/resources/document-a/notepad-docx/import-preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileName: "policy.docx", contentBase64: Buffer.from("bad").toString("base64") })
    });
    assert.equal(response.status, 400);
    assert.match(await response.text(), /valid ZIP/);
  } finally {
    await close(fixture.server);
  }
});

async function startRouteServer(
  authorizeResource: NonNullable<PlatformProjectService["authorizeResource"]>
): Promise<{ server: Server; url: string }> {
  const projects = {
    getResource: async () => resourceResponse(),
    authorizeResource
  } as unknown as PlatformProjectService;
  const auth = {
    currentSession: async () => ({
      authenticated: true,
      session: { organizationId: "org-a", spaceId: "space-a" },
      principal: { id: "user-a", source: "verified_session", groups: ["writers"] },
      user: {
        userId: "user-a", username: "user-a", displayName: "平台管理员",
        organizationId: "org-a", defaultSpaceId: "space-a", roles: [], groups: ["writers"], permissions: []
      }
    })
  } as unknown as PlatformAuthService;
  const server = createServer(async (request, response) => {
    try {
      const handled = await handlePlatformNotepadDocxRoutes(
        request,
        response,
        new URL(request.url ?? "/", "http://127.0.0.1"),
        { projects, auth }
      );
      if (!handled) response.writeHead(404).end();
    } catch (error) {
      response.writeHead((error as { status?: number }).status ?? 500, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: error instanceof Error ? error.message : "error" }));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("route test server did not start");
  return { server, url: `http://127.0.0.1:${address.port}` };
}

function contentFixture(): NotepadDocumentContentEnvelope {
  const content = createEmptyNotepadDocumentContent();
  content.document = {
    type: "doc",
    content: [
      { type: "heading", attrs: { nodeId: "title", level: 1 }, content: [{ type: "text", text: "企业物流政策 Enterprise Logistics Policy" }] },
      { type: "paragraph", attrs: { nodeId: "body" }, content: [{ type: "text", text: bilingual }] }
    ]
  };
  return content;
}

function resourceResponse() {
  return {
    ok: true as const,
    kind: "platform_project_resource" as const,
    generatedAt: "2026-07-13T08:00:00.000Z",
    resource: {
      resourceId: "document-a", projectId: "project-a", name: "Policy", kind: "file" as const,
      resourceType: "runtime-notepad", status: "active" as const, icon: "document",
      createdAt: "2026-07-13T08:00:00.000Z", createdBy: "user-a",
      updatedAt: "2026-07-13T08:00:00.000Z", updatedBy: "user-a", tags: ["notepad"],
      metadata: { content: createEmptyNotepadDocumentContent() }
    }
  };
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
