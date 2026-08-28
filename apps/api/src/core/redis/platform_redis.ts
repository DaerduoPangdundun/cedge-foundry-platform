import { randomUUID } from "node:crypto";
import { createClient } from "redis";
import { envValue } from "../runtime/runtime_env.js";

type RedisClient = ReturnType<typeof createClient>;

export interface PlatformRedisStatus {
  configured: boolean;
  database?: string;
  error?: string;
  ok: boolean;
  url?: string;
}

export interface PlatformRedisService {
  close(): Promise<void>;
  delete(key: string): Promise<number>;
  getJson<T>(key: string): Promise<T | null>;
  increment(key: string, ttlSeconds: number): Promise<{ count: number; ttlSeconds: number }>;
  ping(): Promise<boolean>;
  publishJson(channel: string, value: unknown): Promise<number>;
  setJson(key: string, value: unknown, options?: { ttlSeconds?: number }): Promise<void>;
  status(): Promise<PlatformRedisStatus>;
  subscribeJson<T>(channel: string, handler: (message: T) => Promise<void> | void): Promise<PlatformRedisSubscription>;
  withLock<T>(key: string, ttlMs: number, task: () => Promise<T>): Promise<T>;
}

export interface PlatformRedisSubscription {
  unsubscribe(): Promise<void>;
}

export interface PlatformRedisServiceOptions {
  namespace?: string;
  url?: string;
}

const DEFAULT_LOCK_TTL_MS = 30_000;
const PLATFORM_REDIS_INCREMENT_WITH_TTL_SCRIPT = `
local count = redis.call("INCR", KEYS[1])
local ttl = redis.call("TTL", KEYS[1])
if ttl < 0 then
  redis.call("EXPIRE", KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return { count, ttl }
`.trim();

function parseRedisDatabase(url: string): string | undefined {
  try {
    const parsed = new URL(url);
    const database = parsed.pathname.replace(/^\//, "");
    return database || "0";
  } catch {
    return undefined;
  }
}

function publicRedisUrl(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.password = parsed.password ? "****" : "";
    return parsed.toString();
  } catch {
    return "configured";
  }
}

function normalizeKeyPart(value: string): string {
  return value.trim().replace(/[^A-Za-z0-9_.:-]+/g, "_").replace(/^_+|_+$/g, "") || "default";
}

export function platformRedisUrl(): string | undefined {
  return envValue("PLATFORM_REDIS_URL", "FOUNDRY_REDIS_URL");
}

export function createPlatformRedisService(options: PlatformRedisServiceOptions = {}): PlatformRedisService {
  return new PlatformRedisServiceImpl(options.url ?? platformRedisUrl(), options.namespace);
}

class PlatformRedisServiceImpl implements PlatformRedisService {
  private client: RedisClient | null = null;
  private connectionInFlight: Promise<RedisClient> | null = null;
  private readonly subscriberClients = new Set<RedisClient>();
  private readonly keyPrefix: string;

  constructor(
    private readonly url: string | undefined,
    namespace = "platform"
  ) {
    this.keyPrefix = `foundry:${normalizeKeyPart(namespace)}`;
  }

  async close(): Promise<void> {
    const subscriberClients = [...this.subscriberClients];
    this.subscriberClients.clear();
    await Promise.all(subscriberClients.map((client) =>
      client.isOpen ? client.quit().catch(() => undefined) : Promise.resolve()
    ));
    if (this.connectionInFlight) {
      await this.connectionInFlight.catch(() => undefined);
    }
    if (!this.client) return;
    const client = this.client;
    this.client = null;
    if (client.isOpen) {
      await client.quit().catch(() => undefined);
    }
  }

  async delete(key: string): Promise<number> {
    const client = await this.connectedClient();
    return client.del(this.key(key));
  }

  async getJson<T>(key: string): Promise<T | null> {
    const client = await this.connectedClient();
    const value = await client.get(this.key(key));
    if (!value) return null;
    return JSON.parse(value) as T;
  }

  async increment(key: string, ttlSeconds: number): Promise<{ count: number; ttlSeconds: number }> {
    const client = await this.connectedClient();
    const scopedKey = this.key(key);
    const boundedTtlSeconds = Math.max(1, Math.floor(ttlSeconds));
    const result = await client.eval(PLATFORM_REDIS_INCREMENT_WITH_TTL_SCRIPT, {
      keys: [scopedKey],
      arguments: [String(boundedTtlSeconds)]
    });
    if (!Array.isArray(result) || result.length !== 2) {
      throw new Error("Redis increment script returned an invalid result");
    }
    const count = Number(result[0]);
    const ttl = Number(result[1]);
    if (!Number.isFinite(count) || !Number.isFinite(ttl)) {
      throw new Error("Redis increment script returned non-numeric counters");
    }
    return {
      count,
      ttlSeconds: ttl
    };
  }

  async ping(): Promise<boolean> {
    try {
      const client = await this.connectedClient();
      return await client.ping() === "PONG";
    } catch {
      return false;
    }
  }

  async publishJson(channel: string, value: unknown): Promise<number> {
    const client = await this.connectedClient();
    return client.publish(this.channel(channel), JSON.stringify(value));
  }

  async setJson(key: string, value: unknown, options: { ttlSeconds?: number } = {}): Promise<void> {
    const client = await this.connectedClient();
    const encoded = JSON.stringify(value);
    if (options.ttlSeconds && options.ttlSeconds > 0) {
      await client.set(this.key(key), encoded, { EX: options.ttlSeconds });
      return;
    }
    await client.set(this.key(key), encoded);
  }

  async status(): Promise<PlatformRedisStatus> {
    if (!this.url) {
      return {
        configured: false,
        ok: false
      };
    }
    try {
      const ok = await this.ping();
      return {
        configured: true,
        database: parseRedisDatabase(this.url),
        ok,
        url: publicRedisUrl(this.url)
      };
    } catch (error) {
      return {
        configured: true,
        database: parseRedisDatabase(this.url),
        error: error instanceof Error ? error.message : String(error),
        ok: false,
        url: publicRedisUrl(this.url)
      };
    }
  }

  async subscribeJson<T>(channel: string, handler: (message: T) => Promise<void> | void): Promise<PlatformRedisSubscription> {
    if (!this.url) {
      throw new Error("PLATFORM_REDIS_URL is not configured.");
    }
    const scopedChannel = this.channel(channel);
    // Subscribers are long-lived: keep retrying with capped backoff so a Redis
    // restart or network blip never permanently silences an active subscription.
    // node-redis re-establishes existing subscriptions automatically on reconnect.
    const client = createClient({
      url: this.url,
      socket: {
        reconnectStrategy: (retries) => Math.min(2 ** Math.min(retries, 16) * 100, 15_000)
      }
    });
    client.on("error", (error) => {
      console.error(`Redis subscriber error on channel ${scopedChannel}: ${error instanceof Error ? error.message : String(error)}`);
    });
    client.on("reconnecting", () => {
      console.warn(`Redis subscriber reconnecting on channel ${scopedChannel}`);
    });
    await client.connect();
    await client.subscribe(scopedChannel, (message) => {
      try {
        const parsed = JSON.parse(message) as T;
        Promise.resolve(handler(parsed)).catch((error) => {
          console.error(`Redis subscription handler failed for channel ${channel}: ${error instanceof Error ? error.message : String(error)}`);
        });
      } catch {
        // Ignore malformed pub/sub messages; callers still rely on persisted state.
      }
    });
    this.subscriberClients.add(client);
    return {
      unsubscribe: async () => {
        this.subscriberClients.delete(client);
        await client.unsubscribe(scopedChannel).catch(() => undefined);
        if (client.isOpen) {
          await client.quit().catch(() => undefined);
        }
      }
    };
  }

  async withLock<T>(key: string, ttlMs: number, task: () => Promise<T>): Promise<T> {
    const client = await this.connectedClient();
    const lockKey = this.key(`lock:${key}`);
    const token = randomUUID();
    const effectiveTtl = Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : DEFAULT_LOCK_TTL_MS;
    const acquired = await client.sendCommand(["SET", lockKey, token, "NX", "PX", String(effectiveTtl)]);
    if (String(acquired) !== "OK") {
      throw new Error(`Redis lock is already held: ${key}`);
    }
    try {
      return await task();
    } finally {
      await client.sendCommand([
        "EVAL",
        "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end",
        "1",
        lockKey,
        token
      ]).catch(() => undefined);
    }
  }

  private async connectedClient(): Promise<RedisClient> {
    if (!this.url) {
      throw new Error("PLATFORM_REDIS_URL is not configured.");
    }
    if (this.client?.isOpen) return this.client;
    if (this.connectionInFlight) return this.connectionInFlight;
    const connection = (async () => {
      const client = createClient({
        url: this.url,
        socket: {
          reconnectStrategy: false
        }
      });
      client.on("error", (error) => {
        console.error(`Redis client error: ${error instanceof Error ? error.message : String(error)}`);
      });
      try {
        await client.connect();
        this.client = client;
        return client;
      } catch (error) {
        if (client.isOpen) await client.quit().catch(() => undefined);
        throw error;
      }
    })();
    this.connectionInFlight = connection;
    try {
      return await connection;
    } finally {
      if (this.connectionInFlight === connection) this.connectionInFlight = null;
    }
  }

  private key(key: string): string {
    return `${this.keyPrefix}:${normalizeKeyPart(key)}`;
  }

  private channel(channel: string): string {
    return `${this.keyPrefix}:channel:${normalizeKeyPart(channel)}`;
  }
}
