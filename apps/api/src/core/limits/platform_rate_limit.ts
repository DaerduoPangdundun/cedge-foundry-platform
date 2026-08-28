import type { PlatformRedisService } from "../redis/platform_redis.js";

export interface PlatformRateLimitDecision {
  allowed: boolean;
  count: number;
  limit: number;
  retryAfterSeconds: number;
  windowSeconds: number;
}

export interface PlatformRateLimitService {
  consume(key: string, options: { limit: number; windowSeconds: number }): Promise<PlatformRateLimitDecision>;
  reset(key: string): Promise<void>;
}

export interface InMemoryPlatformRateLimitServiceOptions {
  maxEntries?: number;
  now?: () => number;
}

export function createInMemoryPlatformRateLimitService(
  options: InMemoryPlatformRateLimitServiceOptions = {}
): PlatformRateLimitService {
  const entries = new Map<string, { count: number; resetAt: number }>();
  const maxEntries = Math.max(1, Math.floor(options.maxEntries ?? 10_000));
  const now = options.now ?? Date.now;

  const prune = (timestamp: number): void => {
    for (const [key, entry] of entries) {
      if (entry.resetAt <= timestamp) entries.delete(key);
    }
  };

  return {
    consume: async (key, requestOptions) => {
      const limit = Math.max(1, Math.floor(requestOptions.limit));
      const windowSeconds = Math.max(1, Math.floor(requestOptions.windowSeconds));
      const timestamp = now();
      let entry = entries.get(key);
      if (!entry || entry.resetAt <= timestamp) {
        prune(timestamp);
        if (entries.size >= maxEntries) {
          const earliestResetAt = Math.min(...Array.from(entries.values(), (candidate) => candidate.resetAt));
          return {
            allowed: false,
            count: limit + 1,
            limit,
            retryAfterSeconds: Math.max(1, Math.ceil((earliestResetAt - timestamp) / 1_000)),
            windowSeconds
          };
        }
        entry = { count: 0, resetAt: timestamp + windowSeconds * 1_000 };
        entries.set(key, entry);
      }
      entry.count += 1;
      return {
        allowed: entry.count <= limit,
        count: entry.count,
        limit,
        retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - timestamp) / 1_000)),
        windowSeconds
      };
    },
    reset: async (key) => {
      entries.delete(key);
    }
  };
}

export function createPlatformRateLimitService(redis: PlatformRedisService): PlatformRateLimitService {
  return {
    consume: async (key, options) => {
      const limit = Math.max(1, Math.floor(options.limit));
      const windowSeconds = Math.max(1, Math.floor(options.windowSeconds));
      const result = await redis.increment(`rate:${key}`, windowSeconds);
      const retryAfterSeconds = result.ttlSeconds > 0 ? result.ttlSeconds : windowSeconds;
      return {
        allowed: result.count <= limit,
        count: result.count,
        limit,
        retryAfterSeconds,
        windowSeconds
      };
    },
    reset: async (key) => {
      await redis.delete(`rate:${key}`);
    }
  };
}
