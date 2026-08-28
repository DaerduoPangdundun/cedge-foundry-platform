import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const baseUrl = (process.env.FOUNDRY_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/$/, "");
const env = await loadEnv(resolve(process.cwd(), ".env"));
let cookie = "";
let csrfToken = "";

await authenticate();
const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const projectList = await jsonRequest("/api/v1/projects?limit=100");
const project = projectList.body.projects?.find((candidate) => candidate.status === "active")
  ?? projectList.body.projects?.[0];
assert(project?.projectId, "no project is available for Developer Application smoke verification");
const projectId = project.projectId;
for (const candidate of projectList.body.projects ?? []) {
  if (candidate.projectId) await cleanupStaleSmokeResources(candidate.projectId);
}
const ontology = await jsonRequest(`/api/v1/ontology?projectId=${encodeURIComponent(projectId)}`);
const objectType = ontology.body.objectTypes?.find((candidate) => !candidate.projectId || candidate.projectId === projectId);
assert(objectType?.id, "no visible object type is available for OSDK generation");

let applicationId;
let archived = false;
let serviceAccountId;
let serviceAccountUserId;
let smokeResult;
let pythonWheel;
let pythonPackage;
const ephemeralProjectResourceIds = [];
let bindingVerification = "not-run";
try {
  const serviceAccountCreated = await jsonRequest("/api/v1/auth/service-accounts", {
    method: "POST",
    body: {
      name: `osdk-smoke-${suffix}`,
      displayName: `OSDK smoke principal ${suffix}`,
      description: "Ephemeral service principal for Developer Application live verification",
      permissions: ["project.manage"]
    }
  }, 201);
  const serviceAccount = serviceAccountCreated.body.serviceAccount;
  serviceAccountId = serviceAccount.serviceAccountId;
  serviceAccountUserId = serviceAccount.userId;
  assert(serviceAccountId && serviceAccountUserId, "service-account creation did not return stable identifiers");
  const apiKeyCreated = await jsonRequest(
    `/api/v1/auth/service-accounts/${encodeURIComponent(serviceAccountId)}/api-keys`,
    { method: "POST", body: { name: `osdk-smoke-${suffix}` } },
    201
  );
  const serviceAccountApiKey = apiKeyCreated.body.token;
  assert(serviceAccountApiKey, "service-account API key creation did not return one-time key material");
  const created = await jsonRequest("/api/v1/developer-applications", {
    method: "POST",
    body: {
      projectId,
      slug: `osdk-smoke-${suffix}`,
      displayName: `OSDK backend smoke ${suffix}`,
      description: "Ephemeral live verification created by tools/quality/check_developer_application_sdk.mjs",
      applicationType: "backend_service",
      authorizationProfile: { mode: "service_principal" }
    }
  }, 201);
  const application = created.body.application;
  applicationId = application.applicationId;
  const bindingTargets = [];
  for (const definition of [{
    resourceId: `osdk-smoke-code-${suffix}`,
    name: `OSDK smoke code ${suffix}`,
    kind: "repository",
    resourceType: "code-repository",
    icon: "code"
  }, {
    resourceId: `osdk-smoke-workshop-${suffix}`,
    name: `OSDK smoke workshop ${suffix}`,
    kind: "workspace",
    resourceType: "runtime-workshop",
    icon: "application"
  }]) {
    const createdTarget = await jsonRequest(
      `/api/v1/projects/${encodeURIComponent(projectId)}/resources`,
      { method: "POST", body: { ...definition, status: "draft", tags: ["osdk-smoke", `application:${applicationId}`] } },
      201
    );
    assert(createdTarget.body.resource?.resourceId, `failed to create ${definition.resourceType} binding target`);
    ephemeralProjectResourceIds.push(createdTarget.body.resource.resourceId);
    bindingTargets.push(createdTarget.body.resource);
  }
  const createdBindings = [];
  for (const target of bindingTargets) {
    const bindingKind = target.resourceType === "code-repository" ? "code_repository" : "hosted_application";
    const binding = await jsonRequest(
      `/api/v1/developer-applications/${encodeURIComponent(applicationId)}/bindings?projectId=${encodeURIComponent(projectId)}`,
      { method: "POST", body: { kind: bindingKind, targetResourceId: target.resourceId } },
      201
    );
    assert(binding.body.binding?.status === "active", `${bindingKind} binding was not activated`);
    createdBindings.push(binding.body.binding);
  }
  const bindingList = await jsonRequest(
    `/api/v1/developer-applications/${encodeURIComponent(applicationId)}/bindings?projectId=${encodeURIComponent(projectId)}`
  );
  assert(bindingList.body.bindings?.filter((entry) => entry.status === "active").length === 2, "application binding registry did not persist both targets");
  for (const binding of createdBindings) {
    const removedBinding = await jsonRequest(
      `/api/v1/developer-applications/${encodeURIComponent(applicationId)}/bindings/${encodeURIComponent(binding.bindingId)}?projectId=${encodeURIComponent(projectId)}`,
      { method: "DELETE" }
    );
    assert(removedBinding.body.binding?.status === "removed", "application binding removal was not persisted");
  }
  bindingVerification = "verified";
  const selected = await jsonRequest(
    `/api/v1/developer-applications/${encodeURIComponent(applicationId)}/resources?projectId=${encodeURIComponent(projectId)}`,
    {
      method: "PUT",
      body: {
        expectedRevision: application.revision,
        resources: {
          objectTypeIds: [objectType.id],
          platformOperations: ["objects.query", "objects.read"]
        }
      }
    }
  );
  const validation = await jsonRequest(
    `/api/v1/developer-applications/${encodeURIComponent(applicationId)}/validate?projectId=${encodeURIComponent(projectId)}`,
    { method: "POST", body: {} }
  );
  assert(validation.body.validation?.ok === true, "Developer Application selection did not validate");
  const generated = await jsonRequest(
    `/api/v1/developer-applications/${encodeURIComponent(applicationId)}/sdk-generations?projectId=${encodeURIComponent(projectId)}`,
    {
      method: "POST",
      body: {
        semver: "0.1.0",
        expectedApplicationRevision: selected.body.application.revision,
        idempotencyKey: `osdk-smoke-${suffix}`
      }
    },
    202
  );
  const generation = generated.body.generation;
  assert(generation?.status === "succeeded", `OSDK generation did not succeed: ${generation?.status ?? "missing"}`);
  const version = generation.version;
  assert(version?.artifact?.sha256, "OSDK generation did not return artifact metadata");
  const typescriptPackage = version.artifacts?.find((entry) => entry.language === "typescript");
  pythonPackage = version.artifacts?.find((entry) => entry.language === "python");
  assert(typescriptPackage?.ecosystem === "npm", "OSDK version did not publish the TypeScript npm artifact");
  assert(pythonPackage?.ecosystem === "pypi", "OSDK version did not publish the Python wheel artifact");

  const artifact = await rawRequest(
    `/api/v1/developer-applications/${encodeURIComponent(applicationId)}/sdk-versions/0.1.0/artifact?projectId=${encodeURIComponent(projectId)}`
  );
  assert(artifact.response.status === 200, `artifact download returned HTTP ${artifact.response.status}`);
  assert(artifact.bytes.length === version.artifact.bytes, "artifact byte length differs from version metadata");
  assert(artifact.bytes[0] === 0x1f && artifact.bytes[1] === 0x8b, "artifact is not a gzip package");
  assert(artifact.response.headers.get("x-foundry-artifact-sha256") === version.artifact.sha256, "artifact digest header mismatch");
  const pythonArtifact = await rawRequest(
    `/api/v1/developer-applications/${encodeURIComponent(applicationId)}/sdk-versions/0.1.0/artifacts/python?projectId=${encodeURIComponent(projectId)}`
  );
  assert(pythonArtifact.response.status === 200, `Python artifact download returned HTTP ${pythonArtifact.response.status}`);
  assert(pythonArtifact.bytes.length === pythonPackage.artifact.bytes, "Python artifact byte length differs from version metadata");
  assert(pythonArtifact.bytes[0] === 0x50 && pythonArtifact.bytes[1] === 0x4b, "Python artifact is not a wheel ZIP package");
  assert(pythonArtifact.response.headers.get("content-type")?.startsWith("application/zip"), "Python artifact content type is not application/zip");
  assert(pythonArtifact.response.headers.get("x-foundry-artifact-sha256") === pythonPackage.artifact.sha256, "Python artifact digest header mismatch");
  pythonWheel = pythonArtifact.bytes;

  const registry = await jsonRequest(`/api/v1/osdk-registry/packages?projectId=${encodeURIComponent(projectId)}`);
  const registryPackage = registry.body.packages?.find((entry) => entry.applicationId === applicationId);
  assert(registryPackage?.latestVersion === "0.1.0", "generated SDK was not published to the internal registry");
  assert(registryPackage.versions?.[0]?.manifestSha256 === version.snapshotSha256, "registry manifest digest differs from immutable version");
  assert(registryPackage.versions?.[0]?.integrity?.startsWith("sha256-"), "registry version has no package integrity");
  const registryPython = registryPackage.versions?.[0]?.artifacts?.find((entry) => entry.language === "python");
  assert(registryPython?.ecosystem === "pypi", "registry version did not expose Python distribution metadata");
  const registryArtifact = await rawRequest(registryPackage.versions[0].artifactPath);
  assert(registryArtifact.response.status === 200, `registry artifact returned HTTP ${registryArtifact.response.status}`);
  assert(registryArtifact.response.headers.get("x-foundry-registry") === "foundry-internal", "registry artifact did not identify its governed source");
  assert(registryArtifact.bytes.length === artifact.bytes.length, "registry artifact differs from direct immutable artifact");
  const registryPythonArtifact = await rawRequest(registryPython.artifactPath);
  assert(registryPythonArtifact.response.status === 200, `registry Python artifact returned HTTP ${registryPythonArtifact.response.status}`);
  assert(registryPythonArtifact.bytes.length === pythonArtifact.bytes.length, "registry Python artifact differs from direct immutable artifact");

  const compatibilityAudit = await jsonRequest(
    `/api/v1/developer-applications/${encodeURIComponent(applicationId)}/sdk-versions/0.1.0/compatibility-audits?projectId=${encodeURIComponent(projectId)}`,
    { method: "POST", body: {} },
    201
  );
  assert(compatibilityAudit.body.audit?.status === "compatible", "fresh SDK version was not compatible with the live registries");
  const compatibilityHistory = await jsonRequest(
    `/api/v1/developer-applications/${encodeURIComponent(applicationId)}/sdk-versions/0.1.0/compatibility-audits?projectId=${encodeURIComponent(projectId)}`
  );
  assert(compatibilityHistory.body.audits?.some((entry) => entry.auditId === compatibilityAudit.body.audit.auditId), "compatibility audit was not persisted");

  const directServiceToken = await jsonRequest(
    `/api/v1/developer-applications/${encodeURIComponent(applicationId)}/tokens?projectId=${encodeURIComponent(projectId)}`,
    { method: "POST", body: { semver: "0.1.0", ttlSeconds: 300 } },
    409
  );
  assert(directServiceToken.body.code === "AUTHORIZATION_CLIENT_REQUIRED", "backend application bypassed confidential client exchange");

  const authorizationCredential = await jsonRequest(
    `/api/v1/developer-applications/${encodeURIComponent(applicationId)}/authorization-clients?projectId=${encodeURIComponent(projectId)}`,
    {
      method: "POST",
      body: { displayName: `OSDK smoke worker ${suffix}`, principalId: serviceAccountUserId }
    },
    201
  );
  const authorizationClient = authorizationCredential.body.credential?.client;
  const clientSecret = authorizationCredential.body.credential?.clientSecret;
  assert(authorizationClient?.clientId && clientSecret, "confidential authorization client did not return one-time credentials");
  assert(authorizationClient.secretConfigured === true, "confidential client metadata does not report configured secret");
  assert(authorizationClient.secretRef === undefined, "authorization client leaked its secret reference");

  const issued = await jsonRequest(
    `/api/v1/developer-applications/${encodeURIComponent(applicationId)}/authorization-clients/${encodeURIComponent(authorizationClient.clientId)}/tokens?projectId=${encodeURIComponent(projectId)}`,
    {
      method: "POST",
      accessToken: serviceAccountApiKey,
      body: { clientSecret, semver: "0.1.0", ttlSeconds: 300 }
    },
    201
  );
  const applicationToken = issued.body.token?.applicationToken;
  assert(applicationToken, "authorization client exchange returned no application token");
  assert(issued.body.token?.primaryCredentialSource === "api_key", "application token was not bound to the service-account API key source");
  const selectedRead = await jsonRequest("/api/v1/objects/query?" + new URLSearchParams({ projectId }), {
    method: "POST",
    accessToken: serviceAccountApiKey,
    applicationToken,
    body: { objectTypeId: objectType.id, projectId, scope: "project", limit: 1 }
  });
  assert(selectedRead.response.status === 200, "selected object type was rejected under the application token");
  const pythonVerification = await verifyPythonWheel({
    bytes: pythonWheel,
    fileName: pythonPackage.artifact.fileName,
    packageName: pythonPackage.packageName,
    baseUrl,
    accessToken: serviceAccountApiKey,
    applicationToken,
    objectTypeId: objectType.id,
    projectId
  });
  assert(pythonVerification.applicationId === applicationId, "Python OSDK imported a different application manifest");
  assert(pythonVerification.projectId === projectId, "Python OSDK imported a different project manifest");
  assert(pythonVerification.queryOk === true, "Python OSDK could not execute a governed object query");

  const restricted = await jsonRequest("/api/v1/objects/query?" + new URLSearchParams({ projectId }), {
    method: "POST",
    accessToken: serviceAccountApiKey,
    applicationToken,
    body: { objectTypeId: "__osdk_smoke_unselected__", projectId, scope: "project", limit: 1 }
  }, 403);
  assert(restricted.body.code === "APPLICATION_RESOURCE_FORBIDDEN", "unselected object type was not rejected by the manifest boundary");

  const rotatedCredential = await jsonRequest(
    `/api/v1/developer-applications/${encodeURIComponent(applicationId)}/authorization-clients/${encodeURIComponent(authorizationClient.clientId)}/rotate?projectId=${encodeURIComponent(projectId)}`,
    { method: "POST", body: {} }
  );
  const rotatedSecret = rotatedCredential.body.credential?.clientSecret;
  assert(rotatedSecret && rotatedSecret !== clientSecret, "authorization client rotation did not return new one-time credentials");
  const staleToken = await jsonRequest("/api/v1/objects/query?" + new URLSearchParams({ projectId }), {
    method: "POST",
    accessToken: serviceAccountApiKey,
    applicationToken,
    body: { objectTypeId: objectType.id, projectId, scope: "project", limit: 1 }
  }, 403);
  assert(staleToken.body.code === "AUTHORIZATION_CLIENT_BINDING_STALE", "credential rotation did not invalidate the old application token");
  const staleSecret = await jsonRequest(
    `/api/v1/developer-applications/${encodeURIComponent(applicationId)}/authorization-clients/${encodeURIComponent(authorizationClient.clientId)}/tokens?projectId=${encodeURIComponent(projectId)}`,
    { method: "POST", accessToken: serviceAccountApiKey, body: { clientSecret, semver: "0.1.0" } },
    401
  );
  assert(staleSecret.body.code === "AUTHORIZATION_CLIENT_CREDENTIAL_INVALID", "rotated client secret remained usable");
  const rotatedIssue = await jsonRequest(
    `/api/v1/developer-applications/${encodeURIComponent(applicationId)}/authorization-clients/${encodeURIComponent(authorizationClient.clientId)}/tokens?projectId=${encodeURIComponent(projectId)}`,
    { method: "POST", accessToken: serviceAccountApiKey, body: { clientSecret: rotatedSecret, semver: "0.1.0" } },
    201
  );
  const rotatedApplicationToken = rotatedIssue.body.token?.applicationToken;
  assert(rotatedApplicationToken, "rotated authorization client could not exchange credentials");
  await jsonRequest(
    `/api/v1/developer-applications/${encodeURIComponent(applicationId)}/authorization-clients/${encodeURIComponent(authorizationClient.clientId)}?projectId=${encodeURIComponent(projectId)}`,
    { method: "DELETE" }
  );
  const clientRevoked = await jsonRequest("/api/v1/objects/query?" + new URLSearchParams({ projectId }), {
    method: "POST",
    accessToken: serviceAccountApiKey,
    applicationToken: rotatedApplicationToken,
    body: { objectTypeId: objectType.id, projectId, scope: "project", limit: 1 }
  }, 403);
  assert(clientRevoked.body.code === "AUTHORIZATION_CLIENT_REVOKED", "authorization client revocation did not invalidate its application token");

  const versionCredential = await jsonRequest(
    `/api/v1/developer-applications/${encodeURIComponent(applicationId)}/authorization-clients?projectId=${encodeURIComponent(projectId)}`,
    { method: "POST", body: { displayName: `OSDK version smoke ${suffix}`, principalId: serviceAccountUserId } },
    201
  );
  const versionClient = versionCredential.body.credential?.client;
  const versionClientSecret = versionCredential.body.credential?.clientSecret;
  assert(versionClient?.clientId && versionClientSecret, "second confidential authorization client was not created");
  const versionIssue = await jsonRequest(
    `/api/v1/developer-applications/${encodeURIComponent(applicationId)}/authorization-clients/${encodeURIComponent(versionClient.clientId)}/tokens?projectId=${encodeURIComponent(projectId)}`,
    { method: "POST", accessToken: serviceAccountApiKey, body: { clientSecret: versionClientSecret, semver: "0.1.0" } },
    201
  );
  const versionApplicationToken = versionIssue.body.token?.applicationToken;

  await jsonRequest(
    `/api/v1/developer-applications/${encodeURIComponent(applicationId)}/sdk-versions/0.1.0/revoke?projectId=${encodeURIComponent(projectId)}`,
    { method: "POST", body: {} }
  );
  const revoked = await jsonRequest("/api/v1/objects/query?" + new URLSearchParams({ projectId }), {
    method: "POST",
    accessToken: serviceAccountApiKey,
    applicationToken: versionApplicationToken,
    body: { objectTypeId: objectType.id, projectId, scope: "project", limit: 1 }
  }, 403);
  assert(revoked.body.code === "SDK_VERSION_REVOKED", "revoked SDK version did not invalidate its application token");

  const clients = await jsonRequest(
    `/api/v1/developer-applications/${encodeURIComponent(applicationId)}/authorization-clients?projectId=${encodeURIComponent(projectId)}`
  );
  assert(clients.body.clients?.length === 2, "authorization client registry did not retain lifecycle metadata");
  assert(clients.body.clients.every((client) => client.secretRef === undefined && client.clientSecret === undefined), "authorization client list leaked secret material");
  const usage = await jsonRequest(
    `/api/v1/developer-applications/${encodeURIComponent(applicationId)}/usage?projectId=${encodeURIComponent(projectId)}&limit=100`
  );
  assert(usage.body.usage?.authorized >= 2, "application usage did not record successful TypeScript/HTTP and Python calls");
  assert(usage.body.usage?.denied >= 4, "application usage did not record governed authorization denials");
  assert(usage.body.usage?.byReason?.some((entry) => entry.id === "APPLICATION_RESOURCE_FORBIDDEN"), "application usage omitted resource restriction denials");
  assert(usage.body.usage?.byReason?.some((entry) => entry.id === "SDK_VERSION_REVOKED"), "application usage omitted revoked version denials");

  const current = await jsonRequest(
    `/api/v1/developer-applications/${encodeURIComponent(applicationId)}?projectId=${encodeURIComponent(projectId)}`
  );
  await jsonRequest(
    `/api/v1/developer-applications/${encodeURIComponent(applicationId)}/archive?projectId=${encodeURIComponent(projectId)}`,
    { method: "POST", body: { expectedRevision: current.body.application.revision } }
  );
  archived = true;

  smokeResult = {
    ok: true,
    projectId,
    applicationId,
    objectTypeId: objectType.id,
    generationId: generation.generationId,
    packageName: version.packageName,
    semver: version.semver,
    artifactBytes: artifact.bytes.length,
    artifactSha256: version.artifact.sha256,
    generatorVersion: version.generatorVersion,
    registryPublication: "verified",
    pythonWheel: "installed-imported-and-queried",
    compatibilityAudit: compatibilityAudit.body.audit.status,
    usageTelemetry: { authorized: usage.body.usage.authorized, denied: usage.body.usage.denied },
    applicationBindings: bindingVerification,
    serviceAccountApiKeyBinding: "verified",
    applicationTokenRestriction: "verified",
    authorizationClientRotation: "verified",
    authorizationClientRevocation: "verified",
    revokedVersionEnforcement: "verified",
    archived
  };
} finally {
  if (applicationId && !archived) {
    await bestEffortArchive(applicationId, projectId);
  }
  for (const resourceId of ephemeralProjectResourceIds) {
    await bestEffortDeleteProjectResource(projectId, resourceId);
  }
  if (serviceAccountId) {
    await bestEffortDeleteServiceAccount(serviceAccountId);
  }
}
assert(smokeResult, "OSDK smoke completed without a result");
process.stdout.write(`${JSON.stringify(smokeResult, null, 2)}\n`);

async function verifyPythonWheel(options) {
  assert(options.bytes?.length, "Python wheel bytes are unavailable");
  const directory = await mkdtemp(join(tmpdir(), "foundry-osdk-python-"));
  const wheelPath = join(directory, options.fileName);
  const installPath = join(directory, "site-packages");
  const moduleName = options.packageName.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").toLowerCase();
  const objectAccessor = pythonIdentifier(options.objectTypeId);
  const script = [
    "import importlib, json, os, sys",
    "sys.path.insert(0, os.environ['FOUNDRY_OSDK_IMPORT_PATH'])",
    "module = importlib.import_module(os.environ['FOUNDRY_OSDK_MODULE'])",
    "client_type = next(getattr(module, name) for name in module.__all__ if name.endswith('Client'))",
    "client = client_type(base_url=os.environ['FOUNDRY_OSDK_BASE_URL'], access_token=os.environ['FOUNDRY_OSDK_ACCESS_TOKEN'], application_token=os.environ['FOUNDRY_OSDK_APPLICATION_TOKEN'])",
    "result = getattr(client.objects, os.environ['FOUNDRY_OSDK_OBJECT_ACCESSOR']).query(limit=1)",
    "print(json.dumps({'applicationId': module.APPLICATION_ID, 'projectId': module.PROJECT_ID, 'sdkVersion': module.SDK_VERSION, 'queryOk': isinstance(result, dict)}))"
  ].join("\n");
  try {
    await writeFile(wheelPath, options.bytes);
    await runPython([
      "-m", "pip", "install", "--disable-pip-version-check", "--no-deps", "--target", installPath, wheelPath
    ], {});
    const result = await runPython(["-c", script], {
      FOUNDRY_OSDK_IMPORT_PATH: installPath,
      FOUNDRY_OSDK_MODULE: moduleName,
      FOUNDRY_OSDK_BASE_URL: options.baseUrl,
      FOUNDRY_OSDK_ACCESS_TOKEN: options.accessToken,
      FOUNDRY_OSDK_APPLICATION_TOKEN: options.applicationToken,
      FOUNDRY_OSDK_OBJECT_ACCESSOR: objectAccessor
    });
    return JSON.parse(result.stdout.trim());
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function runPython(args, extraEnv) {
  const candidates = process.platform === "win32"
    ? [["python", args], ["py", ["-3", ...args]]]
    : [["python3", args], ["python", args]];
  let lastError;
  for (const [command, commandArgs] of candidates) {
    try {
      return await spawnCapture(command, commandArgs, { ...process.env, ...extraEnv });
    } catch (error) {
      lastError = error;
      if (error.code !== "ENOENT") throw error;
    }
  }
  throw lastError ?? new Error("Python 3 executable was not found");
}

function spawnCapture(command, args, env) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(command, args, { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", rejectPromise);
    child.on("close", (code) => {
      if (code === 0) resolvePromise({ stdout, stderr });
      else rejectPromise(Object.assign(new Error(`Python OSDK verification exited ${code}: ${stderr.trim()}`), { code }));
    });
  });
}

function pythonIdentifier(value) {
  const words = value.replace(/([a-z0-9])([A-Z])/g, "$1_$2").split(/[^A-Za-z0-9]+/).filter(Boolean);
  let identifier = words.join("_").toLowerCase() || "resource";
  if (/^\d/.test(identifier)) identifier = `resource_${identifier}`;
  return identifier;
}

async function authenticate() {
  const status = await jsonRequest("/api/v1/auth/status", {}, 200, false);
  if (!status.body.requireLogin) return;
  const username = env.PLATFORM_AUTH_DEV_ADMIN_USERNAME ?? "admin";
  const configuredPassword = env.PLATFORM_AUTH_DEV_ADMIN_PASSWORD;
  assert(configuredPassword, "PLATFORM_AUTH_DEV_ADMIN_PASSWORD is required for live OSDK verification");
  const password = env.PLATFORM_AUTH_OSDK_SMOKE_PASSWORD ?? configuredPassword;
  const endpoint = status.body.bootstrapRequired ? "/api/v1/auth/bootstrap" : "/api/v1/auth/login";
  const body = status.body.bootstrapRequired
    ? {
        username,
        displayName: env.PLATFORM_AUTH_DEV_ADMIN_DISPLAY_NAME ?? "Platform Admin",
        password
      }
    : { usernameOrEmail: username, password };
  const response = await fetch(`${baseUrl}${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
    body: JSON.stringify(body)
  });
  const responseBody = await parseResponseJson(response);
  assert(response.ok, `platform authentication returned HTTP ${response.status}: ${responseBody.error ?? "unknown error"}`);
  captureCookies(response.headers);
  assert(cookie, "platform authentication did not return a session cookie");
}

async function jsonRequest(path, options = {}, expectedStatus = 200, includeAuth = true) {
  const { response, text } = await request(path, options, includeAuth);
  let body;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`${path} returned non-JSON HTTP ${response.status}`);
  }
  assert(response.status === expectedStatus, `${path} returned HTTP ${response.status}, expected ${expectedStatus}: ${body.error ?? text}`);
  return { response, body };
}

async function rawRequest(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers: requestHeaders(options, true),
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {})
  });
  return { response, bytes: new Uint8Array(await response.arrayBuffer()) };
}

async function request(path, options, includeAuth) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers: requestHeaders(options, includeAuth),
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {})
  });
  return { response, text: await response.text() };
}

function requestHeaders(options, includeAuth) {
  const headers = { Accept: "application/json" };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.accessToken) headers.Authorization = `Bearer ${options.accessToken}`;
  else if (includeAuth && cookie) headers.Cookie = cookie;
  if (!options.accessToken && includeAuth && csrfToken && options.method && options.method !== "GET") {
    headers["X-Platform-CSRF-Token"] = csrfToken;
  }
  if (options.applicationToken) headers["X-Foundry-Application-Token"] = options.applicationToken;
  return headers;
}

function captureCookies(headers) {
  const setCookies = typeof headers.getSetCookie === "function"
    ? headers.getSetCookie()
    : [headers.get("set-cookie")].filter(Boolean);
  const pairs = setCookies.map((value) => value.split(";", 1)[0]).filter(Boolean);
  cookie = pairs.join("; ");
  const csrf = pairs.find((value) => value.startsWith("platform_csrf="));
  csrfToken = csrf ? decodeURIComponent(csrf.slice("platform_csrf=".length)) : "";
}

async function bestEffortArchive(id, projectId) {
  try {
    const current = await jsonRequest(`/api/v1/developer-applications/${encodeURIComponent(id)}?projectId=${encodeURIComponent(projectId)}`);
    await jsonRequest(
      `/api/v1/developer-applications/${encodeURIComponent(id)}/archive?projectId=${encodeURIComponent(projectId)}`,
      { method: "POST", body: { expectedRevision: current.body.application.revision } }
    );
  } catch {
    // Preserve the original smoke failure while leaving an auditable record for diagnosis.
  }
}

async function bestEffortDeleteServiceAccount(serviceAccountId) {
  try {
    await jsonRequest(`/api/v1/auth/service-accounts/${encodeURIComponent(serviceAccountId)}`, { method: "DELETE" });
  } catch {
    // Preserve the original smoke failure while cleanup remains best-effort.
  }
}

async function bestEffortDeleteProjectResource(projectId, resourceId) {
  try {
    await jsonRequest(
      `/api/v1/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(resourceId)}`,
      { method: "DELETE", body: {} }
    );
  } catch {
    // Preserve the original smoke failure while cleanup remains best-effort.
  }
}

async function cleanupStaleSmokeResources(projectId) {
  for (const resourceType of ["code-repository", "runtime-workshop"]) {
    try {
      const listed = await jsonRequest(
        `/api/v1/projects/${encodeURIComponent(projectId)}/resources?resourceType=${encodeURIComponent(resourceType)}&limit=500`
      );
      const stale = (listed.body.resources ?? []).filter((resource) =>
        resource.resourceId?.startsWith("osdk-smoke-") && resource.tags?.includes("osdk-smoke")
      );
      for (const resource of stale) await bestEffortDeleteProjectResource(projectId, resource.resourceId);
    } catch {
      // Cleanup is defensive; the main smoke will still create isolated resources and report any functional failure.
    }
  }
}

async function parseResponseJson(response) {
  try {
    return await response.json();
  } catch {
    return {};
  }
}

async function loadEnv(path) {
  const values = { ...process.env };
  try {
    const text = await readFile(path, "utf8");
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
      const [name, ...rest] = trimmed.split("=");
      if (values[name] !== undefined) continue;
      let value = rest.join("=").trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      values[name] = value;
    }
  } catch {
    // Environment-only configuration is supported.
  }
  return values;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
