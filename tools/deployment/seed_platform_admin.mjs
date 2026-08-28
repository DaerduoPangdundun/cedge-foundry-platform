#!/usr/bin/env node
import { randomBytes, scrypt as scryptCallback } from "node:crypto";
import process from "node:process";
import pg from "pg";
import { seedPlatformAdminRecord } from "./platform_admin_seed_service.mjs";

const { Pool } = pg;

const PASSWORD_ALGORITHM = "scrypt_sha256_v1";
const PASSWORD_MIN_LENGTH = 6;
const DEFAULT_ORGANIZATION_ID = "platform";
const DEFAULT_SPACE_ID = "platform-default";
const DEFAULT_REALM_ID = "internal";

const args = parseArgs(process.argv.slice(2));
const databaseUrl = args.databaseUrl || process.env.FOUNDRY_DATABASE_URL || process.env.DATABASE_URL;
if (!databaseUrl) {
  fail("FOUNDRY_DATABASE_URL or DATABASE_URL is required");
}

const username = normalizedText(args.username || process.env.PLATFORM_AUTH_ADMIN_USERNAME || process.env.PLATFORM_AUTH_DEV_ADMIN_USERNAME || "admin");
const password = args.password || process.env.PLATFORM_AUTH_ADMIN_PASSWORD || process.env.PLATFORM_AUTH_DEV_ADMIN_PASSWORD;
const email = optionalText(args.email || process.env.PLATFORM_AUTH_ADMIN_EMAIL || process.env.PLATFORM_AUTH_DEV_ADMIN_EMAIL);
const displayName = normalizedText(args.displayName || process.env.PLATFORM_AUTH_ADMIN_DISPLAY_NAME || process.env.PLATFORM_AUTH_DEV_ADMIN_DISPLAY_NAME || "Platform Admin");
const organizationId = normalizedText(args.organizationId || process.env.PLATFORM_AUTH_ADMIN_ORGANIZATION_ID || DEFAULT_ORGANIZATION_ID);
const spaceId = normalizedText(args.spaceId || process.env.PLATFORM_AUTH_ADMIN_SPACE_ID || DEFAULT_SPACE_ID);

if (!username) fail("admin username is required");
if (!password) fail("admin password is required; set PLATFORM_AUTH_ADMIN_PASSWORD or pass --password");
if (password.length < PASSWORD_MIN_LENGTH) fail(`admin password must be at least ${PASSWORD_MIN_LENGTH} characters`);

const userId = `user_${normalizeId(username).replace(/[^a-z0-9_-]/g, "_") || "admin"}`;
const now = new Date().toISOString();
const passwordHash = await hashPassword(password);
const pool = new Pool({ connectionString: databaseUrl, max: 1 });

try {
  const client = await pool.connect();
  try {
    const result = await seedPlatformAdminRecord(client, {
      displayName,
      email,
      emailNormalized: email ? normalizeId(email) : null,
      now,
      organizationId,
      passwordAlgorithm: PASSWORD_ALGORITHM,
      passwordHash,
      realmId: DEFAULT_REALM_ID,
      spaceId,
      userId,
      username,
      usernameNormalized: normalizeId(username)
    });
    console.log(
      `${result.created ? "Seeded" : "Reset"} platform admin account: ${username} `
      + `(${organizationId}/${spaceId}; revoked sessions: ${result.revokedSessions})`
    );
  } finally {
    client.release();
  }
} finally {
  await pool.end();
}

function parseArgs(values) {
  const parsed = {};
  for (let index = 0; index < values.length; index += 1) {
    const arg = values[index];
    if (!arg.startsWith("--")) continue;
    const eq = arg.indexOf("=");
    if (eq >= 0) {
      parsed[arg.slice(2, eq)] = arg.slice(eq + 1);
      continue;
    }
    const key = arg.slice(2);
    const next = values[index + 1];
    if (next && !next.startsWith("--")) {
      parsed[key] = next;
      index += 1;
    } else {
      parsed[key] = "true";
    }
  }
  return parsed;
}

function normalizedText(value) {
  return typeof value === "string" ? value.trim() : "";
}

function optionalText(value) {
  const text = normalizedText(value);
  return text || null;
}

function normalizeId(value) {
  return normalizedText(value).toLowerCase();
}

function scrypt(password, salt) {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, 64, { N: 16384, r: 8, p: 1, maxmem: 32 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

async function hashPassword(password) {
  const salt = randomBytes(16).toString("base64url");
  const hash = (await scrypt(password, salt)).toString("base64url");
  return `${PASSWORD_ALGORITHM}$${salt}$${hash}`;
}

function fail(message) {
  console.error(message);
  process.exit(1);
}
