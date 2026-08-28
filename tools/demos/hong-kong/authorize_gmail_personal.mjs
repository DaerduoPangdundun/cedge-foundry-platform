#!/usr/bin/env node
import { createHash, randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { resolve } from "node:path";
import process from "node:process";
import {
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson
} from "../../lib/platform_authenticated_api.mjs";

const args = new Map(process.argv.slice(2).map((value, index, all) => value.startsWith("--")
  ? [value, all[index + 1]?.startsWith("--") ? "" : all[index + 1] ?? ""]
  : ["", ""]));
await loadPlatformDotEnv(resolve(process.cwd(), ".env"));
const projectId = required(args.get("--project-id"), "--project-id");
const sourceId = required(args.get("--source-id"), "--source-id");
const oauthClientFile = args.get("--oauth-client-file")?.trim();
const oauthClient = oauthClientFile ? JSON.parse(await readFile(resolve(oauthClientFile), "utf8")) : {};
const installedClient = oauthClient.installed ?? oauthClient.web ?? oauthClient;
const clientId = required(args.get("--client-id") ?? installedClient.client_id ?? process.env.GMAIL_OAUTH_CLIENT_ID, "--client-id, GMAIL_OAUTH_CLIENT_ID, or oauth client file client_id");
const clientSecret = required(
  process.argv.includes("--client-secret-stdin") ? await readStandardInput() : installedClient.client_secret ?? process.env.GMAIL_OAUTH_CLIENT_SECRET,
  "--client-secret-stdin, GMAIL_OAUTH_CLIENT_SECRET, or oauth client file client_secret"
);
const apiBase = (process.env.PLATFORM_API_BASE ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");
const port = positiveInt(args.get("--port"), 53682);
const redirectUri = `http://127.0.0.1:${port}/oauth2/callback`;
const state = randomBytes(24).toString("base64url");
const verifier = randomBytes(48).toString("base64url");
const challenge = createHash("sha256").update(verifier, "utf8").digest("base64url");
const enableDrafts = process.argv.includes("--enable-drafts");
const fullAccess = process.argv.includes("--full-access");
const authorizationUrlFile = args.get("--authorization-url-file")?.trim();
const scopes = [
  ...(fullAccess
    ? ["https://mail.google.com/", "https://www.googleapis.com/auth/gmail.settings.basic"]
    : ["https://www.googleapis.com/auth/gmail.readonly", ...(enableDrafts ? ["https://www.googleapis.com/auth/gmail.compose"] : [])])
];
const authorizationUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
authorizationUrl.search = new URLSearchParams({
  client_id: clientId,
  redirect_uri: redirectUri,
  response_type: "code",
  scope: scopes.join(" "),
  access_type: "offline",
  prompt: "consent",
  include_granted_scopes: "true",
  state,
  code_challenge: challenge,
  code_challenge_method: "S256"
}).toString();

const callback = waitForAuthorizationCallback({ port, state });
if (authorizationUrlFile) {
  await writeFile(resolve(authorizationUrlFile), JSON.stringify({
    authorizationUrl: authorizationUrl.toString(),
    redirectUri,
    scopes
  }), { encoding: "utf8", flag: "wx" });
}
console.log(JSON.stringify({
  ok: true,
  kind: "gmail_personal_oauth_authorization_pending",
  authorizationUrl: authorizationUrl.toString(),
  redirectUri,
  scopes,
  note: "Open authorizationUrl in the consenting Gmail account. No token is printed or written to disk."
}, null, 2));
const code = await callback;
const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
  method: "POST",
  headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    code,
    code_verifier: verifier,
    grant_type: "authorization_code",
    redirect_uri: redirectUri
  }).toString(),
  redirect: "error"
});
const tokenBody = await tokenResponse.json().catch(() => ({}));
if (!tokenResponse.ok || typeof tokenBody?.refresh_token !== "string" || !tokenBody.refresh_token.trim()) {
  throw new Error(`Google OAuth token exchange failed (${tokenResponse.status}); revoke the incomplete grant before retrying if necessary.`);
}
const session = await createPlatformAuthenticatedSession(apiBase);
const stored = await platformSessionRequestJson(session, `/api/v1/data-connection/source-credentials/rotate?${new URLSearchParams({ projectId })}`, {
  method: "POST",
  body: {
    sourceId,
    label: "Personal Gmail OAuth credential",
    values: { clientSecret, refreshToken: tokenBody.refresh_token },
    rotationIntervalDays: 90
  }
});
if (!stored.ok) throw new Error(`Platform secret storage failed (${stored.status}): ${JSON.stringify(stored.body)}`);
const registry = await platformSessionRequestJson(session, `/api/v1/data-connection?${new URLSearchParams({ projectId })}`);
if (!registry.ok) throw new Error(`Platform Gmail source lookup failed (${registry.status}).`);
const configuredSource = Array.isArray(registry.body?.sources)
  ? registry.body.sources.find((candidate) => candidate?.id === sourceId)
  : undefined;
const configuredBinding = Array.isArray(configuredSource?.projectBindings)
  ? configuredSource.projectBindings.find((binding) => binding?.origin === "configured_source")
  : undefined;
if (!configuredBinding?.configuration || typeof configuredBinding.configuration !== "object") {
  throw new Error("Platform Gmail source configuration binding was not found after credential rotation.");
}
const configured = await platformSessionRequestJson(
  session,
  `/api/v1/data-connection/sources/${encodeURIComponent(sourceId)}/configuration?${new URLSearchParams({ projectId })}`,
  { method: "PATCH", body: { configuration: { ...configuredBinding.configuration, clientId } } }
);
if (!configured.ok) throw new Error(`Platform Gmail client ID update failed (${configured.status}): ${JSON.stringify(configured.body)}`);
console.log(JSON.stringify({
  ok: true,
  kind: "gmail_personal_oauth_authorized",
  projectId,
  sourceId,
  credentialStatus: stored.body?.credential?.status,
  clientIdUpdatedInProjectConfiguration: true,
  refreshTokenStoredInPlatformSecretBoundary: true,
  refreshTokenPrinted: false,
  refreshTokenWrittenToDisk: false
}, null, 2));

function waitForAuthorizationCallback({ port, state }) {
  return new Promise((resolveCode, reject) => {
    const timeout = setTimeout(() => {
      server.close();
      reject(new Error("Google OAuth authorization timed out after fifteen minutes."));
    }, 900_000);
    const server = createServer((request, response) => {
      const url = new URL(request.url ?? "/", `http://127.0.0.1:${port}`);
      if (url.pathname !== "/oauth2/callback") {
        response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
        response.end("Not found");
        return;
      }
      const error = url.searchParams.get("error");
      const returnedState = url.searchParams.get("state");
      const code = url.searchParams.get("code");
      if (error || returnedState !== state || !code) {
        response.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
        response.end("Gmail authorization failed. You may close this tab.");
        clearTimeout(timeout);
        server.close();
        reject(new Error(error ? `Google OAuth returned ${error}.` : "Google OAuth callback validation failed."));
        return;
      }
      response.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
      response.end("Gmail authorization was received and stored through the platform secret boundary. You may close this tab.");
      clearTimeout(timeout);
      server.close();
      resolveCode(code);
    });
    server.on("error", reject);
    server.listen(port, "127.0.0.1");
  });
}

function required(value, name) {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${name} is required.`);
  return value.trim();
}

async function readStandardInput() {
  let value = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) value += chunk;
  return value.trim();
}

function positiveInt(value, fallback) {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 && parsed < 65_536 ? parsed : fallback;
}
