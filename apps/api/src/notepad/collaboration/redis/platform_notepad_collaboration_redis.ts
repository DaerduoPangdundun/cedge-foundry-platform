import { hostname } from "node:os";
import { randomUUID } from "node:crypto";
import {
  Redis,
  type Configuration as HocuspocusRedisConfiguration
} from "@hocuspocus/extension-redis";

export interface PlatformNotepadCollaborationRedisOptions {
  url: string;
  identifier?: string;
  prefix?: string;
}

export function createPlatformNotepadCollaborationRedis(
  options: PlatformNotepadCollaborationRedisOptions
): Redis {
  return new Redis(platformNotepadCollaborationRedisConfiguration(options));
}

export function platformNotepadCollaborationRedisConfiguration(
  options: PlatformNotepadCollaborationRedisOptions
): Partial<HocuspocusRedisConfiguration> {
  const parsed = new URL(options.url);
  if (parsed.protocol !== "redis:" && parsed.protocol !== "rediss:") {
    throw new Error("Notepad collaboration Redis URL must use redis:// or rediss://");
  }
  if (!parsed.hostname) {
    throw new Error("Notepad collaboration Redis URL must include a hostname");
  }
  const database = redisDatabase(parsed.pathname);
  const redisOptions: Record<string, unknown> = {
    ...(parsed.username ? { username: decodeURIComponent(parsed.username) } : {}),
    ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
    ...(database !== undefined ? { db: database } : {}),
    ...(parsed.protocol === "rediss:" ? { tls: { servername: parsed.hostname } } : {})
  };
  return {
    host: parsed.hostname,
    port: redisPort(parsed.port),
    identifier: options.identifier?.trim() || defaultInstanceIdentifier(),
    prefix: options.prefix?.trim() || "foundry:notepad:collaboration",
    options: redisOptions as HocuspocusRedisConfiguration["options"]
  };
}

function redisPort(value: string): number {
  if (!value) return 6379;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error("Notepad collaboration Redis URL has an invalid port");
  }
  return parsed;
}

function redisDatabase(pathname: string): number | undefined {
  const value = pathname.replace(/^\/+|\/+$/gu, "");
  if (!value) return undefined;
  if (!/^\d+$/u.test(value)) {
    throw new Error("Notepad collaboration Redis URL database must be a non-negative integer");
  }
  return Number(value);
}

function defaultInstanceIdentifier(): string {
  return `${hostname()}-${process.pid}-${randomUUID()}`;
}
