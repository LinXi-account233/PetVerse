import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import mysql, { type Pool, type ResultSetHeader, type RowDataPacket } from 'mysql2/promise';
import type { ArchiveDetail, ArchiveSummary, StorageMode, WorldData } from '../../shared/types.js';
import type { ArchiveStore, StoreHealth } from './types.js';

const DDL_SQLITE = `
CREATE TABLE IF NOT EXISTS worlds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  story TEXT DEFAULT '',
  source TEXT DEFAULT 'ai',
  world_json TEXT NOT NULL,
  created_at TEXT NOT NULL
)`;

function formatNow(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function splitSql(text: string): string[] {
  return text
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
}

export class SqliteArchiveStore implements ArchiveStore {
  readonly kind = 'sqlite' as const;
  private db: DatabaseSync | null = null;

  constructor(private readonly sqlitePath: string) {}

  async init(): Promise<void> {
    if (this.sqlitePath !== ':memory:') {
      fs.mkdirSync(path.dirname(this.sqlitePath), { recursive: true });
    }
    this.db = new DatabaseSync(this.sqlitePath);
    this.db.exec(DDL_SQLITE);
  }

  private get conn(): DatabaseSync {
    if (!this.db) throw new Error('SqliteArchiveStore 尚未初始化');
    return this.db;
  }

  async saveWorld(params: {
    title: string;
    story: string;
    world: WorldData;
    source?: string;
  }): Promise<{ id: number; created_at: string }> {
    const now = formatNow();
    const stmt = this.conn.prepare(
      'INSERT INTO worlds (title, story, source, world_json, created_at) VALUES (?, ?, ?, ?, ?)'
    );
    const res = stmt.run(
      params.title,
      params.story,
      params.source ?? 'ai',
      JSON.stringify(params.world),
      now
    );
    return { id: Number(res.lastInsertRowid), created_at: now };
  }

  async listWorlds(limit = 20): Promise<ArchiveSummary[]> {
    const safeLimit = Math.max(1, Math.min(100, Math.trunc(limit)));
    const stmt = this.conn.prepare(
      'SELECT id, title, story, source, created_at FROM worlds ORDER BY id DESC LIMIT ?'
    );
    const rows = stmt.all(safeLimit) as Array<{
      id: number;
      title: string;
      story: string;
      source: string;
      created_at: string;
    }>;
    return rows.map((r) => ({
      id: Number(r.id),
      title: r.title,
      story: r.story ?? '',
      source: r.source ?? 'ai',
      created_at: String(r.created_at)
    }));
  }

  async getWorld(id: number): Promise<ArchiveDetail | null> {
    const stmt = this.conn.prepare('SELECT id, title, world_json FROM worlds WHERE id = ?');
    const row = stmt.get(id) as { id: number; title: string; world_json: string } | undefined;
    if (!row) return null;
    return {
      id: Number(row.id),
      title: row.title,
      world: JSON.parse(row.world_json) as WorldData
    };
  }

  async count(): Promise<number> {
    const row = this.conn.prepare('SELECT COUNT(*) AS cnt FROM worlds').get() as { cnt: number };
    return Number(row.cnt);
  }

  async health(): Promise<StoreHealth> {
    try {
      return {
        ok: true,
        backend: 'sqlite',
        worlds: await this.count(),
        path: this.sqlitePath,
        note: 'STORAGE_MODE=local，使用 Node 内置 SQLite'
      };
    } catch (err) {
      return {
        ok: false,
        backend: 'sqlite',
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }

  async close(): Promise<void> {
    this.db?.close();
    this.db = null;
  }
}

export class MysqlArchiveStore implements ArchiveStore {
  readonly kind = 'mysql' as const;
  private pool: Pool | null = null;

  constructor(
    private readonly mysqlUrl: string,
    private readonly migrationsDir: string
  ) {}

  async init(): Promise<void> {
    this.pool = mysql.createPool({
      uri: this.mysqlUrl,
      waitForConnections: true,
      connectionLimit: 5,
      connectTimeout: 5000,
      charset: 'utf8mb4'
    });
    await this.applyMigrations();
  }

  private get conn(): Pool {
    if (!this.pool) throw new Error('MysqlArchiveStore 尚未初始化');
    return this.pool;
  }

  private async applyMigrations(): Promise<void> {
    if (!fs.existsSync(this.migrationsDir)) return;
    await this.conn.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (version VARCHAR(128) PRIMARY KEY, applied_at DATETIME NOT NULL)'
    );
    const [appliedRows] = await this.conn.query<RowDataPacket[]>(
      'SELECT version FROM schema_migrations'
    );
    const applied = new Set(appliedRows.map((r) => String(r.version)));
    const files = fs
      .readdirSync(this.migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    const now = formatNow();
    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = fs.readFileSync(path.join(this.migrationsDir, file), 'utf-8');
      for (const stmt of splitSql(sql)) {
        await this.conn.query(stmt);
      }
      await this.conn.query('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)', [
        file,
        now
      ]);
    }
  }

  async saveWorld(params: {
    title: string;
    story: string;
    world: WorldData;
    source?: string;
  }): Promise<{ id: number; created_at: string }> {
    const now = formatNow();
    const [res] = await this.conn.query<ResultSetHeader>(
      'INSERT INTO worlds (title, story, source, world_json, created_at) VALUES (?, ?, ?, ?, ?)',
      [params.title, params.story, params.source ?? 'ai', JSON.stringify(params.world), now]
    );
    return { id: Number(res.insertId), created_at: now };
  }

  async listWorlds(limit = 20): Promise<ArchiveSummary[]> {
    const safeLimit = Math.max(1, Math.min(100, Math.trunc(limit)));
    const [rows] = await this.conn.query<RowDataPacket[]>(
      'SELECT id, title, story, source, created_at FROM worlds ORDER BY id DESC LIMIT ?',
      [safeLimit]
    );
    return rows.map((r) => ({
      id: Number(r.id),
      title: String(r.title),
      story: String(r.story ?? ''),
      source: String(r.source ?? 'ai'),
      created_at: String(r.created_at)
    }));
  }

  async getWorld(id: number): Promise<ArchiveDetail | null> {
    const [rows] = await this.conn.query<RowDataPacket[]>(
      'SELECT id, title, world_json FROM worlds WHERE id = ?',
      [id]
    );
    const row = rows[0];
    if (!row) return null;
    return {
      id: Number(row.id),
      title: String(row.title),
      world: JSON.parse(String(row.world_json)) as WorldData
    };
  }

  async count(): Promise<number> {
    const [rows] = await this.conn.query<RowDataPacket[]>('SELECT COUNT(*) AS cnt FROM worlds');
    return Number(rows[0]?.cnt ?? 0);
  }

  async health(): Promise<StoreHealth> {
    try {
      return {
        ok: true,
        backend: 'mysql',
        worlds: await this.count()
      };
    } catch (err) {
      return {
        ok: false,
        backend: 'mysql',
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }

  async close(): Promise<void> {
    await this.pool?.end();
    this.pool = null;
  }
}

export async function createArchiveStore(
  mode: StorageMode,
  mysqlUrl: string,
  sqlitePath: string,
  migrationsDir: string
): Promise<ArchiveStore> {
  if (mode === 'cloud') {
    if (!mysqlUrl) {
      throw new Error('STORAGE_MODE=cloud 时必须配置 MYSQL_URL');
    }
    const store = new MysqlArchiveStore(mysqlUrl, migrationsDir);
    await store.init();
    return store;
  }
  const store = new SqliteArchiveStore(sqlitePath);
  await store.init();
  return store;
}
