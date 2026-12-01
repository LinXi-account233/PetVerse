import type { ArchiveDetail, ArchiveSummary, WorldData } from '../../shared/types.js';

export interface StoreHealth {
  ok: boolean;
  backend: string;
  worlds?: number;
  path?: string;
  note?: string;
  error?: string;
}

export interface RuntimeStore {
  readonly kind: 'memory' | 'redis';
  saveSession(sid: string, payload: unknown): Promise<boolean>;
  getSession<T = unknown>(sid: string): Promise<T | null>;
  pushLog(sid: string, entry: unknown, maxLen?: number): Promise<void>;
  getLog<T = unknown>(sid: string, limit?: number): Promise<T[]>;
  health(): Promise<StoreHealth>;
  close(): Promise<void>;
}

export interface ArchiveStore {
  readonly kind: 'sqlite' | 'mysql';
  init(): Promise<void>;
  saveWorld(params: {
    title: string;
    story: string;
    world: WorldData;
    source?: string;
  }): Promise<{ id: number; created_at: string }>;
  listWorlds(limit?: number): Promise<ArchiveSummary[]>;
  getWorld(id: number): Promise<ArchiveDetail | null>;
  count(): Promise<number>;
  health(): Promise<StoreHealth>;
  close(): Promise<void>;
}
