import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { posix } from "node:path";
import { build, type Loader } from "esbuild";
import { FREE_APPLICATION_SOURCE_LIMITS } from "#shared/applications";
import { FREE_APPLICATION_SDK_SOURCE } from "../runtime/free_application_sdk.js";

const require = createRequire(import.meta.url);
const ALLOWED_PACKAGES = new Set(["react", "react/jsx-runtime", "react/jsx-dev-runtime", "react-dom", "react-dom/client", "scheduler"]);
const SOURCE_PATTERN = /\.(tsx?|jsx?|css|json)$/u;

function applicationContentSecurityPolicy(scriptHash: string): string {
  return `default-src 'none'; script-src 'sha256-${scriptHash}'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'`;
}

/** A separately navigated sandbox document retains only the committed bundle's script permission. */
export function freeApplicationFrameContentSecurityPolicy(html: string): string {
  const policy = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/u.exec(html)?.[1];
  const scriptHash = /^default-src 'none'; script-src 'sha256-([A-Za-z0-9+/]{43}=)'/u.exec(policy ?? "")?.[1];
  if (!scriptHash || policy !== applicationContentSecurityPolicy(scriptHash)) {
    throw new FreeApplicationBuildError("application artifact has no bounded script policy");
  }
  return `${policy}; sandbox allow-scripts allow-downloads; frame-ancestors 'self'`;
}

export class FreeApplicationBuildError extends Error {
  readonly status = 422;
}

export function freeApplicationDigest(content: string | Buffer): string {
  return createHash("sha256").update(content).digest("hex");
}

export function freeApplicationSourcePath(value: string): string {
  if (!value || value.length > FREE_APPLICATION_SOURCE_LIMITS.maxPathLength || value.includes("\\") || value.startsWith("/") || value.split("/").some(part => part === ".." || part === "." || !part)) {
    throw new FreeApplicationBuildError("source paths must be relative files without parent traversal");
  }
  if (!/^[a-zA-Z0-9_][a-zA-Z0-9_./-]*$/u.test(value) || !SOURCE_PATTERN.test(value)) throw new FreeApplicationBuildError("only relative TS, TSX, JS, JSX, CSS and JSON source paths are supported");
  return value;
}

/** Compiles declarative source bytes; never executes code, npm scripts, plugins or package manifests from the project. */
export async function buildFreeApplicationHtml(input: {
  files: Array<{ path: string; content: string }>;
  entryPoint: string;
  title: string;
}): Promise<{ html: string; sha256: string }> {
  if (!input.files.length || input.files.length > FREE_APPLICATION_SOURCE_LIMITS.maxFiles) throw new FreeApplicationBuildError(`application source exceeds the ${FREE_APPLICATION_SOURCE_LIMITS.maxFiles} file / 4 MiB build limit`);
  const files = new Map<string, string>();
  let sourceBytes = 0;
  for (const file of input.files) {
    const path = freeApplicationSourcePath(file.path);
    if (files.has(path)) throw new FreeApplicationBuildError(`duplicate source path: ${path}`);
    const fileBytes = Buffer.byteLength(file.content);
    if (fileBytes > FREE_APPLICATION_SOURCE_LIMITS.maxFileBytes) throw new FreeApplicationBuildError("application source file exceeds 2 MiB");
    files.set(path, file.content);
    sourceBytes += fileBytes;
    if (sourceBytes > FREE_APPLICATION_SOURCE_LIMITS.maxBytes) throw new FreeApplicationBuildError(`application source exceeds the ${FREE_APPLICATION_SOURCE_LIMITS.maxFiles} file / 4 MiB build limit`);
  }
  const entryPoint = freeApplicationSourcePath(input.entryPoint);
  if (!files.has(entryPoint) || !/\.[jt]sx$/u.test(entryPoint)) throw new FreeApplicationBuildError("the entry point must be a stored JSX or TSX file exporting a React component");
  const resolveSource = (path: string): string | undefined => [path, `${path}.ts`, `${path}.tsx`, `${path}.js`, `${path}.jsx`, `${path}.json`, `${path}/index.ts`, `${path}/index.tsx`].find(candidate => files.has(candidate));
  let result;
  try {
    result = await build({
      stdin: {
        contents: `import React from 'react';import {createRoot} from 'react-dom/client';import App from './${entryPoint}';createRoot(document.getElementById('root')).render(React.createElement(App));`,
        sourcefile: "__foundry_entry.tsx",
        loader: "tsx",
        resolveDir: process.cwd()
      },
      bundle: true,
      write: false,
      platform: "browser",
      format: "iife",
      target: "es2022",
      jsx: "automatic",
      define: { "process.env.NODE_ENV": '"production"' },
      outdir: "out",
      minify: true,
      sourcemap: false,
      logLevel: "silent",
      plugins: [{
        name: "foundry-project-source",
        setup(buildApi) {
          buildApi.onResolve({ filter: /.*/ }, args => {
            if (args.path === "@foundry/free-app") return { path: "sdk", namespace: "foundry-free-sdk" };
            // Trusted React package internals may resolve their own relative dependency files.
            if (args.namespace === "file" && /\/node_modules\/(?:react|react-dom|scheduler)\//u.test(args.importer.replace(/\\/gu, "/"))) {
              if (args.path.startsWith(".")) return undefined;
              if (ALLOWED_PACKAGES.has(args.path)) return { path: require.resolve(args.path) };
              return { errors: [{ text: `package import is not permitted: ${args.path}` }] };
            }
            if (ALLOWED_PACKAGES.has(args.path)) return { path: require.resolve(args.path) };
            if (!args.path.startsWith(".")) return { errors: [{ text: `only React, @foundry/free-app and stored relative imports are permitted: ${args.path}` }] };
            const importer = args.namespace === "foundry-project" ? args.importer : "__foundry_entry.tsx";
            const target = posix.normalize(posix.join(posix.dirname(importer), args.path));
            if (target.startsWith("..") || target.startsWith("/")) return { errors: [{ text: "source import leaves the project application" }] };
            const resolved = resolveSource(target);
            return resolved ? { path: resolved, namespace: "foundry-project" } : { errors: [{ text: `stored source file was not found: ${target}` }] };
          });
          buildApi.onLoad({ filter: /.*/, namespace: "foundry-project" }, args => ({
            contents: files.get(args.path)!,
            loader: args.path.split(".").at(-1) as Loader
          }));
          buildApi.onLoad({ filter: /.*/, namespace: "foundry-free-sdk" }, () => ({ contents: FREE_APPLICATION_SDK_SOURCE, loader: "js" }));
        }
      }]
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "React build failed";
    throw new FreeApplicationBuildError(message.slice(0, 4000));
  }
  const output = result.outputFiles ?? [];
  const script = output.find(file => file.path.endsWith(".js"))?.text.replace(/<\/script/giu, "<\\/script");
  const css = output.filter(file => file.path.endsWith(".css")).map(file => file.text).join("\n");
  if (!script) throw new FreeApplicationBuildError("React build produced no application bundle");
  const scriptHash = createHash("sha256").update(script).digest("base64");
  const title = input.title.replace(/[&<>"']/gu, value => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[value]!);
  const csp = applicationContentSecurityPolicy(scriptHash);
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><style>html,body,#root{margin:0;min-height:100%;font-family:system-ui,sans-serif}${css.replace(/<\/style/giu, "<\\/style")}</style></head><body><div id="root"></div><script>${script}</script></body></html>`;
  if (Buffer.byteLength(html) > 2 * 1024 * 1024) throw new FreeApplicationBuildError("application artifact exceeds 2 MiB");
  return { html, sha256: freeApplicationDigest(html) };
}
