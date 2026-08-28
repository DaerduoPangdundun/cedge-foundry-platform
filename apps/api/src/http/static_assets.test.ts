import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import test from "node:test";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  MAX_STATIC_HTML_BYTES,
  createStaticAssetHandlers,
  resolveStaticAssetPath
} from "./static_assets.js";

test("static asset paths stay within the configured distribution root", () => {
  const root = resolve("tmp", "foundry-web-dist");
  assert.equal(resolveStaticAssetPath(root, "/assets/app.js"), join(root, "assets", "app.js"));
  assert.equal(resolveStaticAssetPath(root, "/../foundry-web-dist-secret/config.json"), undefined);
  assert.equal(resolveStaticAssetPath(root, "/%2e%2e/foundry-web-dist-secret/config.json"), undefined);
  assert.equal(resolveStaticAssetPath(root, "/%E0%A4%A"), undefined);
});

test("static assets reject oversized HTML and stream regular files", async () => {
  const root = await mkdtemp(join(tmpdir(), "foundry-static-assets-"));
  try {
    await mkdir(join(root, "assets"), { recursive: true });
    await writeFile(join(root, "index.html"), Buffer.alloc(MAX_STATIC_HTML_BYTES + 1, 0x20));
    await writeFile(join(root, "assets", "app.js"), "console.log('streamed');");
    await writeFile(join(root, "assets", "app-AbCd1234.js"), "console.log('hashed');");
    const handlers = createStaticAssetHandlers({ webDist: root, microportDist: root, weichaiDist: root });
    const server = createServer((request, response) => {
      void handlers.serveStatic(new URL(request.url ?? "/", "http://local").pathname, response);
    });
    await new Promise<void>((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
    try {
      const address = server.address();
      assert(address && typeof address === "object");
      const base = `http://127.0.0.1:${address.port}`;
      const html = await fetch(`${base}/`);
      assert.equal(html.status, 503);
      const script = await fetch(`${base}/assets/app.js`);
      assert.equal(script.status, 200);
      assert.equal(await script.text(), "console.log('streamed');");
      assert.equal(script.headers.get("x-content-type-options"), "nosniff");
      assert.equal(script.headers.get("cache-control"), "no-cache");
      const hashedScript = await fetch(`${base}/assets/app-AbCd1234.js`);
      assert.equal(hashedScript.headers.get("cache-control"), "public, max-age=31536000, immutable");
      const missingScript = await fetch(`${base}/assets/app-Stale123.js`);
      assert.equal(missingScript.status, 404);
      assert.equal(await missingScript.text(), "Not Found");
    } finally {
      await new Promise<void>((resolveClose, reject) =>
        server.close((error) => error ? reject(error) : resolveClose())
      );
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("static assets reject junctions that resolve outside the distribution root", async () => {
  const parent = await mkdtemp(join(tmpdir(), "foundry-static-junction-"));
  const root = join(parent, "dist");
  const outside = join(parent, "outside");
  try {
    await mkdir(join(root, "assets"), { recursive: true });
    await mkdir(outside, { recursive: true });
    await writeFile(join(root, "index.html"), "<!doctype html>");
    await writeFile(join(outside, "secret.txt"), "not public");
    await symlink(outside, join(root, "assets", "linked"), "junction");
    const handlers = createStaticAssetHandlers({ webDist: root, microportDist: root, weichaiDist: root });
    const server = createServer((request, response) => {
      void handlers.serveStatic(new URL(request.url ?? "/", "http://local").pathname, response);
    });
    await new Promise<void>((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
    try {
      const address = server.address();
      assert(address && typeof address === "object");
      const response = await fetch(`http://127.0.0.1:${address.port}/assets/linked/secret.txt`);
      assert.equal(response.status, 403);
      assert.equal(await response.text(), "Forbidden");
    } finally {
      await new Promise<void>((resolveClose, reject) =>
        server.close((error) => error ? reject(error) : resolveClose())
      );
    }
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});
