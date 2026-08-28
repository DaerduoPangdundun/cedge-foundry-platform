import type { PlatformRedisService } from "../redis/platform_redis.js";

export interface PlatformCacheService {
  delete(key: string): Promise<number>;
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown, options?: { ttlSeconds?: number }): Promise<void>;
}

export function createPlatformCacheService(redis: PlatformRedisService): PlatformCacheService {
  return {
    delete: (key) => redis.delete(`cache:${key}`),
    get: <T>(key: string) => redis.getJson<T>(`cache:${key}`),
    set: (key, value, options) => redis.setJson(`cache:${key}`, value, options)
  };
}
