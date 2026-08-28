#!/usr/bin/env node

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import process from "node:process";
import { PostgresPlatformPersistenceService } from "../../../apps/api/src/core/persistence/postgres/platform_persistence_postgres.js";
import { createPlatformSecretStore } from "../../../apps/api/src/platform/secrets/platform_secret_store.js";

const MAX_INPUT_BYTES = 1024 * 1024;
const EXPECTED_PURPOSE = "data_connection_credential";
const projectId = requiredArgument("--project-id");
const expectedRefPrefix = `data-connection:project:${projectId}:source:`;

await loadDotEnv(resolve(process.cwd(), ".env"));
const connectionString = process.env.FOUNDRY_DATABASE_URL ?? process.env.DATABASE_URL;
if (!connectionString) throw new Error("FOUNDRY_DATABASE_URL or DATABASE_URL is required.");

const input = await readBoundedStdin(MAX_INPUT_BYTES);
const records = parseRecords(input);
const persistence = new PostgresPlatformPersistenceService(process.cwd(), connectionString);

try {
  await persistence.ready();
  const store = createPlatformSecretStore(
    process.cwd(),
    { namespace: process.env.PLATFORM_PRESET_ID ?? "foundry-platform" },
    persistence
  );
  const imported: Array<{ ref: string; fingerprint: string; fields: string[] }> = [];
  for (const record of records) {
    if (!record.ref.startsWith(expectedRefPrefix) || !record.ref.endsWith(":credential")) {
      throw new Error(`Credential ref is outside project ${projectId}.`);
    }
    if (record.purpose !== EXPECTED_PURPOSE) {
      throw new Error(`Credential ${record.ref} has unexpected purpose ${record.purpose}.`);
    }
    const parsedValue = parseCredentialValue(record.value, record.ref);
    await store.putSecret({
      ref: record.ref,
      scope: "platform",
      purpose: EXPECTED_PURPOSE,
      value: record.value,
      label: record.label,
      actor: { username: "user_admin", displayName: "Platform Admin" }
    });
    const verified = await store.getSecret(record.ref);
    if (verified !== record.value) throw new Error(`Credential verification failed for ${record.ref}.`);
    imported.push({
      ref: record.ref,
      fingerprint: createHash("sha256").update(record.value).digest("hex"),
      fields: Object.keys(parsedValue).sort()
    });
  }
  process.stdout.write(`${JSON.stringify({
    ok: true,
    kind: "singapore_oceansx_credential_import",
    projectId,
    imported: imported.length,
    credentials: imported
  }, null, 2)}\n`);
} finally {
  await persistence.close?.();
}

interface CredentialRecord {
  ref: string;
  purpose: string;
  label: string;
  value: string;
}

function parseRecords(input: string): CredentialRecord[] {
  const parsed = JSON.parse(input) as unknown;
  if (!Array.isArray(parsed) || parsed.length < 1 || parsed.length > 100) {
    throw new Error("Credential input must be a JSON array containing 1-100 records.");
  }
  const records = parsed.map((value, index) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error(`Credential record ${index} must be an object.`);
    }
    const item = value as Record<string, unknown>;
    return {
      ref: requiredText(item.ref, `records[${index}].ref`),
      purpose: requiredText(item.purpose, `records[${index}].purpose`),
      label: requiredText(item.label, `records[${index}].label`),
      value: requiredText(item.value, `records[${index}].value`)
    };
  });
  if (new Set(records.map((record) => record.ref)).size !== records.length) {
    throw new Error("Credential input contains duplicate refs.");
  }
  return records;
}

function parseCredentialValue(value: string, ref: string): Record<string, unknown> {
  const parsed = JSON.parse(value) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Credential ${ref} must contain a JSON object.`);
  }
  const fields = Object.keys(parsed);
  if (!fields.length || fields.some((field) => !["apiKey", "consumerKey", "consumerSecret"].includes(field))) {
    throw new Error(`Credential ${ref} contains unsupported fields.`);
  }
  return parsed as Record<string, unknown>;
}

async function readBoundedStdin(maxBytes: number): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of process.stdin) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buffer.length;
    if (total > maxBytes) throw new Error(`Credential input exceeds ${maxBytes} bytes.`);
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function loadDotEnv(path: string): Promise<void> {
  let source = "";
  try {
    source = await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  for (const line of source.split(/\r?\n/u)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/u.exec(line);
    if (!match || process.env[match[1]!] !== undefined) continue;
    let value = match[2] ?? "";
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[match[1]!] = value;
  }
}

function requiredArgument(flag: string): string {
  const index = process.argv.indexOf(flag);
  const value = index >= 0 ? process.argv[index + 1]?.trim() : "";
  if (!value) throw new Error(`${flag} is required.`);
  return value;
}

function requiredText(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${label} is required.`);
  return value.trim();
}
