import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync
} from "node:crypto";
import {
  appendFile,
  open,
  rename,
  rm,
  stat
} from "node:fs/promises";
import { createReadStream, createWriteStream } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { pipeline } from "node:stream/promises";

const MAGIC = Buffer.from("FPBKP01\n", "ascii");
const PREFIX_BYTES = MAGIC.length + 4;
const AUTH_TAG_BYTES = 16;
const MAX_HEADER_BYTES = 16 * 1024;
const SCRYPT = Object.freeze({ N: 32_768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });

function encryptionSecret(environment = process.env) {
  const secret = String(environment.PLATFORM_BACKUP_ENCRYPTION_KEY ?? "");
  if (Buffer.byteLength(secret, "utf8") < 32) {
    throw new Error("PLATFORM_BACKUP_ENCRYPTION_KEY must contain at least 32 bytes");
  }
  return secret;
}

function derivedKey(secret, salt) {
  return scryptSync(secret, salt, 32, SCRYPT);
}

async function refuseExistingOutput(outputPath) {
  try {
    await stat(outputPath);
    throw new Error(`refusing to overwrite existing backup output: ${outputPath}`);
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
}

function temporaryOutputPath(outputPath) {
  return resolve(dirname(outputPath), `.${basename(outputPath)}.${process.pid}.${randomBytes(8).toString("hex")}.tmp`);
}

export async function encryptPlatformBackupStream(inputStream, output, originalFilename, environment = process.env) {
  const outputPath = resolve(output);
  await refuseExistingOutput(outputPath);
  const secret = encryptionSecret(environment);
  const salt = randomBytes(32);
  const iv = randomBytes(12);
  const header = Buffer.from(JSON.stringify({
    kind: "foundry_platform_encrypted_backup",
    version: 1,
    cipher: "aes-256-gcm",
    kdf: "scrypt",
    kdfParameters: { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p },
    salt: salt.toString("base64url"),
    iv: iv.toString("base64url"),
    originalFilename: basename(String(originalFilename || "stream.backup")),
    createdAt: new Date().toISOString()
  }), "utf8");
  if (header.length > MAX_HEADER_BYTES) throw new Error("encrypted backup header is too large");
  const prefix = Buffer.alloc(PREFIX_BYTES);
  MAGIC.copy(prefix, 0);
  prefix.writeUInt32BE(header.length, MAGIC.length);
  const tempPath = temporaryOutputPath(outputPath);
  try {
    const handle = await open(tempPath, "wx", 0o600);
    await handle.write(Buffer.concat([prefix, header]));
    await handle.close();
    const cipher = createCipheriv("aes-256-gcm", derivedKey(secret, salt), iv);
    cipher.setAAD(header);
    await pipeline(inputStream, cipher, createWriteStream(tempPath, { flags: "a", mode: 0o600 }));
    await appendFile(tempPath, cipher.getAuthTag());
    await rename(tempPath, outputPath);
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => undefined);
    throw error;
  }
  return { outputPath, format: "foundry-platform-backup-v1", cipher: "aes-256-gcm", kdf: "scrypt" };
}

export async function encryptPlatformBackup(input, output, environment = process.env) {
  const inputPath = resolve(input);
  const outputPath = resolve(output);
  if (inputPath === outputPath) throw new Error("backup encryption input and output must differ");
  return await encryptPlatformBackupStream(createReadStream(inputPath), outputPath, basename(inputPath), environment);
}

async function encryptedBackupEnvelope(inputPath) {
  const info = await stat(inputPath);
  if (info.size < PREFIX_BYTES + AUTH_TAG_BYTES + 1) throw new Error("encrypted backup is truncated");
  const handle = await open(inputPath, "r");
  try {
    const prefix = Buffer.alloc(PREFIX_BYTES);
    await handle.read(prefix, 0, prefix.length, 0);
    if (!prefix.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("encrypted backup magic is invalid");
    const headerLength = prefix.readUInt32BE(MAGIC.length);
    if (headerLength < 2 || headerLength > MAX_HEADER_BYTES) throw new Error("encrypted backup header length is invalid");
    if (info.size <= PREFIX_BYTES + headerLength + AUTH_TAG_BYTES) throw new Error("encrypted backup ciphertext is missing");
    const header = Buffer.alloc(headerLength);
    await handle.read(header, 0, header.length, PREFIX_BYTES);
    const metadata = JSON.parse(header.toString("utf8"));
    if (
      metadata?.kind !== "foundry_platform_encrypted_backup"
      || metadata?.version !== 1
      || metadata?.cipher !== "aes-256-gcm"
      || metadata?.kdf !== "scrypt"
      || metadata?.kdfParameters?.N !== SCRYPT.N
      || metadata?.kdfParameters?.r !== SCRYPT.r
      || metadata?.kdfParameters?.p !== SCRYPT.p
    ) throw new Error("encrypted backup header is unsupported");
    const salt = Buffer.from(String(metadata.salt ?? ""), "base64url");
    const iv = Buffer.from(String(metadata.iv ?? ""), "base64url");
    if (salt.length !== 32 || iv.length !== 12) throw new Error("encrypted backup salt or IV is invalid");
    const authTag = Buffer.alloc(AUTH_TAG_BYTES);
    await handle.read(authTag, 0, authTag.length, info.size - AUTH_TAG_BYTES);
    return {
      header,
      salt,
      iv,
      authTag,
      ciphertextStart: PREFIX_BYTES + headerLength,
      ciphertextEnd: info.size - AUTH_TAG_BYTES - 1
    };
  } finally {
    await handle.close();
  }
}

export async function decryptPlatformBackup(input, output, environment = process.env) {
  const inputPath = resolve(input);
  const outputPath = resolve(output);
  if (inputPath === outputPath) throw new Error("backup decryption input and output must differ");
  await refuseExistingOutput(outputPath);
  const secret = encryptionSecret(environment);
  const envelope = await encryptedBackupEnvelope(inputPath);
  const tempPath = temporaryOutputPath(outputPath);
  try {
    await decryptPlatformBackupToWritable(
      inputPath,
      createWriteStream(tempPath, { flags: "wx", mode: 0o600 }),
      environment,
      envelope
    );
    await rename(tempPath, outputPath);
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => undefined);
    throw new Error("encrypted backup authentication or decryption failed", { cause: error });
  }
  return { outputPath };
}

export async function decryptPlatformBackupToWritable(
  input,
  outputStream,
  environment = process.env,
  knownEnvelope = undefined
) {
  const inputPath = resolve(input);
  const secret = encryptionSecret(environment);
  const envelope = knownEnvelope ?? await encryptedBackupEnvelope(inputPath);
  const decipher = createDecipheriv("aes-256-gcm", derivedKey(secret, envelope.salt), envelope.iv);
  decipher.setAAD(envelope.header);
  decipher.setAuthTag(envelope.authTag);
  try {
    await pipeline(
      createReadStream(inputPath, { start: envelope.ciphertextStart, end: envelope.ciphertextEnd }),
      decipher,
      outputStream
    );
  } catch (error) {
    throw new Error("encrypted backup authentication or decryption failed", { cause: error });
  }
  return { inputPath };
}

function cliArguments(argv) {
  const [operation, ...rest] = argv;
  const values = new Map();
  for (let index = 0; index < rest.length; index += 2) {
    const name = rest[index];
    const value = rest[index + 1];
    if (!name?.startsWith("--") || !value) throw new Error("usage: platform_backup_crypto.mjs <encrypt|decrypt> --input <path> --output <path>");
    values.set(name.slice(2), value);
  }
  if (!values.get("input") || !values.get("output") || !["encrypt", "decrypt"].includes(operation)) {
    throw new Error("usage: platform_backup_crypto.mjs <encrypt|decrypt> --input <path> --output <path>");
  }
  return { operation, input: values.get("input"), output: values.get("output") };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const args = cliArguments(process.argv.slice(2));
  const result = args.operation === "encrypt"
    ? await encryptPlatformBackup(args.input, args.output)
    : await decryptPlatformBackup(args.input, args.output);
  process.stdout.write(`${JSON.stringify({ ok: true, operation: args.operation, ...result })}\n`);
}
