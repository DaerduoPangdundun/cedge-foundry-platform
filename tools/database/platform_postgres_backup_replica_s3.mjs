import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand
} from "@aws-sdk/client-s3";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { Agent as HttpAgent } from "node:http";
import { Agent as HttpsAgent } from "node:https";
import { mkdir, open, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { hostname } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { NodeHttpHandler } from "@smithy/node-http-handler";

const MAX_JSON_BYTES = 1024 * 1024;
const MAX_DIRECTORY_ENTRIES = 10_000;
const MIN_MULTIPART_BYTES = 5 * 1024 * 1024;
const DEFAULT_MULTIPART_THRESHOLD = 100 * 1024 * 1024;
const DEFAULT_PART_BYTES = 64 * 1024 * 1024;
const REPLICA_ENV_PREFIX = "PLATFORM_POSTGRES_BACKUP_REPLICA_";
const DEFAULT_CONNECTION_TIMEOUT_MS = 10_000;
const DEFAULT_REQUEST_TIMEOUT_MS = 2 * 60 * 60_000;
const DEFAULT_SOCKET_TIMEOUT_MS = 60_000;
const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_MAX_SOCKETS = 8;

function configured(value) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function booleanValue(value, fallback = false) {
  if (value === undefined || value === null || value === "") return fallback;
  if (String(value).toLowerCase() === "true") return true;
  if (String(value).toLowerCase() === "false") return false;
  throw new Error(`invalid boolean value: ${value}`);
}

function boundedIntegerValue(value, fallback, minimum, maximum, label) {
  if (value === undefined || value === null || value === "") return fallback;
  if (!/^\d+$/u.test(String(value).trim())) throw new Error(`${label} must be a positive integer`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(`${label} must be between ${minimum} and ${maximum}`);
  }
  return parsed;
}

function safeSourceId(value) {
  const sourceId = configured(value);
  if (!sourceId || !/^[a-z0-9][a-z0-9._-]{2,63}$/u.test(sourceId)) {
    throw new Error("PLATFORM_POSTGRES_BACKUP_REPLICA_SOURCE_ID must be a 3-64 character lowercase storage identity");
  }
  return sourceId;
}

function safePrefix(value) {
  const prefix = configured(value) ?? "foundry/postgres-backups";
  const normalized = prefix.replace(/^\/+|\/+$/gu, "");
  if (!normalized || normalized.includes("..") || normalized.includes("\\")) {
    throw new Error("PLATFORM_POSTGRES_BACKUP_REPLICA_PREFIX must be a safe object-key prefix");
  }
  return normalized;
}

function validateEndpoint(value, options = {}) {
  const endpoint = configured(value);
  if (!endpoint) return undefined;
  const parsed = new URL(endpoint);
  if (!options.allowInsecureEndpoint && parsed.protocol !== "https:") {
    throw new Error("backup replica endpoint must use HTTPS unless --allow-insecure-endpoint is explicit");
  }
  const host = parsed.hostname.toLowerCase();
  const localHosts = new Set(["localhost", "127.0.0.1", "::1", hostname().toLowerCase()]);
  if (!options.allowLoopbackEndpoint && localHosts.has(host)) {
    throw new Error("backup replica endpoint must not resolve to this host unless --allow-loopback-endpoint is explicit");
  }
  return parsed.toString().replace(/\/$/u, "");
}

export function readBackupReplicaS3Config(environment = process.env, options = {}) {
  const prefix = REPLICA_ENV_PREFIX;
  const backend = configured(environment[`${prefix}BACKEND`]);
  const anyConfigured = Object.keys(environment).some((key) => key.startsWith(prefix) && configured(environment[key]));
  if (!backend && !anyConfigured) return { configured: false, backend: undefined };
  if (backend !== "s3") throw new Error("PLATFORM_POSTGRES_BACKUP_REPLICA_BACKEND must be s3");
  const bucket = configured(environment[`${prefix}BUCKET`]);
  const region = configured(environment[`${prefix}REGION`]);
  const accessKeyId = configured(environment[`${prefix}ACCESS_KEY_ID`]);
  const secretAccessKey = configured(environment[`${prefix}SECRET_ACCESS_KEY`]);
  if (!bucket || !region || !accessKeyId || !secretAccessKey) {
    throw new Error("backup replica S3 bucket, region, access key id, and secret access key are required");
  }
  const serverSideEncryption = configured(environment[`${prefix}SERVER_SIDE_ENCRYPTION`]) ?? "AES256";
  if (!new Set(["AES256", "aws:kms", "none"]).has(serverSideEncryption)) {
    throw new Error("backup replica server-side encryption must be AES256, aws:kms, or none");
  }
  const kmsKeyId = configured(environment[`${prefix}KMS_KEY_ID`]);
  if (serverSideEncryption === "aws:kms" && !kmsKeyId) throw new Error("backup replica KMS key id is required for aws:kms");
  return {
    configured: true,
    backend,
    bucket,
    region,
    endpoint: validateEndpoint(environment[`${prefix}ENDPOINT`], options),
    forcePathStyle: booleanValue(environment[`${prefix}FORCE_PATH_STYLE`], false),
    connectionTimeoutMs: boundedIntegerValue(
      environment[`${prefix}CONNECTION_TIMEOUT_MS`], DEFAULT_CONNECTION_TIMEOUT_MS, 100, 60_000,
      "backup replica connection timeout"
    ),
    requestTimeoutMs: boundedIntegerValue(
      environment[`${prefix}REQUEST_TIMEOUT_MS`], DEFAULT_REQUEST_TIMEOUT_MS, 1_000, 12 * 60 * 60_000,
      "backup replica request timeout"
    ),
    socketTimeoutMs: boundedIntegerValue(
      environment[`${prefix}SOCKET_TIMEOUT_MS`], DEFAULT_SOCKET_TIMEOUT_MS, 1_000, 10 * 60_000,
      "backup replica socket timeout"
    ),
    maxAttempts: boundedIntegerValue(
      environment[`${prefix}MAX_ATTEMPTS`], DEFAULT_MAX_ATTEMPTS, 1, 5,
      "backup replica max attempts"
    ),
    maxSockets: boundedIntegerValue(
      environment[`${prefix}MAX_SOCKETS`], DEFAULT_MAX_SOCKETS, 1, 64,
      "backup replica max sockets"
    ),
    sourceId: safeSourceId(environment[`${prefix}SOURCE_ID`]),
    objectPrefix: safePrefix(environment[`${prefix}PREFIX`]),
    credentials: {
      accessKeyId,
      secretAccessKey,
      ...(configured(environment[`${prefix}SESSION_TOKEN`]) ? { sessionToken: configured(environment[`${prefix}SESSION_TOKEN`]) } : {})
    },
    serverSideEncryption,
    kmsKeyId
  };
}

export async function loadBackupReplicaEnvironment(root, environment = process.env) {
  const path = resolve(root, ".env");
  let contents;
  try {
    const metadata = await stat(path);
    if (!metadata.isFile() || metadata.size > MAX_JSON_BYTES) throw new Error(`backup replica environment file exceeds ${MAX_JSON_BYTES} bytes`);
    contents = await readFile(path, "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") return environment;
    throw error;
  }
  for (const line of contents.split(/\r?\n/u)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/u);
    if (!match || !match[1].startsWith(REPLICA_ENV_PREFIX) || configured(environment[match[1]])) continue;
    const value = match[2].trim().replace(/^(['"])(.*)\1$/u, "$2");
    if (value) environment[match[1]] = value;
  }
  return environment;
}

function safeChildPath(root, child) {
  const path = resolve(root, child);
  if (path !== root && !path.startsWith(`${root}${sep}`)) throw new Error("backup path must stay inside the application root");
  return path;
}

async function readBoundedJson(path) {
  const info = await stat(path);
  if (!info.isFile() || info.size <= 0 || info.size > MAX_JSON_BYTES) throw new Error(`backup JSON must be between 1 and ${MAX_JSON_BYTES} bytes`);
  return JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/u, ""));
}

async function sha256File(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex").toUpperCase();
}

function validSha(value) {
  return typeof value === "string" && /^[a-f0-9]{64}$/iu.test(value) ? value.toUpperCase() : undefined;
}

function latestEvidenceForBackup(records, backupName, backupSha) {
  return records
    .filter(({ evidence }) => basename(String(evidence.backup ?? "")) === backupName)
    .filter(({ evidence }) => validSha(evidence.sha256) === backupSha)
    .filter(({ evidence }) => evidence.encrypted === true)
    .filter(({ evidence }) => evidence.kind === "foundry_postgres_restore_verification"
      && evidence.target === "platform" && evidence.networkMode === "none"
      && evidence.publishedPorts === 0 && evidence.storage === "ephemeral-volume"
      && evidence.reconciliationScope === "all-base-tables"
      && evidence.reconciliationReference === "backup-source-snapshot"
      && evidence.fingerprintAlgorithm === "row-jsonb-md5-sum-xor-v1")
    .filter(({ evidence }) => Array.isArray(evidence.reconciliation)
      && evidence.reconciliation.length > 0
      && evidence.reconciliation.every((item) => item?.matched === true))
    .sort((left, right) => String(right.evidence.verifiedAt ?? "").localeCompare(String(left.evidence.verifiedAt ?? "")))[0];
}

export async function readLatestVerifiedBackupSet(root, policyPath = "config/platform-postgres-backup-policy.json") {
  const resolvedRoot = resolve(root);
  const policy = await readBoundedJson(safeChildPath(resolvedRoot, policyPath));
  if (policy.kind !== "platform_postgres_backup_policy") throw new Error("PostgreSQL backup policy kind is invalid");
  const directory = safeChildPath(resolvedRoot, String(policy.directory ?? ""));
  const entries = await readdir(directory, { withFileTypes: true });
  if (entries.length > MAX_DIRECTORY_ENTRIES) throw new Error(`backup directory exceeds ${MAX_DIRECTORY_ENTRIES} entries`);
  const files = entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
  const backups = await Promise.all(files
    .filter((name) => /^foundry_platform-.*\.dump\.enc$/u.test(name))
    .map(async (name) => ({ name, path: join(directory, name), info: await stat(join(directory, name)) })));
  backups.sort((left, right) => right.info.mtimeMs - left.info.mtimeMs);
  const backup = backups[0];
  if (!backup) throw new Error("no encrypted PostgreSQL backup is available for replication");
  const backupSha256 = await sha256File(backup.path);

  const manifests = [];
  for (const name of files.filter((name) => /^backup-manifest-.*\.json$/u.test(name))) {
    try { manifests.push({ name, path: join(directory, name), manifest: await readBoundedJson(join(directory, name)) }); } catch { /* ignore malformed evidence */ }
  }
  const manifest = manifests.find((item) => item.manifest.filename === backup.name
    && validSha(item.manifest.sha256) === backupSha256 && item.manifest.encrypted === true
    && item.manifest.kind === "platform_postgres_backup_manifest" && item.manifest.target === "platform"
    && item.manifest.protectionGrade === true
    && item.manifest.sourceSnapshot?.protocol === "pg-export-snapshot-v1"
    && item.manifest.sourceSnapshot?.fingerprintAlgorithm === "row-jsonb-md5-sum-xor-v1");
  if (!manifest) throw new Error("latest encrypted backup has no matching manifest and SHA-256");

  const evidenceRecords = [];
  for (const name of files.filter((name) => /^restore-verification-.*\.json$/u.test(name))) {
    try { evidenceRecords.push({ name, path: join(directory, name), evidence: await readBoundedJson(join(directory, name)) }); } catch { /* ignore malformed evidence */ }
  }
  const verification = latestEvidenceForBackup(evidenceRecords, backup.name, backupSha256);
  if (!verification) throw new Error("latest encrypted backup has no matching successful isolated restore verification");
  return {
    directory,
    backup: { path: backup.path, filename: backup.name, bytes: backup.info.size, sha256: backupSha256 },
    manifest: { path: manifest.path, filename: manifest.name },
    verification: {
      path: verification.path,
      filename: verification.name,
      verifiedAt: verification.evidence.verifiedAt,
      applicationTables: verification.evidence.applicationTables,
      reconciliationChecks: verification.evidence.reconciliation.length,
      durationSeconds: verification.evidence.durationSeconds
    }
  };
}

export function createBackupReplicaS3Client(config) {
  const httpAgent = new HttpAgent({ keepAlive: true, maxSockets: config.maxSockets });
  const httpsAgent = new HttpsAgent({ keepAlive: true, maxSockets: config.maxSockets });
  return new S3Client({
    region: config.region,
    credentials: config.credentials,
    ...(config.endpoint ? { endpoint: config.endpoint } : {}),
    forcePathStyle: config.forcePathStyle,
    maxAttempts: config.maxAttempts,
    retryMode: "standard",
    requestHandler: new NodeHttpHandler({
      connectionTimeout: config.connectionTimeoutMs,
      requestTimeout: config.requestTimeoutMs,
      socketTimeout: config.socketTimeoutMs,
      throwOnRequestTimeout: true,
      httpAgent,
      httpsAgent
    })
  });
}

function encryptionArgs(config) {
  if (config.serverSideEncryption === "none") return {};
  return {
    ServerSideEncryption: config.serverSideEncryption,
    ...(config.serverSideEncryption === "aws:kms" ? { SSEKMSKeyId: config.kmsKeyId } : {})
  };
}

function notFound(error) {
  return error?.name === "NotFound" || error?.$metadata?.httpStatusCode === 404;
}

function preconditionFailed(error) {
  return error?.name === "PreconditionFailed" || error?.$metadata?.httpStatusCode === 412;
}

async function existingObject(client, bucket, key) {
  try { return await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key })); }
  catch (error) { if (notFound(error)) return undefined; throw error; }
}

async function hashRemoteObject(client, bucket, key) {
  const response = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  if (!response.Body) throw new Error(`replica object has no body: ${key}`);
  const hash = createHash("sha256");
  let bytes = 0;
  for await (const chunk of response.Body) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    hash.update(buffer);
    bytes += buffer.length;
  }
  return { bytes, sha256: hash.digest("hex").toUpperCase() };
}

export async function readVerifiedBackupReplicaReceipt(client, config, reference, options = {}) {
  const maximumBytes = Math.max(1024, Math.min(Number(options.maximumBytes ?? MAX_JSON_BYTES), MAX_JSON_BYTES));
  const expectedSha256 = validSha(reference?.sha256);
  const key = configured(reference?.key);
  if (!key || !expectedSha256) throw new Error("backup replica receipt key and SHA-256 are required");
  const response = await client.send(new GetObjectCommand({ Bucket: config.bucket, Key: key }));
  if (!response.Body) throw new Error("backup replica receipt has no body");
  const chunks = [];
  const hash = createHash("sha256");
  let bytes = 0;
  for await (const chunk of response.Body) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    bytes += buffer.length;
    if (bytes > maximumBytes) throw new Error(`backup replica receipt exceeds ${maximumBytes} bytes`);
    hash.update(buffer);
    chunks.push(buffer);
  }
  const sha256 = hash.digest("hex").toUpperCase();
  if (sha256 !== expectedSha256) throw new Error("backup replica receipt SHA-256 does not match local evidence");
  const metadataSha256 = validSha(response.Metadata?.sha256);
  if (metadataSha256 && metadataSha256 !== expectedSha256) throw new Error("backup replica receipt metadata SHA-256 is inconsistent");
  const receipt = JSON.parse(Buffer.concat(chunks, bytes).toString("utf8").replace(/^\uFEFF/u, ""));
  if (receipt.kind !== "platform_postgres_backup_replica_receipt" || receipt.version !== 1) {
    throw new Error("backup replica receipt contract is invalid");
  }
  if (receipt.backend !== "s3" || receipt.bucket !== config.bucket || receipt.sourceId !== config.sourceId) {
    throw new Error("backup replica receipt storage identity does not match configuration");
  }
  return { key, bytes, sha256, receipt };
}

async function verifyRemoteObject(client, bucket, key, expected) {
  const remote = await hashRemoteObject(client, bucket, key);
  if (remote.bytes !== expected.bytes || remote.sha256 !== expected.sha256) {
    throw new Error(`replica object verification failed for ${key}`);
  }
  return remote;
}

async function readFilePart(handle, position, maximumBytes) {
  const buffer = Buffer.allocUnsafe(maximumBytes);
  let offset = 0;
  while (offset < buffer.length) {
    const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, position + offset);
    if (!bytesRead) break;
    offset += bytesRead;
  }
  return buffer.subarray(0, offset);
}

async function multipartUploadFile(client, config, key, file, options) {
  const create = await client.send(new CreateMultipartUploadCommand({
    Bucket: config.bucket,
    Key: key,
    ChecksumAlgorithm: "SHA256",
    Metadata: { sha256: file.sha256.toLowerCase(), source: config.sourceId },
    ...encryptionArgs(config)
  }));
  if (!create.UploadId) throw new Error("S3 multipart upload did not return an upload id");
  const parts = [];
  const handle = await open(file.path, "r");
  try {
    let position = 0;
    let partNumber = 1;
    while (position < file.bytes) {
      const body = await readFilePart(handle, position, Math.min(options.partBytes, file.bytes - position));
      if (!body.length) throw new Error("backup file ended before its declared size");
      const checksum = createHash("sha256").update(body).digest("base64");
      const uploaded = await client.send(new UploadPartCommand({
        Bucket: config.bucket,
        Key: key,
        UploadId: create.UploadId,
        PartNumber: partNumber,
        Body: body,
        ContentLength: body.length,
        ChecksumSHA256: checksum
      }));
      if (!uploaded.ETag) throw new Error(`S3 multipart upload part ${partNumber} has no ETag`);
      parts.push({ ETag: uploaded.ETag, PartNumber: partNumber, ChecksumSHA256: uploaded.ChecksumSHA256 ?? checksum });
      position += body.length;
      partNumber += 1;
      if (partNumber > 10_000) throw new Error("backup replica exceeds the S3 multipart 10,000 part limit");
    }
    await client.send(new CompleteMultipartUploadCommand({
      Bucket: config.bucket,
      Key: key,
      UploadId: create.UploadId,
      MultipartUpload: { Parts: parts },
      IfNoneMatch: "*"
    }));
    return { multipart: true, parts: parts.length };
  } catch (error) {
    await client.send(new AbortMultipartUploadCommand({ Bucket: config.bucket, Key: key, UploadId: create.UploadId })).catch(() => undefined);
    throw error;
  } finally {
    await handle.close();
  }
}

export async function uploadImmutableBackupReplicaFile(client, config, key, file, options = {}) {
  const multipartThresholdBytes = Math.max(MIN_MULTIPART_BYTES, Number(options.multipartThresholdBytes ?? DEFAULT_MULTIPART_THRESHOLD));
  const partBytes = Math.max(MIN_MULTIPART_BYTES, Number(options.partBytes ?? DEFAULT_PART_BYTES));
  const existing = await existingObject(client, config.bucket, key);
  if (existing) {
    const expectedMetadataSha = String(existing.Metadata?.sha256 ?? "").toUpperCase();
    if (Number(existing.ContentLength) !== file.bytes || expectedMetadataSha !== file.sha256) {
      throw new Error(`refusing to overwrite conflicting backup replica object ${key}`);
    }
    await verifyRemoteObject(client, config.bucket, key, file);
    return { key, bytes: file.bytes, sha256: file.sha256, reused: true, multipart: String(existing.ETag ?? "").includes("-") };
  }
  let upload;
  try {
    upload = file.bytes >= multipartThresholdBytes
      ? await multipartUploadFile(client, config, key, file, { partBytes })
      : await client.send(new PutObjectCommand({
        Bucket: config.bucket,
        Key: key,
        Body: createReadStream(file.path),
        ContentLength: file.bytes,
        ChecksumSHA256: Buffer.from(file.sha256, "hex").toString("base64"),
        IfNoneMatch: "*",
        Metadata: { sha256: file.sha256.toLowerCase(), source: config.sourceId },
        ...encryptionArgs(config)
      })).then(() => ({ multipart: false, parts: 1 }));
  } catch (error) {
    if (!preconditionFailed(error)) throw error;
    const raced = await existingObject(client, config.bucket, key);
    if (!raced || Number(raced.ContentLength) !== file.bytes || String(raced.Metadata?.sha256 ?? "").toUpperCase() !== file.sha256) throw error;
    upload = { multipart: String(raced.ETag ?? "").includes("-"), parts: undefined, raced: true };
  }
  await verifyRemoteObject(client, config.bucket, key, file);
  return { key, bytes: file.bytes, sha256: file.sha256, reused: false, ...upload };
}

async function temporaryReceiptFile(root, receipt) {
  const path = join(root, "artifacts", "db-backup-scheduler", `replica-receipt-${process.pid}-${Date.now()}.json`);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(receipt, null, 2), "utf8");
  const info = await stat(path);
  return { path, bytes: info.size, sha256: await sha256File(path) };
}

export async function replicateVerifiedBackupSet(root, config, options = {}, dependencies = {}) {
  const backupSet = await (dependencies.readBackupSet ?? readLatestVerifiedBackupSet)(root, options.policyPath);
  const client = dependencies.client ?? createBackupReplicaS3Client(config);
  const destroyClient = !dependencies.client;
  const setPrefix = `${config.objectPrefix}/${config.sourceId}/${backupSet.backup.filename}`;
  const sourceFiles = [
    { id: "backup", key: `${setPrefix}/backup.dump.enc`, ...backupSet.backup },
    { id: "manifest", key: `${setPrefix}/backup-manifest.json`, path: backupSet.manifest.path },
    { id: "restore-verification", key: `${setPrefix}/restore-verification.json`, path: backupSet.verification.path }
  ];
  for (const file of sourceFiles.slice(1)) {
    const info = await stat(file.path);
    file.bytes = info.size;
    file.sha256 = await sha256File(file.path);
  }
  const uploaded = [];
  let receiptFile;
  try {
    for (const file of sourceFiles) {
      uploaded.push({ id: file.id, ...await uploadImmutableBackupReplicaFile(client, config, file.key, file, options) });
    }
    const completedAt = dependencies.now?.() ?? new Date().toISOString();
    const receipt = {
      kind: "platform_postgres_backup_replica_receipt",
      version: 1,
      backend: "s3",
      bucket: config.bucket,
      sourceId: config.sourceId,
      backupFilename: backupSet.backup.filename,
      backupSha256: backupSet.backup.sha256,
      restoreVerifiedAt: backupSet.verification.verifiedAt,
      applicationTables: backupSet.verification.applicationTables,
      reconciliationChecks: backupSet.verification.reconciliationChecks,
      objects: uploaded.map(({ id, key, bytes, sha256 }) => ({ id, key, bytes, sha256 }))
    };
    receiptFile = await temporaryReceiptFile(resolve(root), receipt);
    const receiptKey = `${setPrefix}/replica-receipt.json`;
    const receiptUpload = await uploadImmutableBackupReplicaFile(client, config, receiptKey, receiptFile, options);
    return {
      status: "ok",
      completedAt,
      evidenceDirectory: backupSet.directory,
      receipt: { ...receipt, key: receiptKey, sha256: receiptFile.sha256 },
      uploaded: [...uploaded, { id: "receipt", ...receiptUpload }]
    };
  } finally {
    if (receiptFile?.path) {
      await rm(receiptFile.path, { force: true });
    }
    if (destroyClient) client.destroy();
  }
}

export async function writeBackupReplicaEvidence(report) {
  if (report?.status !== "ok" || !report.evidenceDirectory || !report.completedAt) throw new Error("successful backup replica report is required");
  const timestamp = report.completedAt.replace(/[-:.TZ]/gu, "");
  const path = join(report.evidenceDirectory, `replica-receipt-${timestamp}.json`);
  const temporary = `${path}.partial-${process.pid}-${Date.now()}`;
  const evidence = {
    kind: "platform_postgres_backup_replica_evidence",
    version: 1,
    completedAt: report.completedAt,
    receipt: report.receipt,
    uploaded: report.uploaded
  };
  await writeFile(temporary, JSON.stringify(evidence, null, 2), { encoding: "utf8", flag: "wx" });
  try {
    const handle = await open(temporary, "r+");
    try { await handle.sync(); } finally { await handle.close(); }
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
  return path;
}

export const backupReplicaLimits = {
  maxJsonBytes: MAX_JSON_BYTES,
  maxDirectoryEntries: MAX_DIRECTORY_ENTRIES,
  minimumMultipartBytes: MIN_MULTIPART_BYTES,
  defaultMultipartThresholdBytes: DEFAULT_MULTIPART_THRESHOLD,
  defaultPartBytes: DEFAULT_PART_BYTES
};
