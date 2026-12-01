import { Redis } from 'ioredis';
import type { StorageMode } from '../../shared/types.js';
import type { RuntimeStore, StoreHealth } from './types.js';

export class MemoryRuntimeStore implements RuntimeStore {
  readonly kind = 'memory' as const;
  private readonly sessions = new Map<string, { data: string; expireAt: number }>();
  private readonly logs = new Map<string, unknown[]>();

  constructor(
    private readonly ttlSeconds = 3600,
    private readonly prefix = 'pv:'
  ) {}

  async saveSession(sid: string, payload: unknown): Promise<boolean> {
    const key = `${this.prefix}session:${sid}`;
    this.sessions.set(key, {
      data: JSON.stringify(payload),
      expireAt: Date.now() + this.ttlSeconds * 1000
    });
    return true;
  }

  async getSession<T = unknown>(sid: string): Promise<T | null> {
    const key = `${this.prefix}session:${sid}`;
    const item = this.sessions.get(key);
    if (!item) return null;
    if (item.expireAt < Date.now()) {
      this.sessions.delete(key);
      return null;
    }
    return JSON.parse(item.data) as T;
  }

  async pushLog(sid: string, entry: unknown, maxLen = 200): Promise<void> {
    const key = `${this.prefix}log:${sid}`;
    const list = this.logs.get(key) ?? [];
    list.unshift(entry);
    if (list.length > maxLen) list.length = maxLen;
    this.logs.set(key, list);
  }

  async getLog<T = unknown>(sid: string, limit = 50): Promise<T[]> {
    const key = `${this.prefix}log:${sid}`;
    return ((this.logs.get(key) ?? []) as T[]).slice(0, limit);
  }

  async health(): Promise<StoreHealth> {
    return {
      ok: true,
      backend: 'memory',
      note: 'STORAGE_MODE=local，使用进程内存运行态存储'
    };
  }

  async close(): Promise<void> {
    this.sessions.clear();
    this.logs.clear();
  }
}

export class RedisRuntimeStore implements RuntimeStore {
  readonly kind = 'redis' as const;
  private readonly client: Redis;

  constructor(
    url: string,
    private readonly ttlSeconds = 3600,
    private readonly prefix = 'pv:'
  ) {
    this.client = new Redis(url, {
      connectTimeout: 3000,
      maxRetriesPerRequest: 2,
      lazyConnect: true
    });
  }

  async connect(): Promise<void> {
    await this.client.connect();
    await this.client.ping();
  }

  async saveSession(sid: string, payload: unknown): Promise<boolean> {
    const key = `${this.prefix}session:${sid}`;
    await this.client.set(key, JSON.stringify(payload), 'EX', this.ttlSeconds);
    return true;
  }

  async getSession<T = unknown>(sid: string): Promise<T | null> {
    const key = `${this.prefix}session:${sid}`;
    const raw = await this.client.get(key);
    return raw ? (JSON.parse(raw) as T) : null;
  }

  async pushLog(sid: string, entry: unknown, maxLen = 200): Promise<void> {
    const key = `${this.prefix}log:${sid}`;
    const pipe = this.client.pipeline();
    pipe.lpush(key, JSON.stringify(entry));
    pipe.ltrim(key, 0, maxLen - 1);
    pipe.expire(key, this.ttlSeconds);
    await pipe.exec();
  }

  async getLog<T = unknown>(sid: string, limit = 50): Promise<T[]> {
    const key = `${this.prefix}log:${sid}`;
    const rows = await this.client.lrange(key, 0, limit - 1);
    return rows.map((x) => JSON.parse(x) as T);
  }

  async health(): Promise<StoreHealth> {
    try {
      await this.client.ping();
      return { ok: true, backend: 'redis' };
    } catch (err) {
      return {
        ok: false,
        backend: 'redis',
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }

  async close(): Promise<void> {
    await this.client.quit();
  }
}

export async function createRuntimeStore(
  mode: StorageMode,
  redisUrl: string,
  ttlSeconds: number
): Promise<RuntimeStore> {
  if (mode === 'cloud') {
    if (!redisUrl) {
      throw new Error('STORAGE_MODE=cloud 时必须配置 REDIS_URL');
    }
    const store = new RedisRuntimeStore(redisUrl, ttlSeconds);
    await store.connect();
    return store;
  }
  return new MemoryRuntimeStore(ttlSeconds);
}
