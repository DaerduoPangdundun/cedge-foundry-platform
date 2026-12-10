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
const REDIS_REQUEST_TIMEOUT_MS = 1_000;
const REDIS_RETRY_DELAY_MS = 1_000;
const REDIS_SUBSCRIBER_PING_INTERVAL_MS = 5_000;
const REDIS_SUBSCRIBER_SOCKET_TIMEOUT_MS = 15_000;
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

function redisKeyPart(value: string, safeCharacters: RegExp): string {
  // The reserved marker keeps encoded values distinct from legacy plain keys.
  return safeCharacters.test(value) ? value : `~${Buffer.from(value, "utf16le").toString("base64url")}`;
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
  private retryAfter = 0;
  private closed = false;
  private readonly subscriberClients = new Set<RedisClient>();
  private readonly keyPrefix: string;
  private readonly channelPrefix: string;

  constructor(
    private readonly url: string | undefined,
    namespace = "platform"
  ) {
    const tenantNamespace = redisKeyPart(namespace, /^[A-Za-z0-9_.-]+$/u);
    this.keyPrefix = `foundry:${tenantNamespace}`;
    const database = Number.parseInt(url ? parseRedisDatabase(url) ?? "0" : "0", 10);
    // Redis classic Pub/Sub channels are shared by every logical database.
    this.channelPrefix = database > 0 ? `foundry:db${database}~:${tenantNamespace}:channel` : `${this.keyPrefix}:channel`;
  }

  async close(): Promise<void> {
    this.closed = true;
    const subscriberClients = [...this.subscriberClients];
    this.subscriberClients.clear();
    for (const client of subscriberClients) {
      if (client.isOpen) client.destroy();
    }
    if (this.connectionInFlight) {
      await this.connectionInFlight.catch(() => undefined);
    }
    const client = this.client;
    this.client = null;
    if (client?.isOpen) client.destroy();
  }

  async delete(key: string): Promise<number> {
    return this.runCommand((client) => client.del(this.key(key)));
  }

  async getJson<T>(key: string): Promise<T | null> {
    const value = await this.runCommand((client) => client.get(this.key(key)));
    if (!value) return null;
    return JSON.parse(value) as T;
  }

  async increment(key: string, ttlSeconds: number): Promise<{ count: number; ttlSeconds: number }> {
    const scopedKey = this.key(key);
    const boundedTtlSeconds = Math.max(1, Math.floor(ttlSeconds));
    const result = await this.runCommand((client) => client.eval(PLATFORM_REDIS_INCREMENT_WITH_TTL_SCRIPT, {
      keys: [scopedKey],
      arguments: [String(boundedTtlSeconds)]
    }));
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
      return await this.runCommand((client) => client.ping()) === "PONG";
    } catch {
      return false;
    }
  }

  async publishJson(channel: string, value: unknown): Promise<number> {
    return this.runCommand((client) => client.publish(this.channel(channel), JSON.stringify(value)));
  }

  async setJson(key: string, value: unknown, options: { ttlSeconds?: number } = {}): Promise<void> {
    const encoded = JSON.stringify(value);
    if (options.ttlSeconds && options.ttlSeconds > 0) {
      await this.runCommand((client) => client.set(this.key(key), encoded, { EX: options.ttlSeconds }));
      return;
    }
    await this.runCommand((client) => client.set(this.key(key), encoded));
  }

  async status(): Promise<PlatformRedisStatus> {
    if (!this.url) {
      return {
        configured: false,
        ok: false
      };
    }
    try {
      const ok = await this.runCommand((client) => client.ping()) === "PONG";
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
    if (this.closed) throw new Error("Redis service is closed.");
    if (!this.url) {
      throw new Error("PLATFORM_REDIS_URL is not configured.");
    }
    const scopedChannel = this.channel(channel);
    // Subscribers are long-lived: keep retrying with capped backoff so a Redis
    // restart or network blip never permanently silences an active subscription.
    // node-redis re-establishes existing subscriptions automatically on reconnect.
    const client = createClient({
      url: this.url,
      pingInterval: REDIS_SUBSCRIBER_PING_INTERVAL_MS,
      socket: {
        connectTimeout: REDIS_REQUEST_TIMEOUT_MS,
        socketTimeout: REDIS_SUBSCRIBER_SOCKET_TIMEOUT_MS,
        reconnectStrategy: (retries) => Math.min(2 ** Math.min(retries, 16) * 100, 15_000)
      }
    });
    client.on("error", (error) => {
      console.error(`Redis subscriber error on channel ${scopedChannel}: ${error instanceof Error ? error.message : String(error)}`);
    });
    client.on("reconnecting", () => {
      console.warn(`Redis subscriber reconnecting on channel ${scopedChannel}`);
    });
    this.subscriberClients.add(client);
    try {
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
    } catch (error) {
      this.subscriberClients.delete(client);
      if (client.isOpen) client.destroy();
      throw error;
    }
    return {
      unsubscribe: async () => {
        this.subscriberClients.delete(client);
        if (client.isOpen) client.destroy();
      }
    };
  }

  async withLock<T>(key: string, ttlMs: number, task: () => Promise<T>): Promise<T> {
    const lockKey = this.key(`lock:${key}`);
    const token = randomUUID();
    const effectiveTtl = Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : DEFAULT_LOCK_TTL_MS;
    const acquired = await this.runCommand((client) => client.sendCommand(["SET", lockKey, token, "NX", "PX", String(effectiveTtl)]));
    if (String(acquired) !== "OK") {
      throw new Error(`Redis lock is already held: ${key}`);
    }
    try {
      return await task();
    } finally {
      await this.runCommand((client) => client.sendCommand([
        "EVAL",
        "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end",
        "1",
        lockKey,
        token
      ])).catch(() => undefined);
    }
  }

  private async connectedClient(): Promise<RedisClient> {
    if (this.closed) throw new Error("Redis service is closed.");
    if (!this.url) {
      throw new Error("PLATFORM_REDIS_URL is not configured.");
    }
    if (this.client?.isReady) return this.client;
    if (performance.now() < this.retryAfter || (this.retryAfter > 0 && this.connectionInFlight)) {
      throw new Error("Redis is temporarily unavailable.");
    }
    if (this.connectionInFlight) return this.connectionInFlight;
    const client = createClient({
      url: this.url,
      disableOfflineQueue: true,
      socket: {
        connectTimeout: REDIS_REQUEST_TIMEOUT_MS,
        reconnectStrategy: false
      }
    });
    this.client = client;
    client.on("error", (error) => {
      if (this.client !== client) return;
      this.retryAfter = performance.now() + REDIS_RETRY_DELAY_MS;
      console.error(`Redis client error: ${error instanceof Error ? error.message : String(error)}`);
    });
    const connection = (async () => {
      try {
        await this.withDeadline(client, client.connect(), "connection");
        if (this.closed || !client.isReady) throw new Error("Redis service is unavailable.");
        this.retryAfter = 0;
        return client;
      } catch (error) {
        this.retireCommandClient(client);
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

  private async runCommand<T>(operation: (client: RedisClient) => Promise<T>): Promise<T> {
    const client = await this.connectedClient();
    return this.withDeadline(client, operation(client), "command");
  }

  private async withDeadline<T>(client: RedisClient, work: Promise<T>, phase: "connection" | "command"): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        work,
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            reject(new Error(`Redis ${phase} timed out.`));
            // Close the stalled socket so outstanding commands settle without replay.
            this.retireCommandClient(client);
          }, REDIS_REQUEST_TIMEOUT_MS);
          timer.unref();
        })
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  private retireCommandClient(client: RedisClient): void {
    if (this.client === client) {
      this.client = null;
      this.retryAfter = performance.now() + REDIS_RETRY_DELAY_MS;
    }
    if (client.isOpen) client.destroy();
  }

  private key(key: string): string {
    return `${this.keyPrefix}:${redisKeyPart(key, /^[A-Za-z0-9_.:-]+$/u)}`;
  }

  private channel(channel: string): string {
    return `${this.channelPrefix}:${redisKeyPart(channel, /^[A-Za-z0-9_.:-]+$/u)}`;
  }
}
